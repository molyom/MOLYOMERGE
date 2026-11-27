// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// Transfer feature: moves everything linked to one record onto another record.

using Microsoft.Crm.Sdk.Messages;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Messages;
using Microsoft.Xrm.Sdk.Metadata;
using Microsoft.Xrm.Sdk.Query;
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Linq;
using System.ServiceModel;

namespace Molyom.Merge
{
    /// <summary>
    /// One relationship found by the analysis, evaluated for whether its records can be transferred to another record.
    /// </summary>
    public class TransferCandidate
    {
        public QueryInfo Child;

        /// <summary>For 1:M, the attribute on the child record that will be updated.</summary>
        public string UpdateAttribute;

        public bool Supported = true;
        public string Reason;

        public bool IsMM => Child.Relationship is ManyToManyRelationshipMetadata;

        public int FoundCount => Child.Results?.Entities?.Count ?? 0;

        public string FoundCountText => FoundCount + (Child.Results?.MoreRecords == true ? "+" : "");

        public string Title => Child.CollectionDisplayName;

        public string TableName => Child.EntityInfo.Metadata.LogicalName;

        public string LinkedThrough => Child.Relationship is OneToManyRelationshipMetadata rel
            ? rel.ReferencingAttribute
            : $"many-to-many ({((ManyToManyRelationshipMetadata)Child.Relationship).IntersectEntityName})";
    }

    public class TransferResult
    {
        public TransferCandidate Candidate;
        public int Succeeded;
        public int Failed;
        public int Skipped;
        public List<string> Errors = new List<string>();

        /// <summary>Things that are not errors but the user should know, e.g. records skipped because the master already has them.</summary>
        public List<string> Notes = new List<string>();
    }

    /// <summary>How a merge deals with records that can't simply be re-pointed to the master.</summary>
    public class TransferSettings
    {
        /// <summary>
        /// When the master already has an identical record (a unique / alternate key would be duplicated),
        /// leave that record on the duplicate and report it as a note, instead of failing.
        /// </summary>
        public bool SkipDuplicates = true;

        /// <summary>
        /// Extra addresses ("More Addresses") whose number is already used on the master are copied to the master
        /// with a new number, and removed from the duplicate.
        /// </summary>
        public bool RecreateAddresses = true;

        /// <summary>Fields that are empty on the master get the value of the duplicate. Values of the master are never overwritten.</summary>
        public bool FillEmptyFields = true;

        /// <summary>
        /// For tables Dynamics can merge itself (account, contact, lead, incident): use the platform MergeRequest.
        /// It also moves activity parties (senders/recipients, also of closed activities), marketing list members etc.,
        /// marks the duplicate as merged (masterid) and deactivates it.
        /// </summary>
        public bool UseNativeMerge = true;
    }

    public class TransferOutcome
    {
        public List<TransferResult> Results = new List<TransferResult>();
        public string LogPath;
        public bool Cancelled;

        /// <summary>True when the source record has a status and is currently active.</summary>
        public bool CanDeactivate;

        /// <summary>Why the source cannot be deactivated, when CanDeactivate is false.</summary>
        public string DeactivateNote;

        public int Moved => Results.Sum(r => r.Succeeded);
        public int Failed => Results.Sum(r => r.Failed);
    }

    internal static class TransferEngine
    {
        private const int BatchSize = 100;
        private const int DuplicateKeyError = unchecked((int)0x80040237);

        private static readonly string[] NonUpdatableEntities = { "activitypointer", "activityparty" };

        public static string LogFolder =>
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Molyom Merge Logs");

