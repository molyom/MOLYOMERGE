// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// All Dataverse logic used by the Fluent UI front end: tables, search, analysis, schema, merge and deactivate.
// Methods return plain dictionaries/lists that are serialized to JSON for the web view (see WebUI/src/types.ts).

using McTools.Xrm.Connection;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Metadata;
using Microsoft.Xrm.Sdk.Query;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Web;
using System.Xml;

namespace Molyom.Merge
{
    internal partial class MergeService
    {
        private const int RecordsShownPerRelationship = 250;
        private const int SearchRows = 50;

        private static readonly string[] NativeMergeTables = { "account", "contact", "lead", "incident" };

        private IOrganizationService service;
        private ConnectionDetail connection;
        private List<EntityMetadataProxy> entities = new List<EntityMetadataProxy>();

        // The record analyzed last, and what was found - used by the merge
        private Entity lastRecord;
        private EntityMetadataProxy lastEntity;
        private Dictionary<string, QueryInfo> lastRelations = new Dictionary<string, QueryInfo>();
        private Dictionary<string, TransferCandidate> lastCandidates = new Dictionary<string, TransferCandidate>();

        private volatile bool cancelRequested;

        /// <summary>Raised to push progress to the UI: (event name, data).</summary>
        public Action<string, object> Notify = (n, d) => { };

        public AnalysisOptions Options { get; set; } = DefaultOptions();

        public bool Connected => service != null;

        public void SetConnection(IOrganizationService service, ConnectionDetail connection)
        {
            this.service = service;
            this.connection = connection;
            entities = new List<EntityMetadataProxy>();
            lastRecord = null;
            lastRelations.Clear();
            lastCandidates.Clear();
        }

        public void Cancel() => cancelRequested = true;

        #region Context and tables

        public Dictionary<string, object> GetContext() => new Dictionary<string, object>
        {
            ["connected"] = Connected,
            ["environment"] = connection?.ConnectionName ?? connection?.OrganizationFriendlyName,
            ["url"] = connection?.WebApplicationUrl,
            ["version"] = typeof(MergeService).Assembly.GetName().Version.ToString(),
            ["author"] = new Dictionary<string, object>
            {
                ["name"] = Author.Name,
                ["linkedin"] = Author.LinkedIn
            }
        };

        public List<Dictionary<string, object>> ListTables()
        {
            RequireConnection();
            if (!entities.Any())
            {
                var response = MetadataHelper.LoadEntities(service);
                entities = response.EntityMetadata
                    .Where(e => e.IsCustomizable?.Value == true && e.IsIntersect != true)
                    .Select(m => new EntityMetadataProxy(m))
                    .OrderBy(e => e.ToString())
                    .ToList();
            }
            return entities.Select(e => new Dictionary<string, object>
            {
                ["logicalName"] = e.Metadata.LogicalName,
                ["displayName"] = Label(e.Metadata.DisplayName) ?? e.Metadata.LogicalName,
                ["isCustom"] = e.Metadata.IsCustomEntity == true,
                ["isActivity"] = e.Metadata.IsActivity == true,
                ["nativeMerge"] = NativeMergeTables.Contains(e.Metadata.LogicalName)
            }).ToList();
        }

        private EntityMetadataProxy Table(string logicalName)
        {
            if (!entities.Any())
            {
                ListTables();
            }
            return entities.FirstOrDefault(e => e.Metadata.LogicalName == logicalName)
                ?? throw new Exception($"The table '{logicalName}' was not found or can't be used.");
        }

        #endregion Context and tables

        #region Search

        /// <summary>Finds records by GUID, record link, or quick find text, like the Dynamics search box.</summary>
        public Dictionary<string, object> Search(string table, string text)
        {
            RequireConnection();
            text = text?.Trim() ?? "";
            var entity = Table(table);
            EnsureQuickFind(entity);
            QueryBase qry;
            var (urlEntity, urlId) = ParseRecordUrl(text);
            if (urlId != Guid.Empty)
            {
                entity = urlEntity ?? entity;
                EnsureQuickFind(entity);
                qry = ById(entity, urlId);
            }
            else if (Guid.TryParse(text.Trim('{', '}'), out var id))
            {
                qry = ById(entity, id);
            }
            else if (!string.IsNullOrEmpty(entity.quickfindfetch))
            {
                EnsureAttributes(entity);
                var fetch = entity.quickfindfetch.ComposeQuickFindQuery(entity.Metadata.Attributes, text);
                qry = new FetchExpression(LimitFetch(fetch, SearchRows));
            }
            else
            {
                var q = new QueryExpression(entity.Metadata.LogicalName) { ColumnSet = new ColumnSet(entity.Metadata.PrimaryNameAttribute), TopCount = SearchRows };
                if (!string.IsNullOrEmpty(text))
                {
                    q.Criteria.AddCondition(entity.Metadata.PrimaryNameAttribute, ConditionOperator.Like, text.Replace("*", "%") + "%");
                }
                q.AddOrder(entity.Metadata.PrimaryNameAttribute, OrderType.Ascending);
                qry = q;
            }
            EntityCollection result;
            if (qry is QueryExpression qe)
            {
                result = RetrieveMultipleSafe(qe, entity);
            }
            else
            {
                try
                {
                    result = service.RetrieveMultiple(qry);
                }
                catch (Exception ex) when (IsChildAttributeError(ex))
                {
                    // The Quick Find view asks for a child attribute: search on the record name instead
                    var byName = new QueryExpression(entity.Metadata.LogicalName) { ColumnSet = new ColumnSet(BasicColumns(entity)), TopCount = SearchRows };
                    if (!string.IsNullOrEmpty(text))
                    {
                        byName.Criteria.AddCondition(entity.Metadata.PrimaryNameAttribute, ConditionOperator.Like, text.Replace("*", "%") + "%");
                    }
                    byName.AddOrder(entity.Metadata.PrimaryNameAttribute, OrderType.Ascending);
                    result = service.RetrieveMultiple(byName);
                }
            }
            var columns = Columns(entity);
            return new Dictionary<string, object>
            {
                ["table"] = entity.Metadata.LogicalName,
                ["columns"] = columns.Select(c => new Dictionary<string, object> { ["name"] = c.Item1, ["label"] = c.Item2 }).ToList(),
                ["rows"] = result.Entities.Select(e => Row(e, entity, columns)).ToList(),
                ["info"] = $"{result.Entities.Count}{(result.MoreRecords ? "+" : "")} {Label(entity.Metadata.DisplayCollectionName) ?? entity.Metadata.LogicalName} found"
            };
        }

