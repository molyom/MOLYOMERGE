// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// What is linked to the record: one aligned row per relationship (bar = number of records), expandable to the records.

import * as React from "react";
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  Body1,
  Button,
  Caption1,
  makeStyles,
  SearchBox,
  shorthands,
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
import { LinkRegular, OpenRegular, TableRegular, TargetRegular } from "@fluentui/react-icons";
import type { Relationship } from "./types";
import { cascadeSentence, DeleteBadge } from "./parts";

// One grid for the header and every row, so names, bars, badges and counts line up exactly
const GRID = "24px minmax(0, 260px) minmax(80px, 1fr) 190px 72px";

const useStyles = makeStyles({
  toolbar: { display: "flex", alignItems: "center", columnGap: "12px", marginBottom: "8px", flexWrap: "wrap" },
  columns: {
    display: "grid",
    gridTemplateColumns: GRID,
    columnGap: "14px",
    // the accordion header has 12px padding left and an expand icon (~32px) on the right
    ...shorthands.padding("6px", "44px", "6px", "12px"),
    color: tokens.colorNeutralForeground3,
    ...shorthands.borderBottom("1px", "solid", tokens.colorNeutralStroke2),
  },
  header: { display: "grid", gridTemplateColumns: GRID, alignItems: "center", columnGap: "14px", width: "100%" },
  titleCol: { display: "flex", flexDirection: "column", minWidth: 0 },
  bar: { height: "10px", ...shorthands.borderRadius(tokens.borderRadiusCircular), backgroundColor: tokens.colorNeutralBackground5, minWidth: 0 },
  barFill: { height: "10px", ...shorthands.borderRadius(tokens.borderRadiusCircular), backgroundColor: tokens.colorBrandBackground },
  icon: { fontSize: "20px", display: "flex", color: tokens.colorBrandForeground1 },
  count: { textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: tokens.fontWeightSemibold, fontSize: tokens.fontSizeBase400 },
  panel: { ...shorthands.padding("4px", "8px", "16px", "48px") },
  explain: { color: tokens.colorNeutralForeground3, display: "block", marginBottom: "8px" },
  item: { ...shorthands.borderBottom("1px", "solid", tokens.colorNeutralStroke2) },
  headerButton: { width: "100%" },
});

export function Relationships({
  relationships,
  onOpen,
  onAnalyze,
}: {
  relationships: Relationship[];
  onOpen: (table: string, id: string) => void;
  onAnalyze: (table: string, id: string, name: string) => void;
}) {
  const s = useStyles();
  const [filter, setFilter] = React.useState("");
  const max = Math.max(1, ...relationships.map((r) => r.count));
  const visible = [...relationships]
    .sort((a, b) => b.count - a.count)
    .filter((r) => !filter || `${r.label} ${r.tableLabel} ${r.via} ${r.table}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div>
      <div className={s.toolbar}>
        <SearchBox placeholder="Filter…" value={filter} onChange={(_, d) => setFilter(d.value)} style={{ width: 260 }} />
        <Caption1>Click a row to see its records. These are the records that move to the master when you merge.</Caption1>
      </div>

      <div className={s.columns} aria-hidden>
        <span />
        <Caption1>Linked records</Caption1>
        <Caption1>Amount</Caption1>
        <Caption1>If this record is deleted</Caption1>
        <Caption1 style={{ textAlign: "right" }}>Records</Caption1>
      </div>

      <Accordion multiple collapsible>
        {visible.map((r) => (
          <AccordionItem key={r.key} value={r.key} className={s.item}>
            <AccordionHeader expandIconPosition="end" size="large" button={{ className: s.headerButton }}>
              <div className={s.header}>
                <span className={s.icon}>{r.kind === "NN" ? <LinkRegular /> : <TableRegular />}</span>
                <div className={s.titleCol}>
                  <Text weight="semibold" truncate wrap={false} title={r.label}>
                    {r.label}
                  </Text>
                  <Caption1 truncate wrap={false} title={`${r.tableLabel} · ${r.kind === "NN" ? "many-to-many" : `via ${r.via}`}`}>
                    {r.tableLabel} · {r.kind === "NN" ? "many-to-many" : `via ${r.via}`}
                  </Caption1>
                </div>
                <div className={s.bar}>
                  <div className={s.barFill} style={{ width: `${Math.max(2, (r.count * 100) / max)}%` }} />
                </div>
                <span>
                  <DeleteBadge cascade={r.cascade} />
                </span>
                <span className={s.count}>
                  {r.count.toLocaleString()}
                  {r.more ? "+" : ""}
                </span>
              </div>
            </AccordionHeader>
            <AccordionPanel>
              <div className={s.panel}>
                <Caption1 className={s.explain}>
                  {cascadeSentence(r.cascade)} Relationship <code>{r.schemaName}</code>.
                  {r.more ? " Only the first records are listed here; a merge always moves all of them." : ""}
                </Caption1>
                <Table size="small" aria-label={`${r.label} records`}>
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>Name</TableHeaderCell>
                      {r.columns.map((c) => (
                        <TableHeaderCell key={c.name}>{c.label}</TableHeaderCell>
                      ))}
                      <TableHeaderCell style={{ width: 200 }} />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {r.records.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell>
                          <TableCellLayout truncate>{row.name}</TableCellLayout>
                        </TableCell>
                        {r.columns.map((c) => (
                          <TableCell key={c.name}>
                            <TableCellLayout truncate>{row.values[c.name]}</TableCellLayout>
                          </TableCell>
                        ))}
                        <TableCell>
                          <Button size="small" appearance="subtle" icon={<OpenRegular />} onClick={() => onOpen(r.table, row.id)}>
                            Open
                          </Button>
                          <Button size="small" appearance="subtle" icon={<TargetRegular />} onClick={() => onAnalyze(r.table, row.id, row.name)}>
                            Analyze
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {r.records.length < r.count && (
                  <Body1 style={{ marginTop: 8, display: "block" }}>
                    Showing {r.records.length} of {r.count}
                    {r.more ? "+" : ""} records.
                  </Body1>
                )}
              </div>
            </AccordionPanel>
          </AccordionItem>
        ))}
      </Accordion>
    </div>
  );
}
