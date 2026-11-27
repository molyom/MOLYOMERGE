// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// Data contract between the Fluent UI front end and the C# host (MergeService.cs).

export interface Author {
  name: string;
  linkedin: string;
}

export interface AppContext {
  connected: boolean;
  environment?: string;
  url?: string;
  version: string;
  author: Author;
}

export interface TableInfo {
  logicalName: string;
  displayName: string;
  isCustom: boolean;
  isActivity: boolean;
  /** Dynamics has its own merge for this table (account, contact, lead, incident). */
  nativeMerge: boolean;
}

export interface Column {
  name: string;
  label: string;
}

export interface Row {
  id: string;
  name: string;
  values: Record<string, string>;
}

export interface SearchResult {
  table: string;
  columns: Column[];
  rows: Row[];
  info?: string;
}

/** Cascade behaviour names as Dataverse uses them: Cascade, Active, UserOwned, NoCascade, RemoveLink, Restrict. */
export interface CascadeConfig {
  assign: string;
  share: string;
  unshare: string;
  reparent: string;
  delete: string;
}

export interface Relationship {
  key: string;
  schemaName: string;
  kind: "1N" | "NN";
  table: string;
  tableLabel: string;
  label: string;
  via: string;
  cascade?: CascadeConfig;
  count: number;
  more: boolean;
  columns: Column[];
  records: Row[];
}

export interface RecordInfo {
  id: string;
  name: string;
  table: string;
  tableLabel: string;
  active?: boolean;
}

export interface Analysis {
  record: RecordInfo;
  relationships: Relationship[];
  checked: number;
}

export interface SchemaRelationship {
  schemaName: string;
  kind: "1N" | "NN";
  table: string;
  tableLabel: string;
  label: string;
  via: string;
  cascade?: CascadeConfig;
  hidden: boolean;
}

export interface Candidate {
  key: string;
  label: string;
  table: string;
  via: string;
  count: number;
  more: boolean;
  supported: boolean;
  reason?: string;
}

export interface Master {
  id: string;
  name: string;
  warning?: string;
}

export interface MergeResult {
  key: string;
  label: string;
  moved: number;
  failed: number;
  skipped: number;
  errors: string[];
  notes?: string[];
}

export interface Outcome {
  moved: number;
  failed: number;
  skipped: number;
  cancelled: boolean;
  logPath: string;
  canDeactivate: boolean;
  deactivateNote?: string;
  native?: boolean;
  notes?: string[];
  results: MergeResult[];
}

export interface Options {
  activities: boolean;
  bpf: boolean;
  privateTables: boolean;
  notAdvancedFind: boolean;
  hidden: boolean;
  onlyData: boolean;
  regarding: boolean;
  manyToMany: boolean;
  userOwned: boolean;
  userCreated: boolean;
  userModified: boolean;
  userOnBehalf: boolean;
  assign: string[];
  share: string[];
  delete: string[];
}

// ---------- Bulk merge ----------

export interface ParsedSheet {
  fileName: string;
  sheets: string[];
  sheet: string;
  hasHeader: boolean;
  headers: string[];
  masterColumn: number;
  slaveColumn: number;
  rows: { row: number; cells: string[] }[];
}

export type PairStatus = "ready" | "warning" | "error";

export interface CheckedPair {
  row: number;
  masterText: string;
  slaveText: string;
  masterId?: string;
  slaveId?: string;
  masterName?: string;
  slaveName?: string;
  status: PairStatus;
  messages: string[];
}

export interface Validation {
  rows: CheckedPair[];
  ready: number;
  warnings: number;
  errors: number;
}

export type RunStatus = "done" | "partly" | "error" | "stopped";

export interface PairResult {
  row: number;
  masterId: string;
  slaveId: string;
  masterName?: string;
  slaveName?: string;
  status: RunStatus;
  moved: number;
  failed: number;
  skipped: number;
  deactivated: boolean;
  messages: string[];
}

export interface BulkOutcome {
  pairs: number;
  pairsDone: number;
  pairsWithProblems: number;
  moved: number;
  failed: number;
  deactivated: number;
  cancelled: boolean;
  relationships: number;
  logPath: string;
  results: PairResult[];
}

export interface HistoryEntry {
  name: string;
  path: string;
  date: string;
  kind: "single" | "bulk";
  table: string;
  environment?: string;
  changes: number;
  sizeKb: number;
}

export type Tone ="brand" | "success" | "danger" | "warning" | "informative";

export interface Counter {
  label: string;
  value: number;
  tone: Tone;
}

export interface Progress {
  op: "analyze" | "prepare" | "merge" | "deactivate" | "search" | "validate" | "bulk";
  title: string;
  detail: string;
  /** 0-100, or -1 when unknown */
  percent: number;
  counters: Counter[];
}
