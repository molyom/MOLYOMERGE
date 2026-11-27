// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// Bulk merge: read a sheet of Master / Slave pairs, validate it, and merge every slave into its master.

using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Metadata;
using Microsoft.Xrm.Sdk.Query;
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

namespace Molyom.Merge
{
    internal partial class MergeService
    {
        private static readonly Regex MasterHeader = new Regex(@"master|keep|primary|winner|target|maestro|principal|mantener", RegexOptions.IgnoreCase);
        private static readonly Regex SlaveHeader = new Regex(@"slave|duplicate|dupl|source|loser|merge|esclavo|eliminar|secondary", RegexOptions.IgnoreCase);

        // Relationship list per table + options, so a bulk run checks the metadata only once
        private readonly Dictionary<string, List<TransferCandidate>> bulkCandidates = new Dictionary<string, List<TransferCandidate>>();

        #region Read the file

        /// <summary>Reads an uploaded file (base64) and returns the chosen sheet with a guess of the Master and Slave columns.</summary>
        public Dictionary<string, object> ParseSheet(string fileName, string base64, string sheetName)
        {
            var sheets = ExcelFile.Read(Convert.FromBase64String(base64), fileName);
            if (!sheets.Any())
            {
                throw new Exception("The file has no sheets.");
            }
            var sheet = sheets.FirstOrDefault(s => s.Name == sheetName)
                ?? sheets.FirstOrDefault(s => s.Rows.Any(r => r.Any(c => !string.IsNullOrWhiteSpace(c))))
                ?? sheets[0];
            var rows = sheet.Rows;
            var width = rows.Any() ? rows.Max(r => r.Count) : 0;
            var first = rows.FirstOrDefault() ?? new List<string>();
            var hasHeader = first.Any(c => !string.IsNullOrWhiteSpace(c) && !LooksLikeId(c));
            var headers = Enumerable.Range(0, Math.Max(width, 2))
                .Select(i => hasHeader && i < first.Count && !string.IsNullOrWhiteSpace(first[i]) ? first[i].Trim() : $"Column {ColumnLetter(i)}")
                .ToList();
            var masterCol = headers.FindIndex(h => MasterHeader.IsMatch(h));
            var slaveCol = headers.FindIndex(h => SlaveHeader.IsMatch(h) && !MasterHeader.IsMatch(h));
            if (masterCol < 0) masterCol = slaveCol == 0 ? 1 : 0;
            if (slaveCol < 0 || slaveCol == masterCol) slaveCol = masterCol == 0 ? 1 : 0;
            var data = rows.Skip(hasHeader ? 1 : 0)
                .Select((r, i) => new { Row = i + (hasHeader ? 2 : 1), Cells = r })
                .Where(r => r.Cells.Any(c => !string.IsNullOrWhiteSpace(c)))
                .ToList();
            return new Dictionary<string, object>
            {
                ["fileName"] = fileName,
                ["sheets"] = sheets.Select(s => s.Name).ToList(),
                ["sheet"] = sheet.Name,
                ["hasHeader"] = hasHeader,
                ["headers"] = headers,
                ["masterColumn"] = masterCol,
                ["slaveColumn"] = slaveCol,
                ["rows"] = data.Select(r => new Dictionary<string, object>
                {
                    ["row"] = r.Row,
                    ["cells"] = Enumerable.Range(0, headers.Count).Select(i => i < r.Cells.Count ? (r.Cells[i] ?? "").Trim() : "").ToList()
                }).ToList()
            };
        }

        private static bool LooksLikeId(string text) =>
            Guid.TryParse(text.Trim().Trim('{', '}'), out _) || text.Trim().StartsWith("http", StringComparison.OrdinalIgnoreCase);

        private static string ColumnLetter(int index)
        {
            var name = "";
            index++;
            while (index > 0)
            {
                name = (char)('A' + (index - 1) % 26) + name;
                index = (index - 1) / 26;
            }
            return name;
        }

        #endregion Read the file

        #region Validate

