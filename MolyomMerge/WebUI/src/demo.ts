// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// Demo host: used only when the UI runs in a normal browser (design preview). Never used inside XrmToolBox.

import { emit } from "./bridge";
import type { Analysis, Candidate, Options, Outcome, Relationship, SearchResult, TableInfo, Row } from "./types";

// Design preview: add "slow" to the address (index.html#record-slow) to see operations in progress
const slow = typeof location !== "undefined" && location.hash.includes("slow") ? 8 : 1;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms * slow));
const guid = () => "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => ((Math.random() * 16) | 0).toString(16));

const tables: TableInfo[] = [
  { logicalName: "account", displayName: "Account", isCustom: false, isActivity: false, nativeMerge: true },
  { logicalName: "contact", displayName: "Contact", isCustom: false, isActivity: false, nativeMerge: true },
  { logicalName: "opportunity", displayName: "Opportunity", isCustom: false, isActivity: false, nativeMerge: false },
  { logicalName: "new_sector", displayName: "Sector", isCustom: true, isActivity: false, nativeMerge: false },
  { logicalName: "new_deal", displayName: "Deal", isCustom: true, isActivity: false, nativeMerge: false },
  { logicalName: "new_relatedwith", displayName: "Account Activity", isCustom: true, isActivity: false, nativeMerge: false },
  { logicalName: "msdynmkt_compliancesettings", displayName: "(Deprecated) Compliance", isCustom: true, isActivity: false, nativeMerge: false },
  { logicalName: "msdynmkt_contactpointconsent4", displayName: "(Deprecated) Contact Point Consent", isCustom: true, isActivity: false, nativeMerge: false },
  { logicalName: "msdynmkt_byoacschannelinstanceaccount", displayName: "ACS channel instance account", isCustom: true, isActivity: false, nativeMerge: false },
  { logicalName: "actioncard", displayName: "Action Card", isCustom: false, isActivity: false, nativeMerge: false },
  { logicalName: "activitypointer", displayName: "Activity", isCustom: false, isActivity: true, nativeMerge: false },
  { logicalName: "lead", displayName: "Lead", isCustom: false, isActivity: false, nativeMerge: true },
];

const rows = (prefix: string, n: number, cols: string[]): Row[] =>
  Array.from({ length: n }, (_, i) => ({
    id: guid(),
    name: `${prefix} ${i + 1}`,
    values: Object.fromEntries(cols.map((c, j) => [c, j === 0 ? `${prefix.toLowerCase().replace(/\s/g, "")}${i + 1}@example.com` : `Value ${i + 1}`])),
  }));

const rel = (label: string, table: string, tableLabel: string, via: string, count: number, del: string, kind: "1N" | "NN" = "1N"): Relationship => ({
  key: `${table}_${via}`,
  schemaName: `new_sector_${table}_${via}`,
  kind,
  table,
  tableLabel,
  label,
  via,
  cascade: kind === "1N" ? { assign: "Cascade", share: "Cascade", unshare: "Cascade", reparent: "Cascade", delete: del } : undefined,
  count,
  more: false,
  columns: [
    { name: "email", label: "Email" },
    { name: "status", label: "Status" },
  ],
  records: rows(tableLabel, Math.min(count, 25), ["email", "status"]),
});

const analysis: Analysis = {
  record: { id: "6f1c2a3e-1b2c-4d5e-8f90-1a2b3c4d5e6f", name: "Financial Services", table: "new_sector", tableLabel: "Sector", active: true },
  checked: 38,
  relationships: [
    rel("Companies", "account", "Account", "new_sectorid", 18, "RemoveLink"),
    rel("Contacts", "contact", "Contact", "new_sectorid", 42, "RemoveLink"),
    rel("Deals", "new_deal", "Deal", "new_primarysectorid", 9, "Restrict"),
    rel("Opportunities", "opportunity", "Opportunity", "new_sectorid", 6, "Cascade"),
    rel("Tasks", "task", "Task", "regardingobjectid", 12, "Cascade"),
    rel("Coverage team", "systemuser", "User", "new_sector_systemuser", 4, "", "NN"),
  ],
};

