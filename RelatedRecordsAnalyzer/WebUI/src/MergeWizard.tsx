// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// Merge wizard: 1 choose the master, 2 choose what moves, 3 review, 4 live progress + result + deactivate.

import * as React from "react";
import {
  Avatar,
  Badge,
  Body1,
  Button,
  Caption1,
  Card,
  Checkbox,
  Combobox,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Field,
  Link,
  makeStyles,
  mergeClasses,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  Option,
  ProgressBar,
  shorthands,
  Spinner,
  Subtitle1,
  Subtitle2,
  Table,
  TableBody,
  TableCell,
  TableCellLayout,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Text,

  tokens,
} from "@fluentui/react-components";
import {
  ArrowRightRegular,
  CheckmarkCircleRegular,
  CheckmarkRegular,
  DismissRegular,
  DocumentRegular,
  FolderOpenRegular,
  MergeRegular,
} from "@fluentui/react-icons";
import { call, on } from "./bridge";
import type { Candidate, Master, Outcome, Progress, RecordInfo } from "./types";
import { CounterChips, DuplicateOptions, MergeMethodOptions, NATIVE_MERGE_TABLES, ParentalNote, useElapsed } from "./parts";

const steps = ["Choose the master", "What moves", "Review", "Merge"];

const useStyles = makeStyles({
  surface: { width: "980px", maxWidth: "96vw" },
  stepper: { display: "flex", alignItems: "center", columnGap: "10px", marginBottom: "22px" },
  step: { display: "flex", alignItems: "center", columnGap: "8px" },
  bubble: {
    width: "28px",
    height: "28px",
    ...shorthands.borderRadius("50%"),
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: tokens.fontWeightSemibold,
    ...shorthands.border("2px", "solid", tokens.colorNeutralStroke1),
    color: tokens.colorNeutralForeground3,
  },
  bubbleActive: { backgroundColor: tokens.colorBrandBackground, color: tokens.colorNeutralForegroundOnBrand, ...shorthands.borderColor(tokens.colorBrandBackground) },
  bubbleDone: { backgroundColor: tokens.colorPaletteGreenBackground3, color: tokens.colorNeutralForegroundOnBrand, ...shorthands.borderColor(tokens.colorPaletteGreenBackground3) },
  line: { flexGrow: 1, height: "2px", backgroundColor: tokens.colorNeutralStroke2, minWidth: "24px" },
  pair: { display: "grid", gridTemplateColumns: "1fr 48px 1fr", alignItems: "stretch", columnGap: "8px" },
  recordCard: { ...shorthands.padding("16px"), rowGap: "10px" },
  recordHead: { display: "flex", alignItems: "center", columnGap: "12px" },
  arrow: { display: "flex", alignItems: "center", justifyContent: "center", fontSize: "32px", color: tokens.colorBrandForeground1 },
  mono: { fontFamily: tokens.fontFamilyMonospace, color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  stack: { display: "flex", flexDirection: "column", rowGap: "12px" },
  summary: { fontSize: tokens.fontSizeBase500, lineHeight: tokens.lineHeightBase500 },
  progressBox: { display: "flex", flexDirection: "column", rowGap: "10px", ...shorthands.padding("8px", "0") },
  row: { display: "flex", alignItems: "center", columnGap: "12px", flexWrap: "wrap" },
  muted: { color: tokens.colorNeutralForeground3 },
});

function RecordCard({ title, badge, badgeColor, record, children }: { title: string; badge: string; badgeColor: "danger" | "success"; record?: { name: string; id: string; table?: string }; children?: React.ReactNode }) {
  const s = useStyles();
  return (
    <Card className={s.recordCard} appearance="outline">
      <div className={s.row}>
        <Caption1 style={{ textTransform: "uppercase", letterSpacing: 1 }}>{title}</Caption1>
        <Badge appearance="tint" color={badgeColor}>
          {badge}
        </Badge>
      </div>
      {record && (
        <div className={s.recordHead}>
          <Avatar name={record.name} color="colorful" size={48} />
          <div>
            <Subtitle1 block>{record.name}</Subtitle1>
            {record.table && <Caption1 block>{record.table}</Caption1>}
            <span className={s.mono}>{record.id}</span>
          </div>
        </div>
      )}
      {children}
    </Card>
  );
}

export function MergeWizard({
  open,
  record,
  candidates,
  environment,
  parental = [],
  onClose,
}: {
  open: boolean;
  record: RecordInfo;
  candidates: Candidate[];
  environment: string;
  /** Labels of the relationships whose records would be deleted together with the duplicate (cascade delete). */
  parental?: string[];
  onClose: (changed: boolean) => void;
}) {
  const nativeAvailable = NATIVE_MERGE_TABLES.includes(record.table);
  const [useNative, setUseNative] = React.useState(true);
  const [fillEmpty, setFillEmpty] = React.useState(true);
  const native = nativeAvailable && useNative;
  const s = useStyles();
  const [step, setStep] = React.useState(0);
  const [query, setQuery] = React.useState("");
  const [matches, setMatches] = React.useState<Master[]>([]);
  const [searching, setSearching] = React.useState(false);
  const [master, setMaster] = React.useState<Master | null>(null);
  const [masterError, setMasterError] = React.useState<string>();
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [understood, setUnderstood] = React.useState(false);
  const [skipDuplicates, setSkipDuplicates] = React.useState(true);
  const [recreateAddresses, setRecreateAddresses] = React.useState(true);
  const [progress, setProgress] = React.useState<Progress | null>(null);
  const [outcome, setOutcome] = React.useState<Outcome | null>(null);
  const [mergeError, setMergeError] = React.useState<string>();
  const [deactivation, setDeactivation] = React.useState<"ask" | "running" | "done" | "kept" | "failed">("ask");
  const [deactivateError, setDeactivateError] = React.useState<string>();
  const running = step === 3 && !outcome && !mergeError;
  const elapsed = useElapsed(running);

  React.useEffect(() => {
    if (!open) return;
    setStep(0);
    setQuery("");
    setMatches([]);
    setMaster(null);
    setMasterError(undefined);
    setSelected(new Set(candidates.filter((c) => c.supported).map((c) => c.key)));
    setUnderstood(false);
    setProgress(null);
    setOutcome(null);
    setMergeError(undefined);
    setDeactivation("ask");
  }, [open, candidates]);

  React.useEffect(() => on("progress", (p: Progress) => p.op === "merge" && setProgress(p)), []);

  // Search masters by name while typing (debounced)
  React.useEffect(() => {
    if (!open || step !== 0) return;
    const text = query.trim();
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const found = await call<Master[]>("searchMaster", { text });
        setMatches(found.filter((m) => m.id !== record.id));
      } catch {
        setMatches([]);
      } finally {
        setSearching(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [query, open, step, record.id]);

  const chosen = candidates.filter((c) => selected.has(c.key));
  const records = chosen.reduce((sum, c) => sum + c.count, 0);

  const useTyped = async () => {
    setMasterError(undefined);
    try {
      setMaster(await call<Master>("verifyMaster", { text: query.trim() }));
    } catch (e: any) {
      setMaster(null);
      setMasterError(e.message);
    }
  };

  const runMerge = async () => {
    setStep(3);
    setProgress({ op: "merge", title: `Merging ${record.name} into ${master!.name}`, detail: "Starting…", percent: 0, counters: [] });
    try {
      setOutcome(await call<Outcome>("merge", { masterId: master!.id, masterName: master!.name, keys: chosen.map((c) => c.key), skipDuplicates, recreateAddresses, useNativeMerge: native, fillEmptyFields: fillEmpty }));
    } catch (e: any) {
      setMergeError(e.message);
    }
  };

  const deactivate = async () => {
    setDeactivation("running");
    try {
      await call("deactivate", {});
      setDeactivation("done");
    } catch (e: any) {
      setDeactivateError(e.message);
      setDeactivation("failed");
    }
  };

  const stepper = (
    <div className={s.stepper}>
      {steps.map((label, i) => (
        <React.Fragment key={label}>
          <div className={s.step}>
            <span className={mergeClasses(s.bubble, i === step && s.bubbleActive, (i < step || (i === 3 && !!outcome)) && s.bubbleDone)}>
              {i < step || (i === 3 && outcome) ? <CheckmarkRegular /> : i + 1}
            </span>
            <Text weight={i === step ? "semibold" : "regular"}>{label}</Text>
          </div>
          {i < steps.length - 1 && <span className={s.line} />}
        </React.Fragment>
      ))}
    </div>
  );

  const duplicateCard = (
    <RecordCard title="Duplicate" badge="Will be emptied" badgeColor="danger" record={{ name: record.name, id: record.id, table: record.tableLabel }}>
      <Caption1>Everything linked to this record moves to the master.</Caption1>
    </RecordCard>
  );

  let content: React.ReactNode;
  let actions: React.ReactNode;

  if (step === 0) {
    content = (
      <div className={s.stack}>
        <div className={s.pair}>
          {duplicateCard}
          <span className={s.arrow}>
            <ArrowRightRegular />
          </span>
          <RecordCard title="Master" badge="Keeps everything" badgeColor="success" record={master ? { name: master.name, id: master.id, table: record.tableLabel } : undefined}>
            <Field label={`Find the ${record.tableLabel} to keep`} hint="Type a name, or paste a GUID or a record link." validationState={masterError ? "error" : "none"} validationMessage={masterError}>
              <Combobox
                freeform
                placeholder="Start typing a name…"
                value={query}
                onChange={(e) => setQuery((e.target as HTMLInputElement).value)}
                onOptionSelect={(_, d) => {
                  const m = matches.find((x) => x.id === d.optionValue);
                  if (m) {
                    setMaster(m);
                    setQuery(m.name);
                    setMasterError(undefined);
                  }
                }}
              >
                {searching && <Option text="Searching" disabled value="__searching">Searching…</Option>}
                {matches.map((m) => (
                  <Option key={m.id} value={m.id} text={m.name}>
                    {m.name}
                  </Option>
                ))}
              </Combobox>
            </Field>
            {!master && query.trim().length > 20 && (
              <Button size="small" onClick={useTyped}>
                Use this GUID / link
              </Button>
            )}
            {master?.warning && (
              <MessageBar intent="warning">
                <MessageBarBody>{master.warning}</MessageBarBody>
              </MessageBar>
            )}
          </RecordCard>
        </div>
      </div>
    );
    actions = (
      <>
        <Button onClick={() => onClose(false)}>Cancel</Button>
        <Button appearance="primary" disabled={!master} onClick={() => setStep(1)}>
          Next
        </Button>
      </>
    );
  } else if (step === 1) {
    const supported = candidates.filter((c) => c.supported);
    const all = supported.length > 0 && supported.every((c) => selected.has(c.key));
    content = (
      <div className={s.stack}>
        <Body1>Everything found by the analysis is selected. Untick what should stay with the duplicate.</Body1>
        <Table size="small">
          <TableHeader>
            <TableRow>
              <TableHeaderCell style={{ width: 44 }}>
                <Checkbox
                  checked={all ? true : selected.size > 0 ? "mixed" : false}
                  onChange={(_, d) => setSelected(new Set(d.checked ? supported.map((c) => c.key) : []))}
                  aria-label="Select all"
                />
              </TableHeaderCell>
              <TableHeaderCell>Relationship</TableHeaderCell>
              <TableHeaderCell>Table</TableHeaderCell>
              <TableHeaderCell>Linked through</TableHeaderCell>
              <TableHeaderCell style={{ width: 90 }}>Records</TableHeaderCell>
              <TableHeaderCell>Status</TableHeaderCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            {candidates.map((c) => (
              <TableRow key={c.key} style={c.supported ? undefined : { opacity: 0.6 }}>
                <TableCell>
                  <Checkbox
                    disabled={!c.supported}
                    checked={selected.has(c.key)}
                    onChange={(_, d) => {
                      const next = new Set(selected);
                      d.checked ? next.add(c.key) : next.delete(c.key);
                      setSelected(next);
                    }}
                  />
                </TableCell>
                <TableCell>
                  <TableCellLayout>{c.label}</TableCellLayout>
                </TableCell>
                <TableCell>{c.table}</TableCell>
                <TableCell>{c.via}</TableCell>
                <TableCell>
                  {c.count}
                  {c.more ? "+" : ""}
                </TableCell>
                <TableCell>
                  {c.supported ? (
                    <Badge appearance="tint" color="success" icon={<CheckmarkCircleRegular />}>
                      Ready
                    </Badge>
                  ) : (
                    <Caption1 style={{ color: tokens.colorPaletteRedForeground1 }}>Not possible: {c.reason}</Caption1>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
    actions = (
      <>
        <Button onClick={() => setStep(0)}>Back</Button>
        <Button appearance="primary" disabled={chosen.length === 0} onClick={() => setStep(2)}>
          Next
        </Button>
      </>
    );
  } else if (step === 2) {
    content = (
      <div className={s.stack}>
        <div className={s.pair}>
          {duplicateCard}
          <span className={s.arrow}>
            <ArrowRightRegular />
          </span>
          <RecordCard title="Master" badge="Keeps everything" badgeColor="success" record={{ name: master!.name, id: master!.id, table: record.tableLabel }} />
        </div>
        <Text className={s.summary}>
          <b>{records.toLocaleString()}</b> records in <b>{chosen.length}</b> relationships will be moved from <b>{record.name}</b> to <b>{master!.name}</b>.
        </Text>
        <MergeMethodOptions
          tableLabel={record.tableLabel}
          nativeAvailable={nativeAvailable}
          useNative={useNative}
          onUseNative={setUseNative}
          fillEmpty={fillEmpty}
          onFillEmpty={setFillEmpty}
        />
        {!native && (
          <DuplicateOptions
            skipDuplicates={skipDuplicates}
            recreateAddresses={recreateAddresses}
            onSkipDuplicates={setSkipDuplicates}
            onRecreateAddresses={setRecreateAddresses}
          />
        )}
        <ParentalNote labels={parental} />
        <MessageBar intent="warning" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>This changes data in {environment}</MessageBarTitle>
            {native
              ? "Dynamics merges the two records: everything linked to the duplicate moves to the master, and the duplicate is marked as merged and deactivated. "
              : "The lookups of the selected records are pointed to the master and many-to-many links are moved. "}
            Plugins, flows and cascade rules run as for any normal update. There is no automatic undo, but every change is written to a log file.
          </MessageBarBody>
        </MessageBar>
        <Checkbox checked={understood} onChange={(_, d) => setUnderstood(!!d.checked)} label={`I understand that ${records.toLocaleString()} records will be changed in ${environment}.`} />
      </div>
    );
    actions = (
      <>
        <Button onClick={() => setStep(1)}>Back</Button>
        <Button appearance="primary" icon={<MergeRegular />} disabled={!understood} onClick={runMerge}>
          Merge now
        </Button>
      </>
    );
  } else {
    // Step 4: running / result
    if (!outcome && !mergeError) {
      content = (
        <div className={s.progressBox}>
          <div className={s.row}>
            <Spinner size="small" />
            <Subtitle1>{progress?.title}</Subtitle1>
            <Text className={s.mono} style={{ marginLeft: "auto" }}>
              {elapsed}
            </Text>
          </div>
          <Body1>{progress?.detail}</Body1>
          <ProgressBar thickness="large" shape="rounded" value={progress && progress.percent >= 0 ? progress.percent / 100 : undefined} />
          {progress && <CounterChips counters={progress.counters} />}
          <Caption1 className={s.muted}>You can stop at any time - what was already moved stays moved and is listed in the log.</Caption1>
        </div>
      );
      actions = (
        <Button icon={<DismissRegular />} onClick={() => call("cancel")}>
          Stop
        </Button>
      );
    } else if (mergeError) {
      content = (
        <MessageBar intent="error" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>The merge failed</MessageBarTitle>
            {mergeError}
          </MessageBarBody>
        </MessageBar>
      );
      actions = <Button onClick={() => onClose(true)}>Close</Button>;
    } else {
      const o = outcome!;
      const intent = o.cancelled || o.failed > 0 ? "warning" : "success";
      content = (
        <div className={s.stack}>
          <MessageBar intent={intent} layout="multiline">
            <MessageBarBody>
              <MessageBarTitle>{o.cancelled ? "Merge stopped" : o.failed > 0 ? "Merge finished with problems" : "Merge completed"}</MessageBarTitle>
              {o.moved.toLocaleString()} records moved to {master!.name}
              {o.failed > 0 ? `, ${o.failed} failed` : ""}
              {o.skipped > 0 ? `, ${o.skipped} skipped` : ""}.
            </MessageBarBody>
          </MessageBar>
          <Table size="small">
            <TableHeader>
              <TableRow>
                <TableHeaderCell>Relationship</TableHeaderCell>
                <TableHeaderCell style={{ width: 90 }}>Moved</TableHeaderCell>
                <TableHeaderCell style={{ width: 90 }}>Failed</TableHeaderCell>
                <TableHeaderCell>Details</TableHeaderCell>
              </TableRow>
            </TableHeader>
            <TableBody>
              {o.results.map((r) => (
                <TableRow key={r.key}>
                  <TableCell>{r.label}</TableCell>
                  <TableCell>
                    <Badge appearance="tint" color="success">
                      {r.moved}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge appearance="tint" color={r.failed ? "danger" : "informative"}>
                      {r.failed}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <TableCellLayout truncate>
                      <Caption1 style={{ color: r.errors.length ? tokens.colorPaletteRedForeground1 : undefined }} title={[...r.errors, ...(r.notes ?? [])].join(" ")}>
                        {r.errors[0] ?? r.notes?.[0] ?? "All good"}
                      </Caption1>
                    </TableCellLayout>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className={s.row}>
            <Caption1>Every change is in the log:</Caption1>
            <Link onClick={() => call("openLog", { path: o.logPath })}>
              <DocumentRegular /> Open log file
            </Link>
            <Link onClick={() => call("openLogFolder", { path: o.logPath })}>
              <FolderOpenRegular /> Open folder
            </Link>
          </div>
          {o.canDeactivate ? (
            <Card appearance="filled-alternative" style={{ padding: 16 }}>
              <Subtitle2>Deactivate the duplicate {record.name}?</Subtitle2>
              <Body1>
                Everything linked to it now belongs to {master!.name}. Deactivating keeps the duplicate out of views and searches but keeps its history -
                you can reactivate it at any time.
                {o.failed > 0 || o.cancelled ? ` Note: not everything was moved, so some records are still linked to ${record.name}.` : ""}
              </Body1>
              {deactivation === "ask" && (
                <div className={s.row}>
                  <Button appearance="primary" onClick={deactivate}>
                    Deactivate {record.name}
                  </Button>
                  <Button onClick={() => setDeactivation("kept")}>Keep it active</Button>
                </div>
              )}
              {deactivation === "running" && <Spinner size="tiny" label="Deactivating…" labelPosition="after" />}
              {deactivation === "done" && (
                <MessageBar intent="success">
                  <MessageBarBody>{record.name} is now inactive.</MessageBarBody>
                </MessageBar>
              )}
              {deactivation === "kept" && <Caption1>The duplicate stays active.</Caption1>}
              {deactivation === "failed" && (
                <MessageBar intent="error">
                  <MessageBarBody>Could not deactivate: {deactivateError}</MessageBarBody>
                </MessageBar>
              )}
            </Card>
          ) : (
            o.deactivateNote && (
              <MessageBar intent="info">
                <MessageBarBody>{o.deactivateNote}</MessageBarBody>
              </MessageBar>
            )
          )}
        </div>
      );
      actions = (
        <Button appearance="primary" disabled={deactivation === "running"} onClick={() => onClose(true)}>
          Finish and check the duplicate
        </Button>
      );
    }
  }

  return (
    <Dialog open={open} modalType="alert">
      <DialogSurface className={s.surface}>
        <DialogBody>
          <DialogTitle>
            <span style={{ display: "inline-flex", alignItems: "center", columnGap: 10 }}>
              <MergeRegular /> Merge {record.tableLabel} records
            </span>
          </DialogTitle>
          <DialogContent>
            {stepper}
            {content}
          </DialogContent>
          <DialogActions>{actions}</DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