        public List<Dictionary<string, object>> SearchMaster(string text)
        {
            if (lastEntity == null)
            {
                return new List<Dictionary<string, object>>();
            }
            var found = Search(lastEntity.Metadata.LogicalName, text);
            return ((List<Dictionary<string, object>>)found["rows"])
                .Where(r => (string)r["id"] != lastRecord.Id.ToString())
                .Select(r => new Dictionary<string, object> { ["id"] = r["id"], ["name"] = r["name"] })
                .ToList();
        }

        private QueryExpression ById(EntityMetadataProxy entity, Guid id)
        {
            var qry = new QueryExpression(entity.Metadata.LogicalName) { ColumnSet = new ColumnSet(QueryColumns(entity)) };
            qry.Criteria.AddCondition(entity.Metadata.PrimaryIdAttribute, ConditionOperator.Equal, id);
            return qry;
        }

        private static string LimitFetch(string fetch, int count)
        {
            var doc = new XmlDocument();
            doc.LoadXml(fetch);
            if (doc.DocumentElement is XmlElement root)
            {
                root.SetAttribute("count", count.ToString());
                root.RemoveAttribute("page");
            }
            return doc.OuterXml;
        }

        private (EntityMetadataProxy, Guid) ParseRecordUrl(string url)
        {
            if (!url.StartsWith("http", StringComparison.OrdinalIgnoreCase))
            {
                return (null, Guid.Empty);
            }
            try
            {
                var uri = new Uri(url);
                var query = HttpUtility.ParseQueryString(uri.Query);
                var idstr = query["id"];
                if (string.IsNullOrEmpty(idstr) && !string.IsNullOrEmpty(query["extraqs"]))
                {
                    idstr = HttpUtility.ParseQueryString(HttpUtility.UrlDecode(query["extraqs"]))["id"];
                }
                Guid.TryParse(idstr?.Trim('{', '}'), out var id);
                EntityMetadataProxy entity = null;
                if (!string.IsNullOrEmpty(query["etn"]))
                {
                    entity = entities.FirstOrDefault(e => e.Metadata.LogicalName == query["etn"]);
                }
                else if (int.TryParse(query["etc"], out var etc))
                {
                    entity = entities.FirstOrDefault(e => e.Metadata.ObjectTypeCode == etc);
                }
                return (entity, id);
            }
            catch
            {
                return (null, Guid.Empty);
            }
        }

        #endregion Search

        #region Analyze