        /// <summary>
        /// Checks whether the records of a relationship can be moved to another record, and how.
        /// </summary>
        public static TransferCandidate Evaluate(IOrganizationService service, QueryInfo child)
        {
            var candidate = new TransferCandidate { Child = child };
            if (child.Relationship is OneToManyRelationshipMetadata rel)
            {
                var childentity = rel.ReferencingEntity;
                var attribute = rel.ReferencingAttribute;
                if (NonUpdatableEntities.Contains(childentity))
                {
                    candidate.Supported = false;
                    candidate.Reason = $"{childentity} can't be updated directly - the specific activity types (e-mail, task…) are merged instead";
                }
                else if (attribute == "owninguser" || attribute == "owningteam")
                {
                    // Owner is changed through ownerid, not through the system maintained owninguser/owningteam
                    candidate.UpdateAttribute = "ownerid";
                }
                else
                {
                    var meta = MetadataHelper.GetAttribute(service, childentity, attribute);
                    if (meta == null)
                    {
                        candidate.Supported = false;
                        candidate.Reason = $"could not read the definition of {childentity}.{attribute}";
                    }
                    else if (meta.IsValidForUpdate != true)
                    {
                        candidate.Supported = false;
                        candidate.Reason = $"{attribute} is set by the system and can't be changed";
                    }
                    else
                    {
                        candidate.UpdateAttribute = attribute;
                    }
                }
            }
            else if (child.Relationship is ManyToManyRelationshipMetadata mm)
            {
                if (mm.Entity1LogicalName == mm.Entity2LogicalName)
                {
                    candidate.Supported = false;
                    candidate.Reason = "many-to-many to the same table is not supported";
                }
            }
            else
            {
                candidate.Supported = false;
                candidate.Reason = "unknown relationship type";
            }
            return candidate;
        }

        /// <summary>
        /// Moves all records of one relationship from source to target.
        /// Records are re-queried (with paging) so that the full set is processed, not only what was displayed.
        /// </summary>
        public static TransferResult Execute(IOrganizationService service, TransferCandidate candidate, EntityReference source, Guid targetId,
            Func<bool> cancelled, Action<string, Guid, string, string> log, Action<TransferResult, int, int> onProgress = null, TransferSettings settings = null)
        {
            if (candidate.Child.Relationship is OneToManyRelationshipMetadata rel)
            {
                return Execute1M(service, candidate, rel, source, targetId, cancelled, log, onProgress, settings ?? new TransferSettings());
            }
            if (candidate.Child.Relationship is ManyToManyRelationshipMetadata mm)
            {
                return ExecuteMM(service, candidate, mm, source, targetId, cancelled, log, onProgress);
            }
            return new TransferResult { Candidate = candidate };
        }

        /// <summary>
        /// Checks if the record has a status (statecode) and is active, so it can be deactivated after the transfer.
        /// </summary>
        public static (bool, string) GetDeactivationInfo(IOrganizationService service, EntityReference record)
        {
            try
            {
                if (MetadataHelper.GetAttribute(service, record.LogicalName, "statecode") == null)
                {
                    return (false, "This table has no Active/Inactive status, so the record can't be deactivated.");
                }
                var current = service.Retrieve(record.LogicalName, record.Id, new ColumnSet("statecode"));
                if (current.GetAttributeValue<OptionSetValue>("statecode")?.Value != 0)
                {
                    return (false, "The record is already inactive.");
                }
                return (true, null);
            }
            catch (Exception ex)
            {
                return (false, $"Could not read the status of the record: {ex.Message}");
            }
        }

        /// <summary>
        /// Sets the record to inactive, with the default inactive status reason.
        /// </summary>
        /// <summary>Tables that Dynamics can merge with its own MergeRequest.</summary>
        public static readonly string[] NativeMergeTables = { "account", "contact", "lead", "incident" };

        public static bool SupportsNativeMerge(string table) => NativeMergeTables.Contains(table);

        // Fields that are never copied from the duplicate to the master
        private static readonly string[] NeverFill =
        {
            "statecode", "statuscode", "ownerid", "owninguser", "owningteam", "owningbusinessunit", "createdon", "createdby", "modifiedon", "modifiedby",
            "createdonbehalfby", "modifiedonbehalfby", "overriddencreatedon", "importsequencenumber", "versionnumber", "processid", "stageid",
            "traversedpath", "timezoneruleversionnumber", "utcconversiontimezonecode", "masterid", "merged", "transactioncurrencyid", "exchangerate"
        };

        // Power Pages / portal identity and other sign-in data: copying it would give the master the duplicate's login
        private static readonly string[] NeverFillPrefixes = { "adx_identity_", "adx_confirmremovepassword", "adx_profile", "msdyn_portal", "msa_" };

        private static readonly AttributeTypeCode[] NeverFillTypes =
        {
            // Yes/no fields always have a value (no "empty" to fill) and are often settings, so they are never copied
            AttributeTypeCode.Boolean,
            AttributeTypeCode.PartyList, AttributeTypeCode.Virtual, AttributeTypeCode.ManagedProperty, AttributeTypeCode.EntityName,
            AttributeTypeCode.Uniqueidentifier, AttributeTypeCode.CalendarRules
        };

