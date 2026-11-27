// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// Single merge: 1 find the duplicate, 2 review what is linked to it, 3 merge it into the master.

import * as React from "react";
import {
  Avatar,
  Badge,
  Button,
  Caption1,
  Card,
  Divider,
  Link,
  makeStyles,
  mergeClasses,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  SearchBox,
  shorthands,
  Skeleton,
  SkeletonItem,
  Subtitle1,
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
  ArrowClockwiseRegular,
  CheckmarkCircleRegular,
  ChevronRightRegular,
  CopyRegular,
  EditRegular,
  MergeRegular,
  OpenRegular,
  TableRegular,
  TargetRegular,
} from "@fluentui/react-icons";
import { call, isDemo } from "./bridge";
import type { Analysis, Candidate, Options, Row, SchemaRelationship, SearchResult, TableInfo } from "./types";
import { DeleteBadge, EmptyState, HowItWorks, Stepper } from "./parts";
import { Relationships } from "./Relationships";
import { MergeWizard } from "./MergeWizard";

const useStyles = makeStyles({
  page: { display: "flex", flexDirection: "column", rowGap: "16px" },
  card: { ...shorthands.padding("18px", "22px"), rowGap: "12px" },
  headRow: { display: "flex", alignItems: "center", columnGap: "12px", flexWrap: "wrap" },
  muted: { color: tokens.colorNeutralForeground3 },
  results: { maxHeight: "300px", overflowY: "auto" },
  row: { cursor: "pointer" },
  rowSelected: { backgroundColor: tokens.colorBrandBackground2 },
  selected: { display: "flex", alignItems: "center", columnGap: "10px", minWidth: 0 },
  record: { ...shorthands.padding("18px", "22px"), display: "grid", gridTemplateColumns: "auto minmax(0, 1fr) auto", columnGap: "18px", rowGap: "14px", alignItems: "center" },
  recordText: { display: "flex", flexDirection: "column", rowGap: "4px", minWidth: 0 },
  recordMeta: { display: "flex", alignItems: "center", columnGap: "8px", flexWrap: "wrap" },
  mono: { fontFamily: tokens.fontFamilyMonospace, fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  actions: { display: "flex", columnGap: "8px", alignItems: "center" },
  stats: { gridColumn: "1 / -1", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", ...shorthands.gap("10px") },
  stat: { ...shorthands.padding("10px", "14px"), ...shorthands.borderRadius(tokens.borderRadiusMedium), backgroundColor: tokens.colorNeutralBackground2 },
  statValue: { fontSize: "26px", lineHeight: "32px", fontWeight: tokens.fontWeightSemibold, fontVariantNumeric: "tabular-nums", display: "block" },
  crumbs: { display: "flex", alignItems: "center", columnGap: "4px", flexWrap: "wrap" },
});

interface Crumb {
  table: string;
  id: string;
  name: string;
}

function Stat({ value, label, color, hint }: { value: number | string; label: string; color: string; hint: string }) {
  const s = useStyles();
  return (
    <Tooltip content={hint} relationship="description">
      <div className={s.stat}>
        <span className={s.statValue} style={{ color }}>
          {value}
        </span>
        <Caption1>{label}</Caption1>
      </div>
    </Tooltip>
  );
}

export function SinglePage({
  table,
  options,
  environment,
  busy,
  toast,
  openRequest,
}: {
  table: TableInfo | null;
  options: Options;
  environment: string;
  busy: boolean;
  toast: (title: string, intent?: "success" | "error" | "info" | "warning") => void;
  /** A record to open from outside (another XrmToolBox tool, or the design preview). */
  openRequest: Crumb | null;
}) {
  const s = useStyles();
  const [text, setText] = React.useState("");
  const [result, setResult] = React.useState<SearchResult | null>(null);
  const [searching, setSearching] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(true);
  const [crumbs, setCrumbs] = React.useState<Crumb[]>([]);
  const [analysis, setAnalysis] = React.useState<Analysis | null>(null);
  const [analysisError, setAnalysisError] = React.useState<string>();
  const [schema, setSchema] = React.useState<SchemaRelationship[] | null>(null);
  const [tab, setTab] = React.useState<"linked" | "schema">("linked");
  const [candidates, setCandidates] = React.useState<Candidate[] | null>(null);
  const current = crumbs[crumbs.length - 1];

  // Another working table: start again
  React.useEffect(() => {
    setResult(null);
    if (!openRequest || openRequest.table !== table?.logicalName) {
      setCrumbs([]);
      setAnalysis(null);
      setSearchOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table?.logicalName]);

  React.useEffect(() => {
    if (openRequest) openRecord(openRequest, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest]);

  React.useEffect(() => {
    if (!table || !searchOpen) return;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        setResult(await call<SearchResult>("search", { table: table.logicalName, text }));
      } catch (e: any) {
        setResult({ table: table.logicalName, columns: [], rows: [], info: e.message });
      } finally {
        setSearching(false);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [table, text, searchOpen]);

  const analyze = async (c: Crumb) => {
    setAnalysis(null);
    setAnalysisError(undefined);
    setSchema(null);
    setTab("linked");
    try {
      setAnalysis(await call<Analysis>("analyze", { table: c.table, id: c.id, options }));
    } catch (e: any) {
      setAnalysisError(e.message);
    }
  };

  const openRecord = (c: Crumb, reset = false) => {
    setSearchOpen(false);
    setCrumbs((prev) => {
      if (reset) return [c];
      const i = prev.findIndex((x) => x.table === c.table && x.id === c.id);
      return i >= 0 ? prev.slice(0, i + 1) : [...prev, c];
    });
    analyze(c);
  };

  // Design preview: open the merge wizard directly (index.html#wizard)
  React.useEffect(() => {
    if (isDemo && location.hash.includes("wizard") && analysis && !candidates) {
      call<Candidate[]>("prepareMerge").then(setCandidates);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis]);

  const loadSchema = async () => {
    if (!current || schema) return;
    try {
      setSchema(await call<SchemaRelationship[]>("schema", { table: current.table, options }));
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  const startMerge = async () => {
    try {
      setCandidates(await call<Candidate[]>("prepareMerge"));
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  const rels = analysis?.relationships ?? [];
  const counted = rels.filter((r) => r.table !== "activitypointer");
  const totalRecords = counted.reduce((sum, r) => sum + r.count, 0);
  const blocking = counted.filter((r) => r.cascade?.delete === "Restrict").length;
  const step = !current ? 0 : candidates ? 2 : 1;
  const name = analysis?.record.name ?? current?.name;

  return (
    <div className={s.page}>
      {/* ---------- what this page does ---------- */}
      <Card className={s.card}>
        <div className={s.headRow}>
          <TargetRegular style={{ fontSize: 26, color: tokens.colorBrandForeground1 }} />
          <div>
            <Title3 block>Single merge</Title3>
            <Caption1 className={s.muted}>Merge one duplicate into the record you keep. Everything linked to the duplicate moves to that record.</Caption1>
          </div>
        </div>
        <Stepper steps={["Find the duplicate", "Review what is linked", "Merge into the master"]} current={step} />
        {!current && (
          <>
            <Divider />
            <HowItWorks
              steps={[
                { title: "Find the duplicate", text: "Search the record you want to get rid of, by name, GUID or a link copied from Dynamics." },
                { title: "Review what is linked", text: "See every record that points to it (contacts, activities, your custom tables…) and how many." },
                { title: "Merge into the master", text: "Choose the record to keep. Everything moves over, every change is logged, and the duplicate can be deactivated." },
              ]}
            />
          </>
        )}
      </Card>

      {/* ---------- 1. find ---------- */}
      <Card className={s.card}>
        {searchOpen || !current ? (
          <>
            <Subtitle1>1. Find the duplicate {table ? `${table.displayName}` : ""}</Subtitle1>
            <SearchBox
              size="large"
              disabled={!table}
              placeholder={table ? `Name, GUID or a record link…   (* is a wildcard)` : "Choose the table in the top bar first"}
              value={text}
              onChange={(_, d) => setText(d.value)}
              style={{ width: "100%", maxWidth: "none" }}
            />
            {searching && (
              <Skeleton>
                <SkeletonItem size={24} />
                <SkeletonItem size={24} style={{ marginTop: 6 }} />
              </Skeleton>
            )}
            {!searching && result && (
              <>
                <Caption1 className={s.muted}>{result.info ?? `${result.rows.length} records found`} · click the record to continue</Caption1>
                {result.rows.length > 0 && (
                  <div className={s.results}>
                    <Table size="small">
                      <TableHeader>
                        <TableRow>
                          <TableHeaderCell>Name</TableHeaderCell>
                          {result.columns.map((c) => (
                            <TableHeaderCell key={c.name}>{c.label}</TableHeaderCell>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {result.rows.map((row: Row) => (
                          <TableRow
                            key={row.id}
                            className={mergeClasses(s.row, current?.id === row.id && s.rowSelected)}
                            onClick={() => table && openRecord({ table: table.logicalName, id: row.id, name: row.name }, true)}
                          >
                            <TableCell>
                              <TableCellLayout media={<Avatar name={row.name} size={24} color="colorful" />}>
                                <Text weight="semibold">{row.name}</Text>
                              </TableCellLayout>
                            </TableCell>
                            {result.columns.map((c) => (
                              <TableCell key={c.name}>
                                <TableCellLayout truncate>{row.values[c.name]}</TableCellLayout>
                              </TableCell>
                            ))}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </>
            )}
            {current && (
              <div>
                <Button size="small" onClick={() => setSearchOpen(false)}>
                  Back to {current.name}
                </Button>
              </div>
            )}
          </>
        ) : (
          <div className={s.headRow}>
            <CheckmarkCircleRegular style={{ fontSize: 22, color: tokens.colorPaletteGreenForeground1 }} />
            <Text weight="semibold">1. Duplicate selected:</Text>
            {crumbs.length > 1 ? (
              <span className={s.crumbs}>
                {crumbs.map((c, i) => (
                  <React.Fragment key={`${c.table}${c.id}`}>
                    {i > 0 && <ChevronRightRegular />}
                    {i < crumbs.length - 1 ? <Link onClick={() => openRecord(c)}>{c.name}</Link> : <Text>{c.name}</Text>}
                  </React.Fragment>
                ))}
              </span>
            ) : (
              <Text>{name}</Text>
            )}
            <span style={{ flexGrow: 1 }} />
            <Button size="small" icon={<EditRegular />} onClick={() => setSearchOpen(true)}>
              Change
            </Button>
          </div>
        )}
      </Card>

      {/* ---------- 2. review ---------- */}
      {current && (
        <>
          <Card className={s.record}>
            <Avatar name={name} size={56} color="colorful" />
            <div className={s.recordText}>
              <Subtitle1 truncate wrap={false} title={name}>
                2. {name}
              </Subtitle1>
              <div className={s.recordMeta}>
                <Badge appearance="tint" color="brand" icon={<TableRegular />}>
                  {analysis?.record.tableLabel ?? current.table}
                </Badge>
                {analysis?.record.active === false && (
                  <Badge appearance="tint" color="warning">
                    Inactive
                  </Badge>
                )}
                <span className={s.mono}>{current.id}</span>
                <Tooltip content="Copy the GUID" relationship="label">
                  <Button
                    size="small"
                    appearance="subtle"
                    icon={<CopyRegular />}
                    onClick={() => {
                      navigator.clipboard?.writeText(current.id);
                      toast("GUID copied", "success");
                    }}
                  />
                </Tooltip>
                <Tooltip content="Open in Dynamics" relationship="label">
                  <Button size="small" appearance="subtle" icon={<OpenRegular />} onClick={() => call("openRecord", { table: current.table, id: current.id })} />
                </Tooltip>
                <Tooltip content="Analyze again" relationship="label">
                  <Button size="small" appearance="subtle" icon={<ArrowClockwiseRegular />} disabled={busy} onClick={() => analyze(current)} />
                </Tooltip>
              </div>
            </div>
            <div className={s.actions}>
              <Tooltip content={rels.length ? "3. Choose the record to keep - everything linked to this record moves to it" : "Nothing is linked to this record"} relationship="description">
                <Button appearance="primary" size="large" icon={<MergeRegular />} disabled={!analysis || rels.length === 0 || busy} onClick={startMerge}>
                  Merge into the master…
                </Button>
              </Tooltip>
            </div>
            {analysis && (
              <div className={s.stats}>
                <Stat value={totalRecords.toLocaleString()} label="linked records will move" color={tokens.colorBrandForeground1} hint="All records that point to this record (activities counted once)." />
                <Stat value={counted.length} label="relationships with records" color={tokens.colorNeutralForeground1} hint="Relationships of this record that have at least one record." />
                <Stat
                  value={blocking}
                  label="relationships block deleting it"
                  color={blocking ? tokens.colorPaletteRedForeground1 : tokens.colorNeutralForeground3}
                  hint="Relationships with 'Restrict' on delete that have records. After the merge they no longer block anything."
                />
              </div>
            )}
          </Card>

          {analysisError && (
            <MessageBar intent="error">
              <MessageBarBody>
                <MessageBarTitle>The analysis failed</MessageBarTitle>
                {analysisError}
              </MessageBarBody>
            </MessageBar>
          )}

          <Card className={s.card}>
            <TabList
              selectedValue={tab}
              onTabSelect={(_, d) => {
                setTab(d.value as any);
                if (d.value === "schema") loadSchema();
              }}
            >
              <Tab value="linked">What is linked to {name} {analysis ? `(${totalRecords.toLocaleString()})` : ""}</Tab>
              <Tab value="schema">All relationships of the table</Tab>
            </TabList>
            {tab === "linked" &&
              (!analysis ? (
                analysisError ? null : (
                  <Skeleton>
                    <SkeletonItem size={36} />
                    <SkeletonItem size={36} style={{ marginTop: 8 }} />
                    <SkeletonItem size={36} style={{ marginTop: 8 }} />
                  </Skeleton>
                )
              ) : rels.length === 0 ? (
                <EmptyState
                  icon={<CheckmarkCircleRegular />}
                  title="Nothing is linked to this record"
                  text="No other record points to it (with the current Filters). There is nothing to merge - it can be deactivated or deleted safely."
                />
              ) : (
                <Relationships
                  relationships={rels}
                  onOpen={(t, id) => call("openRecord", { table: t, id })}
                  onAnalyze={(t, id, n) => openRecord({ table: t, id, name: n })}
                />
              ))}
            {tab === "schema" &&
              (!schema ? (
                <Skeleton>
                  <SkeletonItem size={36} />
                  <SkeletonItem size={36} style={{ marginTop: 8 }} />
                </Skeleton>
              ) : (
                <>
                  <Caption1 className={s.muted}>Every relationship the table has (also the empty ones) and what it does when a record is deleted. No data is read.</Caption1>
                  <Table size="small">
                    <TableHeader>
                      <TableRow>
                        <TableHeaderCell>Relationship</TableHeaderCell>
                        <TableHeaderCell>Related table</TableHeaderCell>
                        <TableHeaderCell>Linked through</TableHeaderCell>
                        <TableHeaderCell style={{ width: 200 }}>If a record is deleted</TableHeaderCell>
                        <TableHeaderCell>Schema name</TableHeaderCell>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {schema.map((r) => (
                        <TableRow key={r.schemaName}>
                          <TableCell>
                            <TableCellLayout truncate>{r.label}</TableCellLayout>
                          </TableCell>
                          <TableCell>{r.tableLabel}</TableCell>
                          <TableCell>{r.kind === "NN" ? "many-to-many" : r.via}</TableCell>
                          <TableCell>
                            <DeleteBadge cascade={r.cascade} />
                          </TableCell>
                          <TableCell>
                            <span className={s.mono}>{r.schemaName}</span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </>
              ))}
          </Card>
        </>
      )}

      {analysis && candidates && (
        <MergeWizard
          open={!!candidates}
          record={analysis.record}
          candidates={candidates}
          environment={environment}
          parental={rels.filter((r) => r.cascade?.delete === "Cascade").map((r) => r.label)}
          onClose={(changed) => {
            setCandidates(null);
            if (changed && current) analyze(current);
          }}
        />
      )}
    </div>
  );
}