let options: Options = {
  activities: true, bpf: false, privateTables: false, notAdvancedFind: false,
  hidden: true, onlyData: true, regarding: true, manyToMany: true,
  userOwned: true, userCreated: true, userModified: true, userOnBehalf: false,
  assign: ["Cascade", "Active", "UserOwned", "NoCascade"],
  share: ["Cascade", "Active", "UserOwned", "NoCascade"],
  delete: ["Cascade", "RemoveLink", "Restrict", "NoCascade"],
};

let cancelled = false;

async function progress(op: string, title: string, steps: number, detail: (i: number) => string, counters: (i: number) => any[], delay = 60) {
  for (let i = 0; i <= steps; i++) {
    if (cancelled) break;
    emit("progress", { op, title, detail: detail(i), percent: Math.round((i * 100) / steps), counters: counters(i) });
    await wait(delay);
  }
  emit("progressEnd", { op });
}

export async function demoCall(method: string, args: any): Promise<any> {
  switch (method) {
    case "getContext":
      return { connected: true, environment: "Contoso DEV", url: "https://contoso-dev.crm4.dynamics.com", version: "3.2026.11.13 (demo)", author: { name: "Moly Omidvar", linkedin: "https://www.linkedin.com/in/moly-omidvar/" } };
    case "listTables":
      return tables;
    case "getOptions":
      return options;
    case "saveOptions":
      options = args.options;
      return true;
    case "search": {
      await wait(200);
      const t = tables.find((x) => x.logicalName === args.table)!;
      const result: SearchResult = {
        table: args.table,
        columns: [
          { name: "new_code", label: "Code" },
          { name: "modifiedon", label: "Modified on" },
        ],
        rows: ["Financial Services", "Financial services (old)", "Finance & Insurance", "Fintech"].filter((n) => !args.text || n.toLowerCase().includes(String(args.text).toLowerCase().replace("*", ""))).map((n, i) => ({
          id: i === 0 ? analysis.record.id : guid(),
          name: n,
          values: { new_code: `FS-${100 + i}`, modifiedon: `0${i + 1}/11/2026` },
        })),
      };
      if (t) result.info = `${result.rows.length} ${t.displayName} records found`;
      return result;
    }
    case "analyze": {
      cancelled = false;
      const rels = analysis.relationships;
      let found = 0;
      await progress("analyze", `Finding everything linked to ${analysis.record.name}`, analysis.checked,
        (i) => `Checking relationship ${i} of ${analysis.checked}  ·  ${rels[i % rels.length].tableLabel} via "${rels[i % rels.length].via}"`,
        (i) => { found = Math.round((i / analysis.checked) * 91); return [
          { label: "Relationships checked", value: i, tone: "informative" },
          { label: "Records found", value: found, tone: "brand" },
          { label: "With records", value: Math.round((i / analysis.checked) * 6), tone: "success" },
        ]; }, 35);
      return analysis;
    }
    case "schema":
      await wait(150);
      return analysis.relationships.map((r) => ({ schemaName: r.schemaName, kind: r.kind, table: r.table, tableLabel: r.tableLabel, label: r.label, via: r.via, cascade: r.cascade, hidden: false }))
        .concat([{ schemaName: "new_sector_annotations", kind: "1N", table: "annotation", tableLabel: "Note", label: "Notes", via: "objectid", cascade: { assign: "Cascade", share: "Cascade", unshare: "Cascade", reparent: "Cascade", delete: "Cascade" }, hidden: false }]);
    case "prepareMerge": {
      await progress("prepare", "Preparing the merge", 6, (i) => `Checking if ${analysis.relationships[Math.min(i, 5)].label} can be moved  ·  ${i} of 6`, () => [], 40);
      const c: Candidate[] = analysis.relationships.map((r) => ({ key: r.key, label: r.label, table: r.table, via: r.via, count: r.count, more: r.more, supported: true }));
      c.push({ key: "activitypointer", label: "Activities", table: "activitypointer", via: "regardingobjectid", count: 12, more: false, supported: false, reason: "The generic activity table can't be updated - the specific activity types (task, e-mail…) are merged instead" });
      return c;
    }
    case "searchMaster":
      await wait(150);
      return [{ id: guid(), name: "Financial Services & Insurance" }, { id: guid(), name: "Financial services (old)" }].filter((m) => !args.text || m.name.toLowerCase().includes(String(args.text).toLowerCase()));
    case "verifyMaster":
      await wait(150);
      return { id: args.text?.length > 30 ? args.text : guid(), name: "Financial Services & Insurance" };
    case "merge": {
      cancelled = false;
      const keys: string[] = args.keys;
      const sel = analysis.relationships.filter((r) => keys.includes(r.key));
      const planned = sel.reduce((s, r) => s + r.count, 0);
      let moved = 0;
      for (let k = 0; k < sel.length && !cancelled; k++) {
        const r = sel[k];
        for (let d = 0; d <= r.count && !cancelled; d += Math.max(1, Math.ceil(r.count / 6))) {
          emit("progress", { op: "merge", title: `Merging ${analysis.record.name} into ${args.masterName}`,
            detail: `Relationship ${k + 1} of ${sel.length}  ·  ${r.label}: ${d} of ${r.count} records moved to the master`,
            percent: Math.round(((k + d / r.count) * 100) / sel.length),
            counters: [
              { label: "Moved", value: moved + d, tone: "success" },
              { label: "Failed", value: r.table === "new_deal" ? 1 : 0, tone: "danger" },
              { label: "Planned", value: planned, tone: "informative" },
            ] });
          await wait(70);
        }
        moved += r.count;
      }
      emit("progressEnd", { op: "merge" });
      const outcome: Outcome = {
        moved: planned - 1, failed: 1, skipped: 0, cancelled,
        logPath: "C:\\Users\\you\\Documents\\Molyom Merge Logs\\Merge_new_sector_20261113_101500.csv",
        canDeactivate: true,
        results: sel.map((r) => ({ key: r.key, label: r.label, moved: r.table === "new_deal" ? r.count - 1 : r.count, failed: r.table === "new_deal" ? 1 : 0, skipped: 0,
          errors: r.table === "new_deal" ? ["3f2a…: The record is closed and can't be updated"] : [] })),
      };
      return outcome;
    }
    case "deactivate":
      await progress("deactivate", "Deactivating the duplicate", 3, () => `Setting ${analysis.record.name} to inactive…`, () => [], 120);
      return true;
    case "cancel":
      cancelled = true;
      return true;
    case "parseSheet": {
      await wait(300);
      const names = ["Financial services (old)", "Fin. Services", "Banking", "Insurance (dup)", "Fintech 2", "Wealth mgmt", "Asset Management", "Private Equity old"];
      return {
        fileName: args.fileName || "Sector duplicates.xlsx",
        sheets: ["Merge", "How to"],
        sheet: "Merge",
        hasHeader: true,
        headers: ["Master", "Slave", "Comment"],
        masterColumn: 0,
        slaveColumn: 1,
        rows: names.map((n, i) => ({ row: i + 2, cells: [guid(), i === 5 ? "not-a-guid" : guid(), n] })),
      };
    }
    case "bulkValidate": {
      await progress("validate", "Checking 8 rows", 4, (i) => `Looking up records ${i * 4 + 1}-${i * 4 + 4} of 16 in Sector`, () => [], 80);
      const masters = ["Financial Services", "Financial Services", "Banking & Finance", "Insurance", "Fintech", "Wealth Management", "Asset Management", "Private Equity"];
      const slaves = ["Financial services (old)", "Fin. Services", "Banking", "Insurance (dup)", "Fintech 2", "", "Asset Mgmt", "Private Equity old"];
      const rows = masters.map((m, i) => {
        const status = i === 5 ? "error" : i === 3 ? "warning" : "ready";
        return {
          row: i + 2, masterText: guid(), slaveText: i === 5 ? "not-a-guid" : guid(),
          masterId: guid(), slaveId: i === 5 ? undefined : guid(),
          masterName: m, slaveName: i === 5 ? undefined : slaves[i],
          status,
          messages: status === "error" ? ['Slave "not-a-guid" is not a GUID or record link.'] : status === "warning" ? ["The master is inactive."] : [],
        };
      });
      return { rows, ready: 6, warnings: 1, errors: 1 };
    }
    case "bulkMerge": {
      cancelled = false;
      const pairs = args.pairs as any[];
      let moved = 0;
      let deactivated = 0;
      const results: any[] = [];
      for (let p = 0; p < pairs.length && !cancelled; p++) {
        const pair = pairs[p];
        const n = 4 + ((p * 7) % 19);
        for (let d = 0; d <= n && !cancelled; d += 3) {
          emit("progress", {
            op: "bulk", title: `Bulk merge of ${pairs.length} Sector pairs`,
            detail: `Pair ${p + 1} of ${pairs.length} (row ${pair.row})  ·  ${pair.slaveName} → ${pair.masterName}  ·  Contacts: ${d} of ${n} records`,
            percent: Math.round(((p + d / n) * 100) / pairs.length),
            counters: [
              { label: "Pairs done", value: p, tone: "brand" },
              { label: "Records moved", value: moved + d, tone: "success" },
              { label: "Failed", value: p > 2 ? 1 : 0, tone: "danger" },
              { label: "Slaves deactivated", value: deactivated, tone: "informative" },
            ],
          });
          await wait(90);
        }
        moved += n;
        const failed = p === 3 ? 1 : 0;
        if (!failed) deactivated++;
        const r = { row: pair.row, masterId: pair.masterId, slaveId: pair.slaveId, masterName: pair.masterName, slaveName: pair.slaveName,
          status: failed ? "partly" : "done", moved: n - failed, failed, skipped: 0, deactivated: !failed,
          messages: failed ? ["Some records could not be moved - the slave was not deactivated.", "Deals: 3f2a…: The record is closed and can't be updated"] : [] };
        results.push(r);
        emit("bulkRow", r);
      }
      emit("progressEnd", { op: "bulk" });
      return { pairs: pairs.length, pairsDone: results.length, pairsWithProblems: results.filter((r) => r.status !== "done").length, moved: moved - 1, failed: 1, deactivated,
        cancelled, relationships: 37, logPath: "C:\\Users\\you\\Documents\\Molyom Merge Logs\\BulkMerge_new_sector_20261127_101500.csv", results };
    }
    case "history":
      await wait(150);
      return [
        { name: "BulkMerge_new_sector_20261127_101500.csv", path: "C:\\logs\\a.csv", date: "2026-11-27 10:15", kind: "bulk", table: "new_sector", environment: "https://contoso-dev.crm4.dynamics.com", changes: 132, sizeKb: 14 },
        { name: "Merge_new_sector_x_20261126_160200.csv", path: "C:\\logs\\b.csv", date: "2026-11-26 16:02", kind: "single", table: "new_sector", environment: "https://contoso-dev.crm4.dynamics.com", changes: 91, sizeKb: 9 },
        { name: "Merge_account_y_20261113_104722.csv", path: "C:\\logs\\c.csv", date: "2026-11-13 10:47", kind: "single", table: "account", environment: "https://contoso-dev.crm4.dynamics.com", changes: 2, sizeKb: 1 },
      ];
    case "deleteHistory":
      return { deleted: (args.paths || []).length, failed: [] };
    case "saveTemplate":
    case "exportResults":
      return "C:\\Users\\you\\Documents\\Molyom Merge - bulk template.xlsx";
    default:
      return true;
  }
}
