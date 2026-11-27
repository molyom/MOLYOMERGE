// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// Bulk merge from Excel: upload a sheet with Master / Slave columns, check it, then merge every slave into its master.

import * as React from "react";
import {
  Badge,
  Body1,
  Button,
  Caption1,
  Card,
  Checkbox,
  Dropdown,
  Field,
  InfoLabel,
  Link,
  makeStyles,
  mergeClasses,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
  Option,
  ProgressBar,
  shorthands,
  Spinner,
  Subtitle1,
  Subtitle2,
  Switch,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableCellLayout,
  TableHeader,
  TableHeaderCell,
  TableRow,
  TabList,
  Text,
  Title3,
  tokens,
  Tooltip,
} from "@fluentui/react-components";
import {
  ArrowDownloadRegular,
  ArrowRepeatAllRegular,
  ArrowUploadRegular,
  CheckmarkCircleRegular,
  DismissRegular,
  DocumentRegular,
  DocumentTableRegular,
  ErrorCircleRegular,
  FolderOpenRegular,
  MergeRegular,
  WarningRegular,
} from "@fluentui/react-icons";
import { call, isDemo, on } from "./bridge";
import type { BulkOutcome, CheckedPair, PairResult, ParsedSheet, Progress, TableInfo, Validation } from "./types";
import { DuplicateOptions, HowItWorks, KpiCard, KpiRow, MergeMethodOptions, ProgressCard, Stepper } from "./parts";

const useStyles = makeStyles({
  page: { display: "flex", flexDirection: "column", rowGap: "16px" },
  example: { display: "grid", gridTemplateColumns: "minmax(200px, 1fr) 2fr", columnGap: "20px", alignItems: "start", ...shorthands.padding("14px"), ...shorthands.borderRadius(tokens.borderRadiusMedium), backgroundColor: tokens.colorNeutralBackground2 },
  exampleTable: { backgroundColor: tokens.colorNeutralBackground1 },
  card: { ...shorthands.padding("20px", "22px"), rowGap: "14px" },
  drop: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    rowGap: "10px",
    minHeight: "220px",
    textAlign: "center",
    ...shorthands.border("2px", "dashed", tokens.colorNeutralStroke1),
    ...shorthands.borderRadius(tokens.borderRadiusXLarge),
    backgroundColor: tokens.colorNeutralBackground2,
    cursor: "pointer",
    transitionProperty: "background-color, border-color",
    transitionDuration: tokens.durationFast,
    ":hover": { ...shorthands.borderColor(tokens.colorBrandStroke1), backgroundColor: tokens.colorBrandBackground2 },
  },
  dropActive: { ...shorthands.borderColor(tokens.colorBrandStroke1), backgroundColor: tokens.colorBrandBackground2 },
  dropIcon: { fontSize: "48px", color: tokens.colorBrandForeground1 },
  row: { display: "flex", alignItems: "center", columnGap: "12px", flexWrap: "wrap" },
  grid2: { display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: "16px" },
  colMaster: { backgroundColor: tokens.colorPaletteGreenBackground1 },
  colSlave: { backgroundColor: tokens.colorPaletteRedBackground1 },
  mono: { fontFamily: tokens.fontFamilyMonospace, fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  cellStack: { display: "flex", flexDirection: "column", minWidth: 0 },
  messages: { color: tokens.colorNeutralForeground2 },
  pager: { display: "flex", alignItems: "center", columnGap: "8px", justifyContent: "flex-end", marginTop: "8px" },
  progress: { ...shorthands.padding("18px", "22px"), rowGap: "10px", ...shorthands.borderLeft("4px", "solid", tokens.colorBrandBackground) },
  actions: { display: "flex", columnGap: "8px", justifyContent: "flex-end", flexWrap: "wrap" },
  muted: { color: tokens.colorNeutralForeground3 },
});

const steps = ["Upload the file", "Map & check", "Options", "Merge"];
const PAGE = 50;