        public Dictionary<string, object> Analyze(string table, Guid id)
        {
            RequireConnection();
            cancelRequested = false;
            var entity = Table(table);
            EnsureQuickFind(entity);
            var columns = new ColumnSet(QueryColumns(entity));
            if (MetadataHelper.GetAttribute(service, entity.Metadata.LogicalName, "statecode") != null)
            {
                columns.AddColumn("statecode");
            }
            Entity record;
            try
            {
                record = service.Retrieve(entity.Metadata.LogicalName, id, columns);
            }
            catch (Exception ex) when (IsChildAttributeError(ex))
            {
                // A column of the quick find view is a "child" attribute: read the record with the basic columns only
                var basic = new ColumnSet(BasicColumns(entity));
                if (columns.Columns.Contains("statecode"))
                {
                    basic.AddColumn("statecode");
                }
                record = service.Retrieve(entity.Metadata.LogicalName, id, basic);
            }
            var name = record.Name(entity);
            var ao = CopyOptions(entity);
            var rels1n = entity.Metadata.OneToManyRelationships
                .Where(r => ao.Hidden || r.AssociatedMenuConfiguration?.Behavior != AssociatedMenuBehavior.DoNotDisplay)
                .Where(r => CheckRelationshipBehavior(r, ao))
                .Where(r => CheckRelationshipType(r, ao))
                .Where(r => Related(r.ReferencingEntity, ao) != null)
                .ToList();
            var relsnn = ao.M2M
                ? entity.Metadata.ManyToManyRelationships.Where(r => Related(OtherSide(entity, r), ao) != null).ToList()
                : new List<ManyToManyRelationshipMetadata>();
            var total = Math.Max(1, rels1n.Count + relsnn.Count);
            var found = new List<QueryInfo>();
            var current = 0;

            void Report(string detail) => Progress("analyze", $"Finding everything linked to {name}", detail, current * 100 / total,
                Counter("Relationships checked", current, "informative"),
                Counter("Records found", found.Where(f => f.EntityInfo.Metadata.LogicalName != "activitypointer").Sum(f => f.Results.Entities.Count), "brand"),
                Counter("With records", found.Count(f => f.Results.Entities.Count > 0), "success"));

            foreach (var rel in rels1n)
            {
                if (cancelRequested)
                {
                    break;
                }
                current++;
                var child = Related(rel.ReferencingEntity, ao);
                Report($"Checking relationship {current} of {total}  ·  {child} via \"{rel.ReferencingAttribute}\"");
                var qi = LoadChildren(record, child, rel);
                if (qi != null && (!ao.OnlyData || qi.Results.Entities.Count > 0))
                {
                    found.Add(qi);
                }
            }
            foreach (var rel in relsnn)
            {
                if (cancelRequested)
                {
                    break;
                }
                current++;
                var other = Related(OtherSide(entity, rel), ao);
                Report($"Checking relationship {current} of {total}  ·  many-to-many with {other}");
                var qi = LoadAssociated(record, other, entity, rel);
                if (qi != null && (!ao.OnlyData || qi.Results.Entities.Count > 0))
                {
                    found.Add(qi);
                }
            }
            Report(cancelRequested ? "Stopped - the result is incomplete." : "All relationships checked.");
            EndProgress("analyze");

            lastRecord = record;
            lastEntity = entity;
            lastRelations = found.ToDictionary(Key, q => q);
            lastCandidates.Clear();

            return new Dictionary<string, object>
            {
                ["record"] = new Dictionary<string, object>
                {
                    ["id"] = record.Id.ToString(),
                    ["name"] = name,
                    ["table"] = entity.Metadata.LogicalName,
                    ["tableLabel"] = Label(entity.Metadata.DisplayName) ?? entity.Metadata.LogicalName,
                    ["active"] = !record.Contains("statecode") || record.GetAttributeValue<OptionSetValue>("statecode")?.Value == 0
                },
                ["checked"] = current,
                ["relationships"] = found.Select(RelationshipDto).ToList()
            };
        }

        private QueryInfo LoadChildren(Entity parent, EntityMetadataProxy child, OneToManyRelationshipMetadata rel)
        {
            try
            {
                EnsureQuickFind(child);
                var qry = new QueryExpression(child.Metadata.LogicalName) { ColumnSet = new ColumnSet(QueryColumns(child)) };
                qry.Criteria.AddCondition(rel.ReferencingAttribute, ConditionOperator.Equal, parent.Id);
                TransferEngine.ExcludeBuiltInRecords(qry, parent.LogicalName);
                if (!string.IsNullOrEmpty(child.Metadata.PrimaryNameAttribute))
                {
                    qry.AddOrder(child.Metadata.PrimaryNameAttribute, OrderType.Ascending);
                }
                return new QueryInfo { ParentEntity = parent, EntityInfo = child, Query = qry, Results = RetrieveMultipleSafe(qry, child), Relationship = rel };
            }
            catch
            {
                // Some tables can't be queried this way (permissions, virtual tables) - they are left out
                return null;
            }
        }

        private QueryInfo LoadAssociated(Entity parent, EntityMetadataProxy other, EntityMetadataProxy parentEntity, ManyToManyRelationshipMetadata rel)
        {
            var parentAttr = rel.Entity1LogicalName == parentEntity.Metadata.LogicalName ? rel.Entity1IntersectAttribute : rel.Entity2IntersectAttribute;
            var otherAttr = rel.Entity1LogicalName != parentEntity.Metadata.LogicalName ? rel.Entity1IntersectAttribute : rel.Entity2IntersectAttribute;
            try
            {
                EnsureQuickFind(other);
                var qry = new QueryExpression(other.Metadata.LogicalName) { ColumnSet = new ColumnSet(QueryColumns(other)) };
                qry.AddLink(rel.IntersectEntityName, other.Metadata.PrimaryIdAttribute, otherAttr).LinkCriteria.AddCondition(parentAttr, ConditionOperator.Equal, parent.Id);
                if (!string.IsNullOrEmpty(other.Metadata.PrimaryNameAttribute))
                {
                    qry.AddOrder(other.Metadata.PrimaryNameAttribute, OrderType.Ascending);
                }
                return new QueryInfo { ParentEntity = parent, EntityInfo = other, Query = qry, Results = RetrieveMultipleSafe(qry, other), Relationship = rel };
            }
            catch
            {
                return null;
            }
        }

        private Dictionary<string, object> RelationshipDto(QueryInfo q)
        {
            var columns = Columns(q.EntityInfo).Take(3).ToList();
            var dto = new Dictionary<string, object>
            {
                ["key"] = Key(q),
                ["schemaName"] = q.Relationship.SchemaName,
                ["kind"] = q.Relationship is ManyToManyRelationshipMetadata ? "NN" : "1N",
                ["table"] = q.EntityInfo.Metadata.LogicalName,
                ["tableLabel"] = Label(q.EntityInfo.Metadata.DisplayName) ?? q.EntityInfo.Metadata.LogicalName,
                ["label"] = SafeCollectionName(q),
                ["via"] = q.Relationship is OneToManyRelationshipMetadata r1 ? r1.ReferencingAttribute : ((ManyToManyRelationshipMetadata)q.Relationship).IntersectEntityName,
                ["count"] = q.Results.Entities.Count,
                ["more"] = q.Results.MoreRecords,
                ["columns"] = columns.Select(c => new Dictionary<string, object> { ["name"] = c.Item1, ["label"] = c.Item2 }).ToList(),
                ["records"] = q.Results.Entities.Take(RecordsShownPerRelationship).Select(e => Row(e, q.EntityInfo, columns)).ToList()
            };
            if (q.Relationship is OneToManyRelationshipMetadata rel)
            {
                dto["cascade"] = CascadeDto(rel.CascadeConfiguration);
            }
            return dto;
        }