        private class PairCheck
        {
            public int Row;
            public string MasterText;
            public string SlaveText;
            public Guid Master;
            public Guid Slave;
            public string MasterName;
            public string SlaveName;
            public List<string> Errors = new List<string>();
            public List<string> Warnings = new List<string>();
        }

        /// <summary>Checks every pair: valid ids, records exist in the table, no self-merge, no duplicate slaves, no chains.</summary>
        public Dictionary<string, object> BulkValidate(string table, IEnumerable pairs)
        {
            RequireConnection();
            cancelRequested = false;
            var entity = Table(table);
            var meta = entity.Metadata;
            var hasState = MetadataHelper.GetAttribute(service, meta.LogicalName, "statecode") != null;
            var checks = new List<PairCheck>();
            foreach (var item in pairs.Cast<Dictionary<string, object>>())
            {
                var check = new PairCheck
                {
                    Row = Convert.ToInt32(item["row"]),
                    MasterText = item.TryGetValue("master", out var m) ? m?.ToString()?.Trim() ?? "" : "",
                    SlaveText = item.TryGetValue("slave", out var s) ? s?.ToString()?.Trim() ?? "" : ""
                };
                check.Master = ParseId(check.MasterText, entity, "Master", check.Errors);
                check.Slave = ParseId(check.SlaveText, entity, "Slave", check.Errors);
                checks.Add(check);
            }

            // Look up all records in batches
            var ids = checks.SelectMany(c => new[] { c.Master, c.Slave }).Where(id => id != Guid.Empty).Distinct().ToList();
            var found = new Dictionary<Guid, Entity>();
            const int batch = 200;
            for (var i = 0; i < ids.Count; i += batch)
            {
                if (cancelRequested)
                {
                    break;
                }
                Progress("validate", $"Checking {checks.Count} rows", $"Looking up records {i + 1}-{Math.Min(i + batch, ids.Count)} of {ids.Count} in {entity}",
                    i * 100 / Math.Max(1, ids.Count), Counter("Records found", found.Count, "success"));
                var qry = new QueryExpression(meta.LogicalName) { ColumnSet = new ColumnSet(meta.PrimaryNameAttribute) };
                if (hasState)
                {
                    qry.ColumnSet.AddColumn("statecode");
                }
                qry.Criteria.AddCondition(meta.PrimaryIdAttribute, ConditionOperator.In, ids.Skip(i).Take(batch).Cast<object>().ToArray());
                foreach (var e in service.RetrieveMultiple(qry).Entities)
                {
                    found[e.Id] = e;
                }
            }
            EndProgress("validate");

            var slaveRows = checks.Where(c => c.Slave != Guid.Empty).GroupBy(c => c.Slave).ToDictionary(g => g.Key, g => g.Select(c => c.Row).ToList());
            foreach (var c in checks)
            {
                if (c.Master != Guid.Empty)
                {
                    if (found.TryGetValue(c.Master, out var master))
                    {
                        c.MasterName = master.Name(entity);
                        if (hasState && master.GetAttributeValue<OptionSetValue>("statecode")?.Value > 0)
                        {
                            c.Warnings.Add("The master is inactive. With the Dynamics merge it is reactivated for the merge and set back to inactive.");
                        }
                    }
                    else
                    {
                        c.Errors.Add($"Master {c.Master} was not found in {entity}.");
                    }
                }
                if (c.Slave != Guid.Empty)
                {
                    if (found.TryGetValue(c.Slave, out var slave))
                    {
                        c.SlaveName = slave.Name(entity);
                        if (hasState && slave.GetAttributeValue<OptionSetValue>("statecode")?.Value > 0)
                        {
                            c.Warnings.Add("The slave is inactive. With the Dynamics merge it is reactivated just for the merge (the merge deactivates it again).");
                        }
                    }
                    else
                    {
                        c.Errors.Add($"Slave {c.Slave} was not found in {entity}.");
                    }
                }
                if (c.Master != Guid.Empty && c.Master == c.Slave)
                {
                    c.Errors.Add("Master and slave are the same record.");
                }
                if (c.Slave != Guid.Empty && slaveRows.TryGetValue(c.Slave, out var rowsOfSlave) && rowsOfSlave.Count > 1 && rowsOfSlave[0] != c.Row)
                {
                    c.Errors.Add($"This slave is already merged in row {rowsOfSlave[0]}.");
                }
                if (c.Master != Guid.Empty && slaveRows.TryGetValue(c.Master, out var rowsWhereMasterIsSlave))
                {
                    c.Errors.Add($"The master is itself merged away as a slave in row {rowsWhereMasterIsSlave[0]}. Use the master of that row instead.");
                }
            }

            return new Dictionary<string, object>
            {
                ["rows"] = checks.Select(c => new Dictionary<string, object>
                {
                    ["row"] = c.Row,
                    ["masterText"] = c.MasterText,
                    ["slaveText"] = c.SlaveText,
                    ["masterId"] = c.Master == Guid.Empty ? null : c.Master.ToString(),
                    ["slaveId"] = c.Slave == Guid.Empty ? null : c.Slave.ToString(),
                    ["masterName"] = c.MasterName,
                    ["slaveName"] = c.SlaveName,
                    ["status"] = c.Errors.Any() ? "error" : c.Warnings.Any() ? "warning" : "ready",
                    ["messages"] = c.Errors.Concat(c.Warnings).ToList()
                }).ToList(),
                ["ready"] = checks.Count(c => !c.Errors.Any() && !c.Warnings.Any()),
                ["warnings"] = checks.Count(c => !c.Errors.Any() && c.Warnings.Any()),
                ["errors"] = checks.Count(c => c.Errors.Any())
            };
        }