        /// <summary>
        /// The values of the duplicate for every field that is empty on the master (and can be updated).
        /// Returns an entity with only those fields - empty when there is nothing to fill.
        /// </summary>
        public static Entity EmptyFieldsFromDuplicate(IOrganizationService service, string table, Guid duplicateId, Guid masterId)
        {
            var allowed = new HashSet<string>(MetadataHelper.GetAttributes(service, table)
                .Where(a => a.IsValidForUpdate == true && a.IsValidForRead != false && string.IsNullOrEmpty(a.AttributeOf))
                .Where(a => !NeverFill.Contains(a.LogicalName) && !(a.AttributeType.HasValue && NeverFillTypes.Contains(a.AttributeType.Value)))
                .Where(a => !NeverFillPrefixes.Any(p => a.LogicalName.StartsWith(p, StringComparison.OrdinalIgnoreCase)))
                .Where(a => a.LogicalName.IndexOf("_base", StringComparison.Ordinal) < 0 && !a.LogicalName.StartsWith("entityimage"))
                .Select(a => a.LogicalName));
            var content = new Entity(table, masterId);
            if (!allowed.Any())
            {
                return content;
            }
            // All columns: Dataverse then returns only real columns, never "child" attributes such as the name of a lookup
            // (asking for those by name fails with "Cannot specify child attributes in the columnset for Retrieve").
            var duplicate = service.Retrieve(table, duplicateId, new ColumnSet(true));
            var master = service.Retrieve(table, masterId, new ColumnSet(true));
            foreach (var attribute in duplicate.Attributes)
            {
                if (!allowed.Contains(attribute.Key))
                {
                    continue;
                }
                var value = attribute.Value;
                if (value == null || value is string s && string.IsNullOrWhiteSpace(s))
                {
                    continue;
                }
                var current = master.Contains(attribute.Key) ? master[attribute.Key] : null;
                if (current == null || current is string m && string.IsNullOrWhiteSpace(m))
                {
                    content[attribute.Key] = value;
                }
            }
            return content;
        }

        /// <summary>Fills the empty fields of the master with the values of the duplicate. Returns the names of the filled fields.</summary>
        public static List<string> FillEmptyFields(IOrganizationService service, string table, Guid duplicateId, Guid masterId, List<string> notes = null)
        {
            return ApplyFill(service, EmptyFieldsFromDuplicate(service, table, duplicateId, masterId), notes ?? new List<string>());
        }

        /// <summary>
        /// Writes the collected values to the master with a normal update. When the update as a whole fails, every field
        /// is tried on its own: the fields that work are kept, the ones that don't are reported in the notes.
        /// Returns the names of the fields that were filled.
        /// </summary>
        private static List<string> ApplyFill(IOrganizationService service, Entity content, List<string> notes)
        {
            if (content.Attributes.Count == 0)
            {
                return new List<string>();
            }
            try
            {
                service.Update(content);
                return content.Attributes.Keys.ToList();
            }
            catch
            {
                var filled = new List<string>();
                foreach (var attribute in content.Attributes.ToList())
                {
                    try
                    {
                        var single = new Entity(content.LogicalName, content.Id);
                        single[attribute.Key] = attribute.Value;
                        service.Update(single);
                        filled.Add(attribute.Key);
                    }
                    catch (Exception ex)
                    {
                        notes.Add($"Field {attribute.Key} could not be copied to the master: {ex.Message}");
                    }
                }
                return filled;
            }
        }