        private static string Key(QueryInfo q) => $"{q.Relationship.SchemaName}|{q.EntityInfo.Metadata.LogicalName}";

        #endregion Analyze

        #region Schema

        public List<Dictionary<string, object>> Schema(string table)
        {
            RequireConnection();
            var entity = Table(table);
            var ao = CopyOptions(entity);
            var list = new List<Dictionary<string, object>>();
            foreach (var rel in entity.Metadata.OneToManyRelationships
                .Where(r => CheckRelationshipBehavior(r, ao) && CheckRelationshipType(r, ao))
                .OrderBy(r => r.ReferencingEntity))
            {
                var child = Related(rel.ReferencingEntity, ao);
                if (child == null)
                {
                    continue;
                }
                list.Add(new Dictionary<string, object>
                {
                    ["schemaName"] = rel.SchemaName,
                    ["kind"] = "1N",
                    ["table"] = child.Metadata.LogicalName,
                    ["tableLabel"] = Label(child.Metadata.DisplayName) ?? child.Metadata.LogicalName,
                    ["label"] = Label(child.Metadata.DisplayCollectionName) ?? child.Metadata.LogicalName,
                    ["via"] = rel.ReferencingAttribute,
                    ["cascade"] = CascadeDto(rel.CascadeConfiguration),
                    ["hidden"] = rel.AssociatedMenuConfiguration?.Behavior == AssociatedMenuBehavior.DoNotDisplay
                });
            }
            if (ao.M2M)
            {
                foreach (var rel in entity.Metadata.ManyToManyRelationships)
                {
                    var other = Related(OtherSide(entity, rel), ao);
                    if (other == null)
                    {
                        continue;
                    }
                    list.Add(new Dictionary<string, object>
                    {
                        ["schemaName"] = rel.SchemaName,
                        ["kind"] = "NN",
                        ["table"] = other.Metadata.LogicalName,
                        ["tableLabel"] = Label(other.Metadata.DisplayName) ?? other.Metadata.LogicalName,
                        ["label"] = Label(other.Metadata.DisplayCollectionName) ?? other.Metadata.LogicalName,
                        ["via"] = rel.IntersectEntityName,
                        ["hidden"] = false
                    });
                }
            }
            return list;
        }

        #endregion Schema

        #region Merge

        public List<Dictionary<string, object>> PrepareMerge()
        {
            RequireAnalysis();
            var name = lastRecord.Name(lastEntity);
            var list = lastRelations.Values.Where(q => q.Results.Entities.Count > 0).ToList();
            lastCandidates.Clear();
            var i = 0;
            foreach (var q in list)
            {
                i++;
                Progress("prepare", $"Preparing the merge of {name}", $"Checking if {SafeCollectionName(q)} can be moved  ·  {i} of {list.Count}", i * 100 / Math.Max(1, list.Count));
                lastCandidates[Key(q)] = TransferEngine.Evaluate(service, q);
            }
            EndProgress("prepare");
            return lastCandidates.Select(kv => new Dictionary<string, object>
            {
                ["key"] = kv.Key,
                ["label"] = SafeCollectionName(kv.Value.Child),
                ["table"] = kv.Value.TableName,
                ["via"] = kv.Value.LinkedThrough,
                ["count"] = kv.Value.FoundCount,
                ["more"] = kv.Value.Child.Results.MoreRecords,
                ["supported"] = kv.Value.Supported,
                ["reason"] = kv.Value.Reason
            }).OrderBy(d => !(bool)d["supported"]).ThenByDescending(d => (int)d["count"]).ToList();
        }

        public Dictionary<string, object> VerifyMaster(string text)
        {
            RequireAnalysis();
            text = text?.Trim() ?? "";
            if (!Guid.TryParse(text.Trim('{', '}'), out var id))
            {
                var (urlEntity, urlId) = ParseRecordUrl(text);
                if (urlId == Guid.Empty)
                {
                    throw new Exception("That is not a valid GUID or record link.");
                }
                if (urlEntity != null && urlEntity.Metadata.LogicalName != lastEntity.Metadata.LogicalName)
                {
                    throw new Exception($"The link points to a {urlEntity} record, but the master must also be a {lastEntity}.");
                }
                id = urlId;
            }
            if (id == lastRecord.Id)
            {
                throw new Exception("The master can't be the same record as the duplicate.");
            }
            var meta = lastEntity.Metadata;
            var columns = new ColumnSet(meta.PrimaryNameAttribute);
            var hasState = MetadataHelper.GetAttribute(service, meta.LogicalName, "statecode") != null;
            if (hasState)
            {
                columns.AddColumn("statecode");
            }
            Entity master;
            try
            {
                master = service.Retrieve(meta.LogicalName, id, columns);
            }
            catch (Exception ex)
            {
                throw new Exception($"No {lastEntity} found with id {id}. ({ex.Message})");
            }
            return new Dictionary<string, object>
            {
                ["id"] = id.ToString(),
                ["name"] = master.Name(lastEntity),
                ["warning"] = hasState && master.GetAttributeValue<OptionSetValue>("statecode")?.Value > 0 ? "The master record is inactive. You can still merge into it." : null
            };
        }