const statusBadge: Record<string, { color: "success" | "warning" | "danger" | "informative"; text: string; icon: JSX.Element }> = {
  ready: { color: "success", text: "Ready", icon: <CheckmarkCircleRegular /> },
  warning: { color: "warning", text: "Check", icon: <WarningRegular /> },
  error: { color: "danger", text: "Skipped", icon: <ErrorCircleRegular /> },
  done: { color: "success", text: "Merged", icon: <CheckmarkCircleRegular /> },
  partly: { color: "warning", text: "Partly", icon: <WarningRegular /> },
  stopped: { color: "informative", text: "Stopped", icon: <DismissRegular /> },
};

function StatusBadge({ status, run = false }: { status: string; run?: boolean }) {
  // In the run results an error means the merge failed; during the check it means the row is skipped
  const b = run && status === "error" ? { color: "danger" as const, text: "Failed", icon: <ErrorCircleRegular /> } : statusBadge[status] ?? statusBadge.error;
  return (
    <Badge appearance="tint" color={b.color} icon={b.icon}>
      {b.text}
    </Badge>
  );
}

function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  const s = useStyles();
  if (pages <= 1) return null;
  return (
    <div className={s.pager}>
      <Caption1>
        Page {page + 1} of {pages}
      </Caption1>
      <Button size="small" disabled={page === 0} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <Button size="small" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </div>
  );
}

function RecordCell({ name, id, text }: { name?: string; id?: string; text: string }) {
  const s = useStyles();
  return (
    <div className={s.cellStack}>
      <Text weight="semibold" truncate wrap={false}>
        {name ?? (id ? "—" : text || "(empty)")}
      </Text>
      <span className={s.mono}>{id ?? ""}</span>
    </div>
  );
}