        /// <summary>
        /// Merges with Dynamics' own MergeRequest (account, contact, lead, incident). Moves all child records, including
        /// activity parties and closed activities, marks the duplicate as merged and deactivates it.
        /// Returns the names of the fields of the master that were filled from the duplicate.
        /// </summary>
        public static List<string> NativeMerge(IOrganizationService service, string table, Guid duplicateId, Guid masterId, bool fillEmptyFields, List<string> notes = null)
        {
            notes = notes ?? new List<string>();
            // Dynamics refuses to merge inactive records ("sub-entity ... is deactive"):
            // reactivate them just for the merge. The duplicate is deactivated again by the merge itself;
            // the master gets its original status back afterwards.
            var duplicateState = GetState(service, table, duplicateId);
            var masterState = GetState(service, table, masterId);
            if (duplicateState != null && duplicateState.Item1 != 0)
            {
                SetState(service, table, duplicateId, 0, -1);
                notes.Add("The duplicate was inactive: it was reactivated so Dynamics could merge it (the merge deactivates it again).");
            }
            var masterReactivated = false;
            if (masterState != null && masterState.Item1 != 0)
            {
                if (table == "incident")
                {
                    throw new Exception("The master case is resolved or canceled. Reopen it first - a resolved case can't be restored automatically after the merge.");
                }
                SetState(service, table, masterId, 0, -1);
                masterReactivated = true;
            }
            try
            {
                // Read the duplicate's values BEFORE the merge (the merge deactivates the duplicate)
                var content = fillEmptyFields ? EmptyFieldsFromDuplicate(service, table, duplicateId, masterId) : new Entity(table, masterId);
                // The merge itself gets NO field values: Dynamics' merge fails on some lookups in UpdateContent
                // ("Cannot specify child attributes in the columnset for Retrieve" for the lookup's name field).
                service.Execute(new MergeRequest
                {
                    Target = new EntityReference(table, masterId),
                    SubordinateId = duplicateId,
                    UpdateContent = new Entity(table),
                    // Don't refuse when the two records have a different parent account - the user decided which one is the master
                    PerformParentingChecks = false
                });
                // Then fill the empty fields with a normal update; a field that can't be written is skipped and reported
                return ApplyFill(service, content, notes);
            }
            finally
            {
                if (masterReactivated)
                {
                    try
                    {
                        SetState(service, table, masterId, masterState.Item1, masterState.Item2);
                        notes.Add("The master was inactive: it was reactivated for the merge and set back to inactive.");
                    }
                    catch (Exception ex)
                    {
                        notes.Add($"The master was reactivated for the merge but could not be set back to inactive: {ex.Message}");
                    }
                }
            }
        }

        /// <summary>statecode and statuscode of a record, or null when the table has no status.</summary>
        private static Tuple<int, int> GetState(IOrganizationService service, string table, Guid id)
        {
            if (MetadataHelper.GetAttribute(service, table, "statecode") == null)
            {
                return null;
            }
            var record = service.Retrieve(table, id, new ColumnSet("statecode", "statuscode"));
            return Tuple.Create(record.GetAttributeValue<OptionSetValue>("statecode")?.Value ?? 0, record.GetAttributeValue<OptionSetValue>("statuscode")?.Value ?? -1);
        }

        private static void SetState(IOrganizationService service, string table, Guid id, int state, int status) =>
            service.Execute(new SetStateRequest
            {
                EntityMoniker = new EntityReference(table, id),
                State = new OptionSetValue(state),
                Status = new OptionSetValue(status)
            });

        public static void Deactivate(IOrganizationService service, EntityReference record)
        {
            service.Execute(new SetStateRequest
            {
                EntityMoniker = record,
                State = new OptionSetValue(1),
                Status = new OptionSetValue(-1)
            });
        }

        /// <summary>
        /// Removes child records that are really part of the parent record itself, not separate related records.
        /// The address fields on the form of an account (Address 1-2) and a contact (Address 1-3) are stored as
        /// customeraddress records with addressnumber 1, 2 (and 3). They always exist, can't be moved to another parent
        /// and can't be deleted, so they are not treated as relations. Extra addresses ("More Addresses") are normal records.
        /// </summary>
        public static void ExcludeBuiltInRecords(QueryExpression qry, string parentTable)
        {
            if (qry.EntityName == "customeraddress")
            {
                qry.Criteria.AddCondition("addressnumber", ConditionOperator.GreaterThan, BuiltInAddresses(parentTable));
            }
        }

        /// <summary>Number of built-in addresses of a table: contact has 3, account (and others) 2.</summary>
        public static int BuiltInAddresses(string parentTable) => parentTable == "contact" ? 3 : 2;

        private static bool IsDuplicateKey(string message, int code) =>
            code == DuplicateKeyError || (message ?? "").IndexOf("duplicate key", StringComparison.OrdinalIgnoreCase) >= 0;