        public Dictionary<string, object> Merge(Guid masterId, string masterName, IEnumerable<string> keys, TransferSettings settings)
        {
            RequireAnalysis();
            cancelRequested = false;
            var selected = keys.Where(k => lastCandidates.ContainsKey(k) && lastCandidates[k].Supported).Select(k => lastCandidates[k]).ToList();
            if (!selected.Any())
            {
                throw new Exception("Nothing selected to merge.");
            }
            var source = lastRecord.ToEntityReference();
            var sourceName = lastRecord.Name(lastEntity);
            var title = $"Merging {sourceName} into {masterName}";
            var native = settings.UseNativeMerge && TransferEngine.SupportsNativeMerge(source.LogicalName);
            int nativeMoved = 0, nativeFailed = 0;
            string nativeError = null;
            var notes = new List<string>();
            var planned = selected.Sum(c => c.FoundCount);
            Directory.CreateDirectory(TransferEngine.LogFolder);
            var outcome = new TransferOutcome
            {
                LogPath = Path.Combine(TransferEngine.LogFolder, $"Merge_{source.LogicalName}_{source.Id}_{DateTime.Now:yyyyMMdd_HHmmss}.csv")
            };
            using (var log = new StreamWriter(outcome.LogPath, false, System.Text.Encoding.UTF8))
            {
                log.WriteLine("# Molyom Merge - merge log");
                log.WriteLine($"# Environment;{connection?.WebApplicationUrl ?? connection?.ConnectionName}");
                log.WriteLine($"# Duplicate;{source.LogicalName};{source.Id};{Csv(sourceName)}");
                log.WriteLine($"# Master;{source.LogicalName};{masterId};{Csv(masterName)}");
                log.WriteLine("Timestamp;Relationship;Table;RecordId;Status;Message");
                var index = 0;
                if (native)
                {
                    // Dynamics' own merge: one request moves every relationship (also activity parties of closed activities),
                    // marks the duplicate as merged and deactivates it
                    Progress("merge", title, "Dynamics is merging the records: all relationships, activities, notes and e-mail recipients…", -1,
                        Counter("Planned", planned, "informative"));
                    try
                    {
                        var filled = TransferEngine.NativeMerge(service, source.LogicalName, source.Id, masterId, settings.FillEmptyFields, notes);
                        nativeMoved = planned;
                        log.WriteLine($"{DateTime.Now:s};MergeRequest;{source.LogicalName};{source.Id};Merged;Merged by Dynamics into {masterId}");
                        notes.Add("Merged with the Dynamics merge: all related records, activities (also closed ones), e-mail senders/recipients and notes now belong to the master.");
                        notes.Add("Dynamics marked the duplicate as merged and deactivated it.");
                        if (filled.Any())
                        {
                            notes.Add($"{filled.Count} empty field{(filled.Count == 1 ? "" : "s")} of the master filled from the duplicate: {string.Join(", ", filled.Take(12))}{(filled.Count > 12 ? "…" : "")}");
                            log.WriteLine($"{DateTime.Now:s};MergeRequest;{source.LogicalName};{masterId};Filled;{Csv(string.Join(", ", filled))}");
                        }
                    }
                    catch (Exception ex)
                    {
                        nativeFailed = planned;
                        nativeError = ex.Message;
                        log.WriteLine($"{DateTime.Now:s};MergeRequest;{source.LogicalName};{source.Id};Failed;{Csv(ex.Message)}");
                    }
                }
                foreach (var candidate in native ? new List<TransferCandidate>() : selected)
                {
                    if (cancelRequested)
                    {
                        break;
                    }
                    index++;
                    var movedBefore = outcome.Moved;
                    var failedBefore = outcome.Failed;
                    var relname = candidate.Child.Relationship.SchemaName;
                    var label = SafeCollectionName(candidate.Child);
                    var i = index;
                    var result = TransferEngine.Execute(service, candidate, source, masterId, () => cancelRequested,
                        (entity, id, status, message) => log.WriteLine($"{DateTime.Now:s};{relname};{entity};{id};{status};{Csv(message)}"),
                        (partial, done, total) =>
                        {
                            var share = total > 0 ? done / (double)total : 1;
                            Progress("merge", title, $"Relationship {i} of {selected.Count}  ·  {label}: {done:N0} of {total:N0} records moved to the master",
                                (int)(((i - 1) + share) * 100 / selected.Count),
                                Counter("Moved", movedBefore + partial.Succeeded, "success"),
                                Counter("Failed", failedBefore + partial.Failed, "danger"),
                                Counter("Planned", planned, "informative"));
                        }, settings);
                    outcome.Results.Add(result);
                    log.Flush();
                }
            }
            outcome.Cancelled = cancelRequested;
            if (!native && settings.FillEmptyFields && !outcome.Cancelled)
            {
                try
                {
                    var filled = TransferEngine.FillEmptyFields(service, source.LogicalName, source.Id, masterId, notes);
                    if (filled.Any())
                    {
                        notes.Add($"{filled.Count} empty field{(filled.Count == 1 ? "" : "s")} of the master filled from the duplicate: {string.Join(", ", filled.Take(12))}{(filled.Count > 12 ? "…" : "")}");
                        File.AppendAllText(outcome.LogPath, $"{DateTime.Now:s};-;{source.LogicalName};{masterId};Filled;{Csv(string.Join(", ", filled))}\r\n");
                    }
                }
                catch (Exception ex)
                {
                    notes.Add($"The empty fields of the master could not be filled: {ex.Message}");
                }
            }
            var deactivation = TransferEngine.GetDeactivationInfo(service, source);
            outcome.CanDeactivate = deactivation.Item1;
            outcome.DeactivateNote = native && nativeError == null ? "Dynamics already deactivated the duplicate and marked it as merged into the master." : deactivation.Item2;
            EndProgress("merge");
            lastLogPath = outcome.LogPath;
            var results = outcome.Results.Select(r => new Dictionary<string, object>
            {
                ["key"] = Key(r.Candidate.Child),
                ["label"] = SafeCollectionName(r.Candidate.Child),
                ["moved"] = r.Succeeded,
                ["failed"] = r.Failed,
                ["skipped"] = r.Skipped,
                ["errors"] = r.Errors,
                ["notes"] = r.Notes
            }).ToList();
            if (native)
            {
                results.Insert(0, new Dictionary<string, object>
                {
                    ["key"] = "native",
                    ["label"] = "Dynamics merge (all relationships)",
                    ["moved"] = nativeMoved,
                    ["failed"] = nativeFailed,
                    ["skipped"] = 0,
                    ["errors"] = nativeError == null ? new List<string>() : new List<string> { nativeError },
                    ["notes"] = notes
                });
            }
            else if (notes.Any())
            {
                results.Add(new Dictionary<string, object>
                {
                    ["key"] = "fields",
                    ["label"] = "Fields of the master",
                    ["moved"] = 0,
                    ["failed"] = 0,
                    ["skipped"] = 0,
                    ["errors"] = new List<string>(),
                    ["notes"] = notes
                });
            }
            return new Dictionary<string, object>
            {
                ["moved"] = outcome.Moved + nativeMoved,
                ["failed"] = outcome.Failed + nativeFailed,
                ["native"] = native,
                ["notes"] = notes,
                ["skipped"] = outcome.Results.Sum(r => r.Skipped),
                ["cancelled"] = outcome.Cancelled,
                ["logPath"] = outcome.LogPath,
                ["canDeactivate"] = outcome.CanDeactivate,
                ["deactivateNote"] = outcome.DeactivateNote,
                ["results"] = results
            };
        }