        private Guid ParseId(string text, EntityMetadataProxy entity, string column, List<string> errors)
        {
            if (string.IsNullOrWhiteSpace(text))
            {
                errors.Add($"{column} is empty.");
                return Guid.Empty;
            }
            if (Guid.TryParse(text.Trim('{', '}'), out var id))
            {
                return id;
            }
            var (urlEntity, urlId) = ParseRecordUrl(text);
            if (urlId != Guid.Empty)
            {
                if (urlEntity != null && urlEntity.Metadata.LogicalName != entity.Metadata.LogicalName)
                {
                    errors.Add($"{column} is a link to a {urlEntity} record, not a {entity}.");
                    return Guid.Empty;
                }
                return urlId;
            }
            errors.Add($"{column} \"{(text.Length > 40 ? text.Substring(0, 40) + "…" : text)}\" is not a GUID or record link.");
            return Guid.Empty;
        }

        #endregion Validate

        #region Run

        /// <summary>Merges every slave into its master. Pairs are processed in file order; every change is logged.</summary>
        public Dictionary<string, object> BulkMerge(string table, IEnumerable pairs, bool deactivate, bool manyToMany, TransferSettings settings)
        {
            RequireConnection();
            cancelRequested = false;
            var entity = Table(table);
            var list = pairs.Cast<Dictionary<string, object>>().Select(p => new
            {
                Row = Convert.ToInt32(p["row"]),
                Master = Guid.Parse(p["masterId"].ToString()),
                Slave = Guid.Parse(p["slaveId"].ToString()),
                MasterName = p.TryGetValue("masterName", out var mn) ? mn?.ToString() : null,
                SlaveName = p.TryGetValue("slaveName", out var sn) ? sn?.ToString() : null
            }).ToList();
            if (!list.Any())
            {
                throw new Exception("There are no valid rows to merge.");
            }
            var title = $"Bulk merge of {list.Count} {entity} pairs";
            // Account, contact, lead and case: Dynamics' own merge moves everything (also activity parties) in one request
            var native = settings.UseNativeMerge && TransferEngine.SupportsNativeMerge(entity.Metadata.LogicalName);
            var candidates = native ? new List<TransferCandidate>() : GetBulkCandidates(entity, manyToMany, title).Where(c => c.Supported).ToList();

            Directory.CreateDirectory(TransferEngine.LogFolder);
            var logPath = Path.Combine(TransferEngine.LogFolder, $"BulkMerge_{entity.Metadata.LogicalName}_{DateTime.Now:yyyyMMdd_HHmmss}.csv");
            var results = new List<Dictionary<string, object>>();
            int moved = 0, failed = 0, deactivated = 0, pairsDone = 0, pairsWithProblems = 0;
            using (var log = new StreamWriter(logPath, false, System.Text.Encoding.UTF8))
            {
                log.WriteLine("# Molyom Merge - bulk merge log");
                log.WriteLine($"# Environment;{connection?.WebApplicationUrl ?? connection?.ConnectionName}");
                log.WriteLine($"# Table;{entity.Metadata.LogicalName};Pairs;{list.Count};Deactivate slaves;{deactivate}");
                log.WriteLine("Timestamp;Row;Slave;Master;Relationship;Table;RecordId;Status;Message");
                for (var p = 0; p < list.Count; p++)
                {
                    if (cancelRequested)
                    {
                        break;
                    }
                    var pair = list[p];
                    var slaveRef = new EntityReference(entity.Metadata.LogicalName, pair.Slave);
                    var label = $"{pair.SlaveName ?? pair.Slave.ToString()} → {pair.MasterName ?? pair.Master.ToString()}";
                    int pairMoved = 0, pairFailed = 0, pairSkipped = 0;
                    var messages = new List<string>();
                    var status = "done";
                    var wasDeactivated = false;
                    try
                    {
                        if (native)
                        {
                            Progress("bulk", title, $"Pair {p + 1} of {list.Count} (row {pair.Row})  ·  {label}  ·  Dynamics is merging all relationships…",
                                p * 100 / list.Count,
                                Counter("Pairs done", pairsDone, "brand"),
                                Counter("Failed", failed, "danger"),
                                Counter("Slaves merged & deactivated", deactivated, "informative"));
                            var filled = TransferEngine.NativeMerge(service, entity.Metadata.LogicalName, pair.Slave, pair.Master, settings.FillEmptyFields, messages);
                            wasDeactivated = true;
                            messages.Add("Merged with the Dynamics merge (all relationships, activities and e-mail recipients); the slave is marked as merged and deactivated.");
                            if (filled.Any())
                            {
                                messages.Add($"{filled.Count} empty field{(filled.Count == 1 ? "" : "s")} of the master filled: {string.Join(", ", filled.Take(8))}{(filled.Count > 8 ? "…" : "")}");
                            }
                            log.WriteLine($"{DateTime.Now:s};{pair.Row};{pair.Slave};{pair.Master};MergeRequest;{entity.Metadata.LogicalName};{pair.Slave};Merged;Merged by Dynamics{(filled.Any() ? "; filled " + Csv(string.Join(", ", filled)) : "")}");
                        }
                        for (var c = 0; c < candidates.Count; c++)
                        {
                            if (cancelRequested)
                            {
                                break;
                            }
                            var candidate = candidates[c];
                            var relname = candidate.Child.Relationship.SchemaName;
                            var relLabel = SafeCollectionName(candidate.Child);
                            var ci = c;
                            var pi = p;
                            var movedBefore = moved + pairMoved;
                            var failedBefore = failed + pairFailed;
                            var result = TransferEngine.Execute(service, candidate, slaveRef, pair.Master, () => cancelRequested,
                                (tbl, id, st, msg) => log.WriteLine($"{DateTime.Now:s};{pair.Row};{pair.Slave};{pair.Master};{relname};{tbl};{id};{st};{Csv(msg)}"),
                                (partial, done, total) =>
                                {
                                    if (total == 0)
                                    {
                                        return;
                                    }
                                    Progress("bulk", title,
                                        $"Pair {pi + 1} of {list.Count} (row {pair.Row})  ·  {label}  ·  {relLabel}: {done:N0} of {total:N0} records",
                                        (int)((pi + (ci + done / (double)Math.Max(1, total)) / Math.Max(1, candidates.Count)) * 100 / list.Count),
                                        Counter("Pairs done", pairsDone, "brand"),
                                        Counter("Records moved", movedBefore + partial.Succeeded, "success"),
                                        Counter("Failed", failedBefore + partial.Failed, "danger"),
                                        Counter("Slaves deactivated", deactivated, "informative"));
                                }, settings);
                            pairMoved += result.Succeeded;
                            pairFailed += result.Failed;
                            pairSkipped += result.Skipped;
                            messages.AddRange(result.Errors.Take(2).Select(e => $"{relLabel}: {e}"));
                            messages.AddRange(result.Notes.Select(n => $"{relLabel}: {n}"));
                            if (c % 5 == 0)
                            {
                                Progress("bulk", title, $"Pair {pi + 1} of {list.Count} (row {pair.Row})  ·  {label}  ·  checking {relLabel}",
                                    (int)((pi + ci / (double)Math.Max(1, candidates.Count)) * 100 / list.Count),
                                    Counter("Pairs done", pairsDone, "brand"),
                                    Counter("Records moved", moved + pairMoved, "success"),
                                    Counter("Failed", failed + pairFailed, "danger"),
                                    Counter("Slaves deactivated", deactivated, "informative"));
                            }
                        }
                        if (cancelRequested)
                        {
                            status = "stopped";
                        }
                        else if (pairFailed > 0)
                        {
                            status = "partly";
                            messages.Insert(0, "Some records could not be moved - the slave was not deactivated.");
                        }
                        if (!native && !cancelRequested && settings.FillEmptyFields)
                        {
                            var filled = TransferEngine.FillEmptyFields(service, entity.Metadata.LogicalName, pair.Slave, pair.Master, messages);
                            if (filled.Any())
                            {
                                messages.Add($"{filled.Count} empty field{(filled.Count == 1 ? "" : "s")} of the master filled: {string.Join(", ", filled.Take(8))}{(filled.Count > 8 ? "…" : "")}");
                                log.WriteLine($"{DateTime.Now:s};{pair.Row};{pair.Slave};{pair.Master};-;{entity.Metadata.LogicalName};{pair.Master};Filled;{Csv(string.Join(", ", filled))}");
                            }
                        }
                        if (native || status != "done")
                        {
                            // Dynamics already deactivated the slave, or the pair had problems
                        }
                        else if (deactivate)
                        {
                            var info = TransferEngine.GetDeactivationInfo(service, slaveRef);
                            if (info.Item1)
                            {
                                TransferEngine.Deactivate(service, slaveRef);
                                wasDeactivated = true;
                                log.WriteLine($"{DateTime.Now:s};{pair.Row};{pair.Slave};{pair.Master};-;{entity.Metadata.LogicalName};{pair.Slave};Deactivated;Slave set to inactive");
                            }
                            else if (info.Item2 != null)
                            {
                                messages.Add(info.Item2);
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        status = "error";
                        messages.Insert(0, ex.Message);
                        log.WriteLine($"{DateTime.Now:s};{pair.Row};{pair.Slave};{pair.Master};-;-;-;Error;{Csv(ex.Message)}");
                    }
                    log.Flush();
                    moved += pairMoved;
                    failed += pairFailed;
                    if (wasDeactivated)
                    {
                        deactivated++;
                    }
                    if (status != "done")
                    {
                        pairsWithProblems++;
                    }
                    if (status != "stopped")
                    {
                        pairsDone++;
                    }
                    results.Add(new Dictionary<string, object>
                    {
                        ["row"] = pair.Row,
                        ["masterId"] = pair.Master.ToString(),
                        ["slaveId"] = pair.Slave.ToString(),
                        ["masterName"] = pair.MasterName,
                        ["slaveName"] = pair.SlaveName,
                        ["status"] = status,
                        ["moved"] = pairMoved,
                        ["failed"] = pairFailed,
                        ["skipped"] = pairSkipped,
                        ["deactivated"] = wasDeactivated,
                        ["messages"] = messages
                    });
                    // Live result row for the UI
                    Notify("bulkRow", results[results.Count - 1]);
                }
            }
            EndProgress("bulk");
            return new Dictionary<string, object>
            {
                ["pairs"] = list.Count,
                ["pairsDone"] = pairsDone,
                ["pairsWithProblems"] = pairsWithProblems,
                ["moved"] = moved,
                ["failed"] = failed,
                ["deactivated"] = deactivated,
                ["cancelled"] = cancelRequested,
                ["relationships"] = candidates.Count,
                ["logPath"] = logPath,
                ["results"] = results
            };
        }

        /// <summary>Every relationship of the table that a merge should move, evaluated once and cached.</summary>
        private List<TransferCandidate> GetBulkCandidates(EntityMetadataProxy entity, bool manyToMany, string title)
        {
            var ao = CopyOptions(entity);
            ao.Hidden = true;      // a merge moves everything, also relationships hidden on the form
            ao.M2M = manyToMany;
            var key = string.Join("|", entity.Metadata.LogicalName, ao.IsActivity, ao.IsBPF, ao.IsPrivate, ao.IsNotValid4AF, ao.Regarding, ao.M2M);
            if (bulkCandidates.TryGetValue(key, out var cached))
            {
                return cached;
            }
            var relations = new List<QueryInfo>();
            foreach (var rel in entity.Metadata.OneToManyRelationships.Where(r => CheckRelationshipType(r, ao)))
            {
                var child = Related(rel.ReferencingEntity, ao);
                if (child != null)
                {
                    relations.Add(new QueryInfo { EntityInfo = child, Relationship = rel, Results = new EntityCollection() });
                }
            }
            if (ao.M2M)
            {
                foreach (var rel in entity.Metadata.ManyToManyRelationships)
                {
                    var other = Related(OtherSide(entity, rel), ao);
                    if (other != null)
                    {
                        relations.Add(new QueryInfo { EntityInfo = other, Relationship = rel, Results = new EntityCollection() });
                    }
                }
            }
            var list = new List<TransferCandidate>();
            for (var i = 0; i < relations.Count; i++)
            {
                if (cancelRequested)
                {
                    break;
                }
                Progress("bulk", title, $"Preparing: checking relationship {i + 1} of {relations.Count}  ·  {SafeCollectionName(relations[i])}",
                    -1, Counter("Relationships checked", i + 1, "informative"), Counter("Can be merged", list.Count(c => c.Supported), "success"));
                list.Add(TransferEngine.Evaluate(service, relations[i]));
            }
            if (!cancelRequested)
            {
                bulkCandidates[key] = list;
            }
            return list;
        }

        #endregion Run

        #region History and files

        public List<Dictionary<string, object>> History()
        {
            var folder = TransferEngine.LogFolder;
            if (!Directory.Exists(folder))
            {
                return new List<Dictionary<string, object>>();
            }
            return new DirectoryInfo(folder).GetFiles("*.csv")
                .OrderByDescending(f => f.LastWriteTime)
                .Take(200)
                .Select(f =>
                {
                    var bulk = f.Name.StartsWith("BulkMerge_", StringComparison.OrdinalIgnoreCase);
                    var parts = Path.GetFileNameWithoutExtension(f.Name).Split('_');
                    var lines = SafeReadHead(f.FullName, 400);
                    var rows = Math.Max(0, lines.Count(l => !l.StartsWith("#")) - 1);
                    string Meta(string key) => lines.FirstOrDefault(l => l.StartsWith("# " + key + ";"))?.Split(';').Skip(1).FirstOrDefault();
                    return new Dictionary<string, object>
                    {
                        ["name"] = f.Name,
                        ["path"] = f.FullName,
                        ["date"] = f.LastWriteTime.ToString("yyyy-MM-dd HH:mm"),
                        ["kind"] = bulk ? "bulk" : "single",
                        ["table"] = parts.Length > 1 ? parts[1] : "",
                        ["environment"] = Meta("Environment"),
                        ["changes"] = rows,
                        ["sizeKb"] = (int)Math.Ceiling(f.Length / 1024.0)
                    };
                }).ToList();
        }

        /// <summary>
        /// Deletes merge logs chosen in the History page. Only .csv files directly inside the Molyom Merge log folder
        /// can be deleted - any other path is refused. Returns how many files were deleted and which could not be.
        /// </summary>
        public static Dictionary<string, object> DeleteHistory(IEnumerable<string> paths)
        {
            var folder = Path.GetFullPath(TransferEngine.LogFolder).TrimEnd('\\') + "\\";
            var deleted = 0;
            var failed = new List<string>();
            foreach (var path in paths.Where(p => !string.IsNullOrWhiteSpace(p)).Distinct())
            {
                string full;
                try
                {
                    full = Path.GetFullPath(path);
                }
                catch
                {
                    failed.Add(path);
                    continue;
                }
                var inLogFolder = string.Equals(Path.GetDirectoryName(full) + "\\", folder, StringComparison.OrdinalIgnoreCase);
                if (!inLogFolder || !string.Equals(Path.GetExtension(full), ".csv", StringComparison.OrdinalIgnoreCase))
                {
                    failed.Add($"{Path.GetFileName(full)} (not a Molyom Merge log)");
                    continue;
                }
                try
                {
                    if (File.Exists(full))
                    {
                        File.Delete(full);
                    }
                    deleted++;
                }
                catch (Exception ex)
                {
                    failed.Add($"{Path.GetFileName(full)} ({ex.Message})");
                }
            }
            return new Dictionary<string, object> { ["deleted"] = deleted, ["failed"] = failed };
        }

        private static List<string> SafeReadHead(string path, int maxLines)
        {
            try
            {
                return File.ReadLines(path).Take(maxLines).ToList();
            }
            catch
            {
                return new List<string>();
            }
        }

        public static void WriteTemplate(string path, string tableLabel)
        {
            ExcelFile.Write(path, new[]
            {
                new Sheet { Name = "Merge", Rows = { new List<string> { "Master", "Slave" } } },
                new Sheet
                {
                    Name = "How to",
                    Rows =
                    {
                        new List<string> { "Molyom Merge - bulk merge template" },
                        new List<string> { "" },
                        new List<string> { $"1. Fill the sheet 'Merge': one row per merge, for {tableLabel ?? "the table you choose in Molyom Merge"} records." },
                        new List<string> { "2. Master = the record to KEEP. Slave = the duplicate that is merged into the master." },
                        new List<string> { "3. Use the record GUID (e.g. 8f2c1a7e-1b2c-4d5e-8f90-1a2b3c4d5e6f) or the record link copied from Dynamics." },
                        new List<string> { "4. A slave can appear only once. A master can have many slaves." },
                        new List<string> { "5. Everything linked to each slave is moved to its master; optionally the slave is deactivated." },
                        new List<string> { "" },
                        new List<string> { $"Support: send a message to {Author.Name} on LinkedIn - {Author.LinkedIn}" }
                    }
                }
            });
        }

        public static void WriteResults(string path, IEnumerable rows)
        {
            var sheet = new Sheet { Name = "Results" };
            sheet.Rows.Add(new List<string> { "Row", "Status", "Master", "Master name", "Slave", "Slave name", "Moved", "Failed", "Skipped", "Slave deactivated", "Messages" });
            foreach (var r in rows.Cast<Dictionary<string, object>>())
            {
                string S(string k) => r.TryGetValue(k, out var v) ? v?.ToString() ?? "" : "";
                var messages = r.TryGetValue("messages", out var m) && m is IEnumerable list && !(m is string)
                    ? string.Join(" | ", list.Cast<object>())
                    : "";
                sheet.Rows.Add(new List<string> { S("row"), S("status"), S("masterId"), S("masterName"), S("slaveId"), S("slaveName"), S("moved"), S("failed"), S("skipped"), S("deactivated"), messages });
            }
            ExcelFile.Write(path, new[] { sheet });
        }

        #endregion History and files
    }
}