export function BulkPage({
  table,
  environment,
  toast,
}: {
  table: TableInfo | null;
  environment: string;
  toast: (title: string, intent?: "success" | "error" | "info" | "warning") => void;
}) {
  const s = useStyles();
  const fileInput = React.useRef<HTMLInputElement>(null);
  const [step, setStep] = React.useState(0);
  const [dragging, setDragging] = React.useState(false);
  const [reading, setReading] = React.useState(false);
  const [file, setFile] = React.useState<{ name: string; base64: string } | null>(null);
  const [sheet, setSheet] = React.useState<ParsedSheet | null>(null);
  const [masterCol, setMasterCol] = React.useState(0);
  const [slaveCol, setSlaveCol] = React.useState(1);
  const [validation, setValidation] = React.useState<Validation | null>(null);
  const [checking, setChecking] = React.useState(false);
  const [filter, setFilter] = React.useState<"all" | "ready" | "warning" | "error">("all");
  const [page, setPage] = React.useState(0);
  const [deactivate, setDeactivate] = React.useState(true);
  const [manyToMany, setManyToMany] = React.useState(true);
  const [skipDuplicates, setSkipDuplicates] = React.useState(true);
  const [recreateAddresses, setRecreateAddresses] = React.useState(true);
  const [useNative, setUseNative] = React.useState(true);
  const [fillEmpty, setFillEmpty] = React.useState(true);
  const native = !!table?.nativeMerge && useNative;
  const [includeWarnings, setIncludeWarnings] = React.useState(true);
  const [understood, setUnderstood] = React.useState(false);
  const [progress, setProgress] = React.useState<Progress | null>(null);
  const [live, setLive] = React.useState<PairResult[]>([]);
  const [outcome, setOutcome] = React.useState<BulkOutcome | null>(null);
  const [runError, setRunError] = React.useState<string>();
  const [resultPage, setResultPage] = React.useState(0);
  const running = step === 3 && !outcome && !runError;

  React.useEffect(() => {
    const offs = [
      on("progress", (p: Progress) => (p.op === "bulk" || p.op === "validate") && setProgress(p)),
      on("progressEnd", (p: { op: string }) => (p.op === "bulk" || p.op === "validate") && setProgress(null)),
      on("bulkRow", (r: PairResult) => setLive((prev) => [...prev, r])),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  // Another table means another file
  React.useEffect(() => {
    if (step < 3) reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table?.logicalName]);

  // Design preview shortcuts: index.html#bulk-check, #bulk-options, #bulk-run
  React.useEffect(() => {
    if (!isDemo || !table) return;
    const h = location.hash;
    if (h.includes("bulk-")) {
      (async () => {
        const parsed = await call<ParsedSheet>("parseSheet", { fileName: "Sector duplicates.xlsx", base64: "" });
        setSheet(parsed);
        setFile({ name: parsed.fileName, base64: "" });
        setMasterCol(parsed.masterColumn);
        setSlaveCol(parsed.slaveColumn);
        setStep(1);
        if (h.includes("check") || h.includes("options") || h.includes("run")) {
          const v = await call<Validation>("bulkValidate", { table: table.logicalName, pairs: [] });
          setValidation(v);
        }
        if (h.includes("options")) setStep(2);
        if (h.includes("run")) {
          setUnderstood(true);
          setStep(3);
          const v = await call<Validation>("bulkValidate", { table: table.logicalName, pairs: [] });
          run(v.rows.filter((r) => r.status !== "error"));
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table?.logicalName]);

  const reset = () => {
    setStep(0);
    setFile(null);
    setSheet(null);
    setValidation(null);
    setOutcome(null);
    setRunError(undefined);
    setLive([]);
    setUnderstood(false);
    setFilter("all");
    setPage(0);
  };

  // ---------- upload ----------
  const readFile = (f: File) => {
    if (!/\.(xlsx|csv|txt|xls)$/i.test(f.name)) {
      toast("Please choose an Excel (.xlsx) or CSV file.", "warning");
      return;
    }
    if (f.size > 20 * 1024 * 1024) {
      toast("The file is larger than 20 MB.", "warning");
      return;
    }
    setReading(true);
    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = String(reader.result).split(",")[1] ?? "";
      setFile({ name: f.name, base64 });
      await parse(f.name, base64);
    };
    reader.onerror = () => {
      setReading(false);
      toast("The file could not be read.", "error");
    };
    reader.readAsDataURL(f);
  };

  const parse = async (name: string, base64: string, sheetName?: string) => {
    setReading(true);
    try {
      const parsed = await call<ParsedSheet>("parseSheet", { fileName: name, base64, sheet: sheetName });
      setSheet(parsed);
      setMasterCol(parsed.masterColumn);
      setSlaveCol(parsed.slaveColumn);
      setValidation(null);
      setStep(1);
      if (!parsed.rows.length) toast("The sheet has no data rows.", "warning");
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setReading(false);
    }
  };

  const downloadTemplate = async () => {
    try {
      const path = await call<string | null>("saveTemplate", { tableLabel: table?.displayName });
      if (path) toast(`Template saved: ${path}`, "success");
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  // ---------- check ----------
  const check = async () => {
    if (!sheet || !table) return;
    setChecking(true);
    setValidation(null);
    try {
      const pairs = sheet.rows.map((r) => ({ row: r.row, master: r.cells[masterCol] ?? "", slave: r.cells[slaveCol] ?? "" }));
      const v = await call<Validation>("bulkValidate", { table: table.logicalName, pairs });
      setValidation(v);
      setFilter(v.errors > 0 ? "error" : "all");
      setPage(0);
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setChecking(false);
      setProgress(null);
    }
  };

  const toRun = (validation?.rows ?? []).filter((r) => r.status === "ready" || (includeWarnings && r.status === "warning"));

  // ---------- run ----------
  const run = async (pairs: CheckedPair[]) => {
    if (!table) return;
    setStep(3);
    setOutcome(null);
    setRunError(undefined);
    setLive([]);
    setResultPage(0);
    setProgress({ op: "bulk", title: `Bulk merge of ${pairs.length} ${table.displayName} pairs`, detail: "Preparing: checking which relationships can be merged…", percent: -1, counters: [] });
    try {
      const o = await call<BulkOutcome>("bulkMerge", {
        table: table.logicalName,
        deactivate,
        manyToMany,
        skipDuplicates,
        recreateAddresses,
        useNativeMerge: native,
        fillEmptyFields: fillEmpty,
        pairs: pairs.map((p) => ({ row: p.row, masterId: p.masterId, slaveId: p.slaveId, masterName: p.masterName, slaveName: p.slaveName })),
      });
      setOutcome(o);
      toast(o.cancelled ? "Bulk merge stopped" : `Bulk merge finished: ${o.pairsDone} pairs`, o.pairsWithProblems ? "warning" : "success");
    } catch (e: any) {
      setRunError(e.message);
    } finally {
      setProgress(null);
    }
  };

  const retryProblems = () => {
    if (!outcome || !validation) return;
    const rows = new Set(outcome.results.filter((r) => r.status !== "done").map((r) => r.row));
    const unprocessed = toRun.filter((p) => !outcome.results.some((r) => r.row === p.row));
    run([...toRun.filter((p) => rows.has(p.row)), ...unprocessed]);
  };

  const exportResults = async (rows: any[]) => {
    try {
      const path = await call<string | null>("exportResults", { rows });
      if (path) toast(`Results saved: ${path}`, "success");
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  // ---------- render ----------
  const header = (
    <Card className={s.card}>
      <div className={s.row}>
        <MergeRegular style={{ fontSize: 28, color: tokens.colorBrandForeground1 }} />
        <div>
          <Title3 block>Bulk merge from Excel</Title3>
          <Body1 className={s.muted}>
            Merge many duplicates at once. Each row of your file says which record to keep (<b>Master</b>) and which duplicate is merged into it (<b>Slave</b>).
          </Body1>
        </div>
        <span style={{ flexGrow: 1 }} />
        {step > 0 && step < 3 && <Button onClick={reset}>Start over</Button>}
      </div>
      <Stepper steps={steps} current={step} done={!!outcome} />
      {step === 0 && (
        <HowItWorks
          steps={[
            { title: "Upload", text: "An Excel or CSV file with two columns: the Master (record to keep) and the Slave (duplicate)." },
            { title: "Map & check", text: "Pick the two columns. Every row is checked: do both records exist, is nothing merged twice?" },
            { title: "Options", text: "Choose to deactivate the slaves after the merge. Rows with problems are skipped." },
            { title: "Merge", text: "Every slave is merged into its master, with live progress, results per row and one log file." },
          ]}
        />
      )}
    </Card>
  );

  if (!table) {
    return (
      <div className={s.page}>
        {header}
        <MessageBar intent="warning">
          <MessageBarBody>
            <MessageBarTitle>Choose the table first</MessageBarTitle>
            Select the table of the records to merge in the top bar (for example Sector). All rows of the file must be records of that table.
          </MessageBarBody>
        </MessageBar>
      </div>
    );
  }

  let body: React.ReactNode = null;

  if (step === 0) {
    body = (
      <Card className={s.card}>
        <div className={s.row}>
          <Subtitle1>Upload your file</Subtitle1>
          <Badge appearance="tint" color="brand" size="large">
            Table: {table.displayName} ({table.logicalName})
          </Badge>
        </div>
        <div
          className={mergeClasses(s.drop, dragging && s.dropActive)}
          onClick={() => fileInput.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f) readFile(f);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileInput.current?.click()}
        >
          {reading ? (
            <Spinner label="Reading the file…" />
          ) : (
            <>
              <ArrowUploadRegular className={s.dropIcon} />
              <Subtitle2>Drop your Excel file here, or click to browse</Subtitle2>
              <Caption1>.xlsx or .csv · two columns: Master (record to keep) and Slave (duplicate) · GUIDs or record links</Caption1>
            </>
          )}
          <input
            ref={fileInput}
            type="file"
            accept=".xlsx,.csv,.txt"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) readFile(f);
              e.target.value = "";
            }}
          />
        </div>
        <div className={s.row}>
          <Button icon={<ArrowDownloadRegular />} onClick={downloadTemplate}>
            Download the template
          </Button>
          <Caption1 className={s.muted}>The template has the right columns and a short "How to" sheet.</Caption1>
        </div>
        <div className={s.example}>
          <div>
            <Subtitle2 block>What the file looks like</Subtitle2>
            <Caption1 className={s.muted}>One row per merge. The header names can be anything - you choose the columns in the next step.</Caption1>
          </div>
          <Table size="extra-small" className={s.exampleTable}>
            <TableHeader>
              <TableRow>
                <TableHeaderCell className={s.colMaster}>Master (record to keep)</TableHeaderCell>
                <TableHeaderCell className={s.colSlave}>Slave (duplicate)</TableHeaderCell>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className={s.mono}>6f1c2a3e-1b2c-4d5e-8f90-1a2b3c4d5e6f</TableCell>
                <TableCell className={s.mono}>0b7d9e21-5c4f-4a3b-9e8d-7c6b5a4f3e2d</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className={s.mono}>6f1c2a3e-1b2c-4d5e-8f90-1a2b3c4d5e6f</TableCell>
                <TableCell className={s.mono}>https://yourorg.crm4.dynamics.com/main.aspx?…&amp;id=…</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </Card>
    );
  } else if (step === 1 && sheet) {
    const preview = sheet.rows.slice(0, 5);
    const rows = (validation?.rows ?? []).filter((r) => filter === "all" || r.status === filter);
    const pages = Math.ceil(rows.length / PAGE);
    body = (
      <>
        <Card className={s.card}>
          <div className={s.row}>
            <DocumentTableRegular style={{ fontSize: 24 }} />
            <Subtitle1>{sheet.fileName}</Subtitle1>
            <Badge appearance="tint" color="informative">
              {sheet.rows.length} data rows
            </Badge>
            {!sheet.hasHeader && (
              <Badge appearance="tint" color="warning">
                No header row found
              </Badge>
            )}
            <span style={{ flexGrow: 1 }} />
            <Button size="small" onClick={() => setStep(0)}>
              Choose another file
            </Button>
          </div>
          <div className={s.grid2} style={{ gridTemplateColumns: sheet.sheets.length > 1 ? "1fr 1fr 1fr" : "1fr 1fr" }}>
            {sheet.sheets.length > 1 && (
              <Field label="Sheet">
                <Dropdown value={sheet.sheet} selectedOptions={[sheet.sheet]} onOptionSelect={(_, d) => file && parse(file.name, file.base64, d.optionValue)}>
                  {sheet.sheets.map((n) => (
                    <Option key={n} value={n}>
                      {n}
                    </Option>
                  ))}
                </Dropdown>
              </Field>
            )}
            <Field label={<InfoLabel info="The record that is kept. It receives everything linked to the slave.">Master column (record to keep)</InfoLabel>}>
              <Dropdown
                value={sheet.headers[masterCol]}
                selectedOptions={[String(masterCol)]}
                onOptionSelect={(_, d) => {
                  setMasterCol(Number(d.optionValue));
                  setValidation(null);
                }}
              >
                {sheet.headers.map((h, i) => (
                  <Option key={i} value={String(i)}>
                    {h}
                  </Option>
                ))}
              </Dropdown>
            </Field>
            <Field label={<InfoLabel info="The duplicate. Everything linked to it is moved to the master; then it can be deactivated.">Slave column (duplicate)</InfoLabel>}>
              <Dropdown
                value={sheet.headers[slaveCol]}
                selectedOptions={[String(slaveCol)]}
                onOptionSelect={(_, d) => {
                  setSlaveCol(Number(d.optionValue));
                  setValidation(null);
                }}
              >
                {sheet.headers.map((h, i) => (
                  <Option key={i} value={String(i)}>
                    {h}
                  </Option>
                ))}
              </Dropdown>
            </Field>
          </div>
          {masterCol === slaveCol && (
            <MessageBar intent="error">
              <MessageBarBody>Master and Slave must be different columns.</MessageBarBody>
            </MessageBar>
          )}
          {!validation && (
            <>
              <Caption1>Preview of the first rows</Caption1>
              <Table size="small">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell style={{ width: 60 }}>Row</TableHeaderCell>
                    {sheet.headers.map((h, i) => (
                      <TableHeaderCell key={i} className={mergeClasses(i === masterCol && s.colMaster, i === slaveCol && s.colSlave)}>
                        {h}
                        {i === masterCol ? " · Master" : i === slaveCol ? " · Slave" : ""}
                      </TableHeaderCell>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.map((r) => (
                    <TableRow key={r.row}>
                      <TableCell>{r.row}</TableCell>
                      {r.cells.map((c, i) => (
                        <TableCell key={i} className={mergeClasses(i === masterCol && s.colMaster, i === slaveCol && s.colSlave)}>
                          <TableCellLayout truncate>{c}</TableCellLayout>
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className={s.actions}>
                <Button appearance="primary" icon={checking ? <Spinner size="tiny" /> : <CheckmarkCircleRegular />} disabled={checking || masterCol === slaveCol || !sheet.rows.length} onClick={check}>
                  {checking ? "Checking…" : `Check ${sheet.rows.length} rows`}
                </Button>
              </div>
              {checking && progress && (
                <>
                  <Caption1>{progress.detail}</Caption1>
                  <ProgressBar value={progress.percent >= 0 ? progress.percent / 100 : undefined} />
                </>
              )}
            </>
          )}
        </Card>

        {validation && (
          <Card className={s.card}>
            <KpiRow>
              <KpiCard value={validation.ready} label="ready to merge" tone="success" icon={<CheckmarkCircleRegular />} hint="Both records exist and nothing needs attention." />
              <KpiCard value={validation.warnings} label="ready, but check the note" tone="warning" icon={<WarningRegular />} hint="They can be merged, but there is something you should know (e.g. an inactive record)." />
              <KpiCard value={validation.errors} label="will be skipped" tone="danger" icon={<ErrorCircleRegular />} hint="These rows have a problem and are never merged." />
            </KpiRow>
            <TabList
              selectedValue={filter}
              onTabSelect={(_, d) => {
                setFilter(d.value as any);
                setPage(0);
              }}
            >
              <Tab value="all">All ({validation.rows.length})</Tab>
              <Tab value="ready">Ready ({validation.ready})</Tab>
              <Tab value="warning">Check ({validation.warnings})</Tab>
              <Tab value="error">Skipped ({validation.errors})</Tab>
            </TabList>
            <Table size="small">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell style={{ width: 60 }}>Row</TableHeaderCell>
                  <TableHeaderCell>Master (keep)</TableHeaderCell>
                  <TableHeaderCell>Slave (duplicate)</TableHeaderCell>
                  <TableHeaderCell style={{ width: 110 }}>Status</TableHeaderCell>
                  <TableHeaderCell>Notes</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.slice(page * PAGE, page * PAGE + PAGE).map((r) => (
                  <TableRow key={r.row}>
                    <TableCell>{r.row}</TableCell>
                    <TableCell>
                      <RecordCell name={r.masterName} id={r.masterId} text={r.masterText} />
                    </TableCell>
                    <TableCell>
                      <RecordCell name={r.slaveName} id={r.slaveId} text={r.slaveText} />
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={r.status} />
                    </TableCell>
                    <TableCell>
                      <Caption1 className={s.messages}>{r.messages.join(" ")}</Caption1>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Pager page={page} pages={pages} onPage={setPage} />
            <div className={s.actions}>
              <Button onClick={() => setValidation(null)}>Change columns</Button>
              <Button appearance="primary" disabled={validation.ready + validation.warnings === 0} onClick={() => setStep(2)}>
                Next: options
              </Button>
            </div>
          </Card>
        )}
      </>
    );
  } else if (step === 2 && validation) {
    const records = toRun.length;
    body = (
      <Card className={s.card}>
        <Subtitle1>How should the records be merged?</Subtitle1>
        <MergeMethodOptions
          tableLabel={table.displayName}
          nativeAvailable={!!table.nativeMerge}
          useNative={useNative}
          onUseNative={setUseNative}
          fillEmpty={fillEmpty}
          onFillEmpty={setFillEmpty}
        />
        {native ? (
          <Caption1 className={s.muted}>With the Dynamics merge every slave is moved completely, marked as merged and deactivated automatically.</Caption1>
        ) : (
          <>
            <Switch
              checked={deactivate}
              onChange={(_, d) => setDeactivate(d.checked)}
              label={<InfoLabel info="After all its records are moved, the slave is set to inactive. Slaves with failed moves are never deactivated.">Deactivate each slave after its merge</InfoLabel>}
            />
            <Switch
              checked={manyToMany}
              onChange={(_, d) => setManyToMany(d.checked)}
              label={<InfoLabel info="Also move links in many-to-many relationships (e.g. marketing list members, team members).">Move many-to-many links too</InfoLabel>}
            />
            <DuplicateOptions
              skipDuplicates={skipDuplicates}
              recreateAddresses={recreateAddresses}
              onSkipDuplicates={setSkipDuplicates}
              onRecreateAddresses={setRecreateAddresses}
            />
            <Caption1 className={s.muted}>
              Parental relationships are safe: their records are moved to the master first, and a slave is only deactivated - never deleted.
            </Caption1>
          </>
        )}
        {validation.warnings > 0 && (
          <Switch
            checked={includeWarnings}
            onChange={(_, d) => setIncludeWarnings(d.checked)}
            label={<InfoLabel info="Rows marked 'Check' (for example an inactive master) are merged too.">Include the {validation.warnings} rows marked "Check"</InfoLabel>}
          />
        )}
        <Caption1 className={s.muted}>The kinds of tables that are included (activities, business process flows…) follow the Filters in the navigation.</Caption1>
        <Text size={500}>
          <b>{records}</b> {table.displayName} duplicates will be merged into their masters
          {validation.errors > 0 ? `; ${validation.errors} rows with problems are skipped` : ""}.
        </Text>
        <MessageBar intent="warning" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>This changes data in {environment}</MessageBarTitle>
            For every pair, all records linked to the slave are pointed to the master{deactivate ? " and the slave is deactivated" : ""}. Plugins, flows and cascade rules run
            as for any normal update. There is no automatic undo, but every change is written to one log file.
          </MessageBarBody>
        </MessageBar>
        <Checkbox checked={understood} onChange={(_, d) => setUnderstood(!!d.checked)} label={`I understand that ${records} merges will run in ${environment}.`} />
        <div className={s.actions}>
          <Button onClick={() => setStep(1)}>Back</Button>
          <Button appearance="primary" icon={<MergeRegular />} disabled={!understood || records === 0} onClick={() => run(toRun)}>
            Merge {records} pairs now
          </Button>
        </div>
      </Card>
    );
  } else if (step === 3) {
    const results = outcome?.results ?? live;
    const pages = Math.ceil(results.length / PAGE);
    body = (
      <>
        {running && (
          <ProgressCard
            progress={progress ?? { op: "bulk", title: "Bulk merge", detail: "Starting…", percent: -1, counters: [] }}
            onStop={() => call("cancel")}
            hint="You can stop at any time. The pair in progress finishes its current step; what was moved stays moved and is in the log."
          />
        )}
        {runError && (
          <MessageBar intent="error" layout="multiline">
            <MessageBarBody>
              <MessageBarTitle>The bulk merge failed</MessageBarTitle>
              {runError}
            </MessageBarBody>
          </MessageBar>
        )}
        {outcome && (
          <>
            <MessageBar intent={outcome.cancelled || outcome.pairsWithProblems ? "warning" : "success"} layout="multiline">
              <MessageBarBody>
                <MessageBarTitle>{outcome.cancelled ? "Bulk merge stopped" : outcome.pairsWithProblems ? "Bulk merge finished with problems" : "Bulk merge completed"}</MessageBarTitle>
                {outcome.pairsDone} of {outcome.pairs} pairs processed, {outcome.moved.toLocaleString()} records moved
                {outcome.failed ? `, ${outcome.failed} failed` : ""}, {outcome.deactivated} slaves deactivated. {outcome.relationships} relationships were checked for every slave.
              </MessageBarBody>
              <MessageBarActions>
                {(outcome.pairsWithProblems > 0 || outcome.cancelled) && (
                  <Button icon={<ArrowRepeatAllRegular />} onClick={retryProblems}>
                    Retry the rows with problems
                  </Button>
                )}
              </MessageBarActions>
            </MessageBar>
            <KpiRow>
              <KpiCard value={outcome.pairsDone - outcome.pairsWithProblems} label="pairs merged" tone="success" icon={<CheckmarkCircleRegular />} hint="Every record of the slave was moved to the master." />
              <KpiCard value={outcome.moved} label="records moved" tone="brand" icon={<MergeRegular />} hint="Records that now point to their master." />
              <KpiCard value={outcome.deactivated} label="slaves deactivated" tone="informative" icon={<DismissRegular />} hint="Slaves set to inactive after their merge." />
              <KpiCard value={outcome.pairsWithProblems} label="pairs need attention" tone="danger" icon={<WarningRegular />} hint="Pairs where something failed or was stopped - see the notes." />
            </KpiRow>
          </>
        )}
        <Card className={s.card}>
          <div className={s.row}>
            <Subtitle1>Results {results.length ? `(${results.length})` : ""}</Subtitle1>
            <span style={{ flexGrow: 1 }} />
            {outcome && (
              <>
                <Tooltip content="Every single change, record by record" relationship="description">
                  <Link onClick={() => call("openLog", { path: outcome.logPath })}>
                    <DocumentRegular /> Open log
                  </Link>
                </Tooltip>
                <Link onClick={() => call("openLogFolder", { path: outcome.logPath })}>
                  <FolderOpenRegular /> Open folder
                </Link>
                <Button icon={<ArrowDownloadRegular />} onClick={() => exportResults(outcome.results)}>
                  Export results to Excel
                </Button>
                <Button appearance="primary" onClick={reset}>
                  New bulk merge
                </Button>
              </>
            )}
          </div>
          {results.length === 0 ? (
            <Caption1 className={s.muted}>Results appear here as soon as each pair is finished.</Caption1>
          ) : (
            <>
              <Table size="small">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell style={{ width: 60 }}>Row</TableHeaderCell>
                    <TableHeaderCell>Slave → Master</TableHeaderCell>
                    <TableHeaderCell style={{ width: 110 }}>Status</TableHeaderCell>
                    <TableHeaderCell style={{ width: 80 }}>Moved</TableHeaderCell>
                    <TableHeaderCell style={{ width: 80 }}>Failed</TableHeaderCell>
                    <TableHeaderCell style={{ width: 110 }}>Deactivated</TableHeaderCell>
                    <TableHeaderCell>Notes</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {results.slice(resultPage * PAGE, resultPage * PAGE + PAGE).map((r) => (
                    <TableRow key={r.row}>
                      <TableCell>{r.row}</TableCell>
                      <TableCell>
                        <TableCellLayout truncate>
                          {r.slaveName ?? r.slaveId} → <b>{r.masterName ?? r.masterId}</b>
                        </TableCellLayout>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={r.status} run />
                      </TableCell>
                      <TableCell>{r.moved}</TableCell>
                      <TableCell>{r.failed}</TableCell>
                      <TableCell>{r.deactivated ? "Yes" : "No"}</TableCell>
                      <TableCell>
                        <Caption1 className={s.messages}>{r.messages.join(" ")}</Caption1>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pager page={resultPage} pages={pages} onPage={setResultPage} />
            </>
          )}
        </Card>
      </>
    );
  }

  return (
    <div className={s.page}>
      {header}
      {body}
    </div>
  );
}