        private string lastLogPath;

        public void DeactivateDuplicate()
        {
            RequireAnalysis();
            var name = lastRecord.Name(lastEntity);
            Progress("deactivate", "Deactivating the duplicate", $"Setting {name} to inactive…", -1);
            try
            {
                TransferEngine.Deactivate(service, lastRecord.ToEntityReference());
                if (lastLogPath != null)
                {
                    try
                    {
                        File.AppendAllText(lastLogPath, $"{DateTime.Now:s};-;{lastRecord.LogicalName};{lastRecord.Id};Deactivated;Duplicate set to inactive\r\n");
                    }
                    catch
                    {
                        // the log is a help, not a reason to fail
                    }
                }
            }
            finally
            {
                EndProgress("deactivate");
            }
        }

        #endregion Merge

        #region Links

        public string RecordUrl(string table, Guid id)
        {
            var url = connection?.WebApplicationUrl;
            if (string.IsNullOrEmpty(url))
            {
                url = $"{connection?.ServerName}/{connection?.Organization}";
                if (!url.StartsWith("http", StringComparison.OrdinalIgnoreCase))
                {
                    url = "https://" + url;
                }
            }
            if (table == "activitypointer")
            {
                // Open the real activity type
                try
                {
                    var activity = service.Retrieve("activitypointer", id, new ColumnSet("activitytypecode"));
                    table = activity.GetAttributeValue<string>("activitytypecode") ?? table;
                }
                catch
                {
                    // fall back to the generic url
                }
            }
            return $"{url.TrimEnd('/')}/main.aspx?etn={table}&pagetype=entityrecord&id={id}";
        }

        #endregion Links

        #region Options

        public static AnalysisOptions DefaultOptions()
        {
            var ao = new AnalysisOptions { M2M = false };
            ao.AssignTypes.AddRange(new[] { CascadeType.Cascade, CascadeType.Active, CascadeType.UserOwned, CascadeType.NoCascade });
            ao.ShareTypes.AddRange(new[] { CascadeType.Cascade, CascadeType.Active, CascadeType.UserOwned, CascadeType.NoCascade });
            ao.DeleteTypes.AddRange(new[] { CascadeType.Cascade, CascadeType.RemoveLink, CascadeType.Restrict, CascadeType.NoCascade });
            return ao;
        }

        public Dictionary<string, object> OptionsDto() => new Dictionary<string, object>
        {
            ["activities"] = Options.IsActivity,
            ["bpf"] = Options.IsBPF,
            ["privateTables"] = Options.IsPrivate,
            ["notAdvancedFind"] = Options.IsNotValid4AF,
            ["hidden"] = Options.Hidden,
            ["onlyData"] = Options.OnlyData,
            ["regarding"] = Options.Regarding,
            ["manyToMany"] = Options.M2M,
            ["userOwned"] = Options.UserOwned,
            ["userCreated"] = Options.UserCreated,
            ["userModified"] = Options.UserModified,
            ["userOnBehalf"] = Options.UserOnBehalf,
            ["assign"] = Options.AssignTypes.Select(t => t.ToString()).ToList(),
            ["share"] = Options.ShareTypes.Select(t => t.ToString()).ToList(),
            ["delete"] = Options.DeleteTypes.Select(t => t.ToString()).ToList()
        };