        /// <summary>
        /// Copies an extra address to the master (Dataverse gives it the next free address number) and deletes it from the duplicate.
        /// </summary>
        private static void RecreateAddress(IOrganizationService service, Guid addressId, EntityReference master)
        {
            var source = service.Retrieve("customeraddress", addressId, new ColumnSet(true));
            var copy = new Entity("customeraddress");
            var skip = new[] { "customeraddressid", "addressnumber", "parentid", "objecttypecode", "composite", "ownerid", "owninguser", "owningteam", "owningbusinessunit" };
            foreach (var attribute in source.Attributes)
            {
                if (skip.Contains(attribute.Key) || attribute.Value == null)
                {
                    continue;
                }
                var meta = MetadataHelper.GetAttribute(service, "customeraddress", attribute.Key);
                if (meta?.IsValidForCreate == true)
                {
                    copy[attribute.Key] = attribute.Value;
                }
            }
            copy["parentid"] = master;
            service.Create(copy);
            service.Delete("customeraddress", addressId);
        }

        private static TransferResult Execute1M(IOrganizationService service, TransferCandidate candidate, OneToManyRelationshipMetadata rel,
            EntityReference source, Guid targetId, Func<bool> cancelled, Action<string, Guid, string, string> log, Action<TransferResult, int, int> onProgress,
            TransferSettings settings)
        {
            var result = new TransferResult { Candidate = candidate };
            var childentity = rel.ReferencingEntity;
            var qry = new QueryExpression(childentity) { ColumnSet = new ColumnSet(false) };
            qry.Criteria.AddCondition(rel.ReferencingAttribute, ConditionOperator.Equal, source.Id);
            ExcludeBuiltInRecords(qry, source.LogicalName);
            var duplicates = 0;
            var recreated = 0;
            var ids = RetrieveAll(service, qry).Select(e => e.Id).ToList();

            if (childentity == source.LogicalName && ids.Remove(targetId))
            {
                // Self-referencing hierarchy: the target itself is a child of the source. Pointing it to itself would be circular.
                result.Skipped++;
                log(childentity, targetId, "Skipped", "Record is the target itself (it can't point to itself)");
            }

            onProgress?.Invoke(result, 0, ids.Count);
            foreach (var batch in ids.Select((id, i) => (id, i)).GroupBy(x => x.i / BatchSize, x => x.id))
            {
                if (cancelled())
                {
                    break;
                }
                var batchids = batch.ToList();
                var request = new ExecuteMultipleRequest
                {
                    Settings = new ExecuteMultipleSettings { ContinueOnError = true, ReturnResponses = false },
                    Requests = new OrganizationRequestCollection()
                };
                foreach (var id in batchids)
                {
                    var update = new Entity(childentity, id);
                    update[candidate.UpdateAttribute] = new EntityReference(source.LogicalName, targetId);
                    request.Requests.Add(new UpdateRequest { Target = update });
                }
                var faults = new Dictionary<int, string>();
                var codes = new Dictionary<int, int>();
                try
                {
                    var response = (ExecuteMultipleResponse)service.Execute(request);
                    foreach (var item in response.Responses.Where(r => r.Fault != null))
                    {
                        faults[item.RequestIndex] = item.Fault.Message;
                        codes[item.RequestIndex] = item.Fault.ErrorCode;
                    }
                }
                catch (Exception ex)
                {
                    for (var i = 0; i < batchids.Count; i++)
                    {
                        faults[i] = ex.Message;
                    }
                }
                for (var i = 0; i < batchids.Count; i++)
                {
                    if (faults.TryGetValue(i, out var error))
                    {
                        var duplicate = IsDuplicateKey(error, codes.TryGetValue(i, out var code) ? code : 0);
                        if (duplicate && childentity == "customeraddress" && settings.RecreateAddresses)
                        {
                            // The master already uses this address number: copy the address with a new number instead
                            try
                            {
                                RecreateAddress(service, batchids[i], new EntityReference(source.LogicalName, targetId));
                                result.Succeeded++;
                                recreated++;
                                log(childentity, batchids[i], "Moved", "Copied to the master as a new address (the address number was already used there)");
                                continue;
                            }
                            catch (Exception ex)
                            {
                                error = $"Could not copy the address to the master: {ex.Message}";
                                duplicate = false;
                            }
                        }
                        if (duplicate && settings.SkipDuplicates)
                        {
                            // The master already has the same record - leave it on the duplicate, it is not an error
                            result.Skipped++;
                            duplicates++;
                            log(childentity, batchids[i], "Skipped", "The master already has an identical record (unique key) - left on the duplicate");
                            continue;
                        }
                        if (duplicate)
                        {
                            error += $" (the master already has a {childentity} record with the same unique values - check alternate keys on {childentity})";
                        }
                        result.Failed++;
                        if (result.Errors.Count < 10)
                        {
                            result.Errors.Add($"{batchids[i]}: {error}");
                        }
                        log(childentity, batchids[i], "Failed", error);
                    }
                    else
                    {
                        result.Succeeded++;
                        log(childentity, batchids[i], "Moved", null);
                    }
                }
                onProgress?.Invoke(result, result.Succeeded + result.Failed + result.Skipped, ids.Count);
            }
            if (recreated > 0)
            {
                result.Notes.Add($"{recreated} address{(recreated == 1 ? " was" : "es were")} copied to the master with a new number (the number was already used there).");
            }
            if (duplicates > 0)
            {
                result.Notes.Add($"{duplicates} record{(duplicates == 1 ? " was" : "s were")} already on the master (same unique key) and stayed on the duplicate.");
            }
            return result;
        }