        public void SetOptions(Dictionary<string, object> o)
        {
            if (o == null)
            {
                return;
            }
            bool B(string k, bool d) => o.TryGetValue(k, out var v) && v is bool b ? b : d;
            List<CascadeType> L(string k) => o.TryGetValue(k, out var v) && v is System.Collections.IEnumerable list
                ? list.Cast<object>().Select(x => Enum.TryParse(x?.ToString(), out CascadeType t) ? (CascadeType?)t : null).Where(t => t.HasValue).Select(t => t.Value).ToList()
                : new List<CascadeType>();
            Options = new AnalysisOptions
            {
                IsActivity = B("activities", true),
                IsBPF = B("bpf", false),
                IsPrivate = B("privateTables", false),
                IsNotValid4AF = B("notAdvancedFind", false),
                Hidden = B("hidden", true),
                OnlyData = B("onlyData", true),
                Regarding = B("regarding", true),
                M2M = B("manyToMany", false),
                UserOwned = B("userOwned", true),
                UserCreated = B("userCreated", true),
                UserModified = B("userModified", true),
                UserOnBehalf = B("userOnBehalf", false),
                AssignTypes = L("assign"),
                ShareTypes = L("share"),
                DeleteTypes = L("delete")
            };
        }

        private AnalysisOptions CopyOptions(EntityMetadataProxy parent) => new AnalysisOptions(parent)
        {
            IsActivity = Options.IsActivity,
            IsBPF = Options.IsBPF,
            IsPrivate = Options.IsPrivate,
            IsNotValid4AF = Options.IsNotValid4AF,
            Hidden = Options.Hidden,
            OnlyData = Options.OnlyData,
            Regarding = Options.Regarding,
            M2M = Options.M2M,
            UserOwned = Options.UserOwned,
            UserCreated = Options.UserCreated,
            UserModified = Options.UserModified,
            UserOnBehalf = Options.UserOnBehalf,
            AssignTypes = Options.AssignTypes.ToList(),
            ShareTypes = Options.ShareTypes.ToList(),
            DeleteTypes = Options.DeleteTypes.ToList()
        };

        #endregion Options

        #region Helpers

        private void RequireConnection()
        {
            if (service == null)
            {
                throw new Exception("Not connected. Connect to an environment first.");
            }
        }

        private void RequireAnalysis()
        {
            RequireConnection();
            if (lastRecord == null)
            {
                throw new Exception("Analyze a record first.");
            }
        }

        private void Progress(string op, string title, string detail, int percent, params Dictionary<string, object>[] counters) =>
            Notify("progress", new Dictionary<string, object>
            {
                ["op"] = op,
                ["title"] = title,
                ["detail"] = detail,
                ["percent"] = percent,
                ["counters"] = counters.ToList()
            });

        private void EndProgress(string op) => Notify("progressEnd", new Dictionary<string, object> { ["op"] = op });

        private static Dictionary<string, object> Counter(string label, int value, string tone) =>
            new Dictionary<string, object> { ["label"] = label, ["value"] = value, ["tone"] = tone };

        private static Dictionary<string, object> CascadeDto(CascadeConfiguration c) => new Dictionary<string, object>
        {
            ["assign"] = c?.Assign?.ToString(),
            ["share"] = c?.Share?.ToString(),
            ["unshare"] = c?.Unshare?.ToString(),
            ["reparent"] = c?.Reparent?.ToString(),
            ["delete"] = c?.Delete?.ToString()
        };

        private static string Label(Microsoft.Xrm.Sdk.Label label) => label?.UserLocalizedLabel?.Label;

        private static string SafeCollectionName(QueryInfo q)
        {
            try
            {
                return q.CollectionDisplayName ?? q.EntityInfo.Metadata.LogicalName;
            }
            catch
            {
                return Label(q.EntityInfo.Metadata.DisplayCollectionName) ?? q.EntityInfo.Metadata.LogicalName;
            }
        }

        private static string Csv(string text) => text?.Replace(";", ",").Replace("\r", " ").Replace("\n", " ");

        private static string OtherSide(EntityMetadataProxy entity, ManyToManyRelationshipMetadata rel) =>
            rel.Entity1LogicalName != entity.Metadata.LogicalName ? rel.Entity1LogicalName : rel.Entity2LogicalName;

        private EntityMetadataProxy Related(string logicalName, AnalysisOptions ao)
        {
            var result = entities.FirstOrDefault(e => e.Metadata.LogicalName == logicalName);
            if (result == null)
            {
                return null;
            }
            var m = result.Metadata;
            if (!ao.IsActivity && m.IsActivity == true) return null;
            if (!ao.IsNotValid4AF && m.IsValidForAdvancedFind != true) return null;
            if (!ao.IsBPF && m.IsBPFEntity == true) return null;
            if (!ao.IsPrivate && m.IsPrivate == true) return null;
            return result;
        }

        private static bool CheckRelationshipBehavior(OneToManyRelationshipMetadata relation, AnalysisOptions ao)
        {
            var c = relation.CascadeConfiguration;
            bool In(List<CascadeType> list, CascadeType? t) => t.HasValue && list.Contains(t.Value);
            return (In(ao.AssignTypes, c.Assign) || In(ao.AssignTypes, c.Reparent))
                && (In(ao.ShareTypes, c.Share) || In(ao.ShareTypes, c.Unshare))
                && In(ao.DeleteTypes, c.Delete);
        }