        private static TransferResult ExecuteMM(IOrganizationService service, TransferCandidate candidate, ManyToManyRelationshipMetadata mm,
            EntityReference source, Guid targetId, Func<bool> cancelled, Action<string, Guid, string, string> log, Action<TransferResult, int, int> onProgress = null)
        {
            var result = new TransferResult { Candidate = candidate };
            var other = candidate.Child.EntityInfo.Metadata;
            var sourceattr = mm.Entity1LogicalName == source.LogicalName ? mm.Entity1IntersectAttribute : mm.Entity2IntersectAttribute;
            var otherattr = mm.Entity1LogicalName != source.LogicalName ? mm.Entity1IntersectAttribute : mm.Entity2IntersectAttribute;
            var qry = new QueryExpression(other.LogicalName) { ColumnSet = new ColumnSet(false) };
            qry.AddLink(mm.IntersectEntityName, other.PrimaryIdAttribute, otherattr)
                .LinkCriteria.AddCondition(sourceattr, ConditionOperator.Equal, source.Id);
            var ids = RetrieveAll(service, qry).Select(e => e.Id).ToList();
            var relationship = new Relationship(mm.SchemaName);
            var count = 0;

            foreach (var id in ids)
            {
                if (cancelled())
                {
                    break;
                }
                var related = new EntityReferenceCollection { new EntityReference(other.LogicalName, id) };
                var note = default(string);
                try
                {
                    try
                    {
                        service.Execute(new AssociateRequest
                        {
                            Target = new EntityReference(source.LogicalName, targetId),
                            Relationship = relationship,
                            RelatedEntities = related
                        });
                    }
                    catch (FaultException<OrganizationServiceFault> ex) when (IsDuplicate(ex))
                    {
                        note = "Was already linked to the target";
                    }
                    service.Execute(new DisassociateRequest
                    {
                        Target = source,
                        Relationship = relationship,
                        RelatedEntities = related
                    });
                    result.Succeeded++;
                    log(other.LogicalName, id, "Moved", note);
                }
                catch (Exception ex)
                {
                    result.Failed++;
                    if (result.Errors.Count < 10)
                    {
                        result.Errors.Add($"{id}: {ex.Message}");
                    }
                    log(other.LogicalName, id, "Failed", ex.Message);
                }
                if (++count % 5 == 0 || count == ids.Count)
                {
                    onProgress?.Invoke(result, count, ids.Count);
                }
            }
            return result;
        }

        private static bool IsDuplicate(FaultException<OrganizationServiceFault> ex) =>
            ex.Detail?.ErrorCode == DuplicateKeyError ||
            ex.Message.IndexOf("duplicate", StringComparison.OrdinalIgnoreCase) >= 0;

        private static List<Entity> RetrieveAll(IOrganizationService service, QueryExpression qry)
        {
            var records = new List<Entity>();
            qry.PageInfo = new PagingInfo { Count = 5000, PageNumber = 1 };
            while (true)
            {
                var res = service.RetrieveMultiple(qry);
                records.AddRange(res.Entities);
                if (!res.MoreRecords)
                {
                    break;
                }
                qry.PageInfo.PageNumber++;
                qry.PageInfo.PagingCookie = res.PagingCookie;
            }
            return records.GroupBy(e => e.Id).Select(g => g.First()).ToList();
        }
    }
}