        private static bool CheckRelationshipType(OneToManyRelationshipMetadata relation, AnalysisOptions ao)
        {
            if (relation.ReferencingAttribute == "regardingobjectid" && !ao.Regarding)
            {
                return false;
            }
            if (relation.ReferencedEntity == User.EntityName)
            {
                if (relation.ReferencingAttribute == "owninguser" && !ao.UserOwned) return false;
                if (relation.ReferencingAttribute == "createdby" && !ao.UserCreated) return false;
                if (relation.ReferencingAttribute == "modifiedby" && !ao.UserModified) return false;
                if (relation.ReferencingAttribute.EndsWith("onbehalfby") && !ao.UserOnBehalf) return false;
            }
            return true;
        }

        private void EnsureQuickFind(EntityMetadataProxy entity)
        {
            if (entity.layoutcolumns != null)
            {
                return;
            }
            try
            {
                var qf = service.GetQuickFind((int)entity.Metadata.ObjectTypeCode);
                entity.quickfindfetch = qf.Item1;
                entity.layoutcolumns = qf.Item2 ?? new List<string>();
            }
            catch
            {
                entity.layoutcolumns = new List<string>();
            }
        }

        private void EnsureAttributes(EntityMetadataProxy entity)
        {
            if (entity.Metadata.Attributes != null)
            {
                return;
            }
            var details = MetadataHelper.LoadEntityDetails(service, entity.Metadata.LogicalName);
            if (details?.EntityMetadata?.Count > 0)
            {
                entity.Metadata = details.EntityMetadata[0];
            }
        }

        /// <summary>
        /// "Cannot specify child attributes in the columnset" - Dataverse refuses a read that asks for a helper field
        /// such as the name of a lookup. Such reads are retried with the basic columns.
        /// </summary>
        private static bool IsChildAttributeError(Exception ex) =>
            (ex?.Message ?? "").IndexOf("child attributes", StringComparison.OrdinalIgnoreCase) >= 0;

        /// <summary>The columns every read can safely ask for: the primary name (and the activity type for activities).</summary>
        private static string[] BasicColumns(EntityMetadataProxy entity)
        {
            var columns = new List<string>();
            if (!string.IsNullOrEmpty(entity.Metadata.PrimaryNameAttribute))
            {
                columns.Add(entity.Metadata.PrimaryNameAttribute);
            }
            if (entity.Metadata.LogicalName == "activitypointer")
            {
                columns.Add("activitytypecode");
            }
            return columns.ToArray();
        }

        /// <summary>RetrieveMultiple that falls back to the basic columns when a view column is a child attribute.</summary>
        private EntityCollection RetrieveMultipleSafe(QueryExpression qry, EntityMetadataProxy entity)
        {
            try
            {
                return service.RetrieveMultiple(qry);
            }
            catch (Exception ex) when (IsChildAttributeError(ex))
            {
                qry.ColumnSet = new ColumnSet(BasicColumns(entity));
                return service.RetrieveMultiple(qry);
            }
        }

        private string[] QueryColumns(EntityMetadataProxy entity)
        {
            var columns = new List<string>();
            if (!string.IsNullOrEmpty(entity.Metadata.PrimaryNameAttribute))
            {
                columns.Add(entity.Metadata.PrimaryNameAttribute);
            }
            if (!string.IsNullOrEmpty(entity.quickfindfetch))
            {
                columns.AddRange(entity.quickfindfetch.GetQueryColumns());
            }
            if (entity.Metadata.LogicalName == "activitypointer")
            {
                columns.Add("activitytypecode");
            }
            // Leave out "child" attributes such as the name of a lookup (e.g. pes_countryidname):
            // Retrieve refuses them with "Cannot specify child attributes in the columnset"
            return columns.Distinct()
                .Where(c => string.IsNullOrEmpty(MetadataHelper.GetAttribute(service, entity.Metadata.LogicalName, c)?.AttributeOf))
                .ToArray();
        }

        /// <summary>Columns to show for a table: the quick find view layout, without the primary name. (logical name, label)</summary>
        private List<Tuple<string, string>> Columns(EntityMetadataProxy entity)
        {
            return (entity.layoutcolumns ?? new List<string>())
                .Select(c => c.Trim())
                .Where(c => !string.IsNullOrEmpty(c) && c != entity.Metadata.PrimaryNameAttribute && !c.Contains("."))
                .Distinct()
                .Take(4)
                .Select(c => Tuple.Create(c, Label(MetadataHelper.GetAttribute(service, entity.Metadata.LogicalName, c)?.DisplayName) ?? c))
                .ToList();
        }

        private static Dictionary<string, object> Row(Entity e, EntityMetadataProxy entity, List<Tuple<string, string>> columns) => new Dictionary<string, object>
        {
            ["id"] = e.Id.ToString(),
            ["name"] = e.Name(entity),
            ["values"] = columns.ToDictionary(c => c.Item1, c => Format(e, c.Item1))
        };

        private static string Format(Entity e, string attribute)
        {
            if (e.FormattedValues.Contains(attribute))
            {
                return e.FormattedValues[attribute];
            }
            if (!e.Contains(attribute))
            {
                return "";
            }
            var value = e[attribute];
            if (value is AliasedValue aliased)
            {
                value = aliased.Value;
            }
            switch (value)
            {
                case EntityReference r: return r.Name ?? r.Id.ToString();
                case OptionSetValue o: return o.Value.ToString();
                case Money m: return m.Value.ToString("N2");
                case DateTime d: return d.ToLocalTime().ToString("g");
                default: return value?.ToString() ?? "";
            }
        }

        #endregion Helpers
    }
}
