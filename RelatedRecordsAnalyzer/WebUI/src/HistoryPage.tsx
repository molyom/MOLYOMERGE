// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// History: every merge writes a log file. This page lists them, opens them, and deletes the ones you select.

import * as React from "react";
import {
  Badge,
  Body1,
  Button,
  Caption1,
  Card,
  Checkbox,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  makeStyles,
  mergeClasses,
  SearchBox,
  shorthands,
  Skeleton,
  SkeletonItem,
  Table,
  TableBody,
  TableCell,
  TableCellLayout,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Title3,
  tokens,
  ToggleButton,
} from "@fluentui/react-components";
import { ArrowClockwiseRegular, DeleteRegular, DocumentRegular, FolderOpenRegular, HistoryRegular } from "@fluentui/react-icons";
import { call } from "./bridge";
import type { HistoryEntry } from "./types";
import { EmptyState } from "./parts";

const useStyles = makeStyles({
  card: { ...shorthands.padding("20px", "22px"), rowGap: "14px" },
  row: { display: "flex", alignItems: "center", columnGap: "10px", flexWrap: "wrap" },
  muted: { color: tokens.colorNeutralForeground3 },
  mono: { fontFamily: tokens.fontFamilyMonospace, fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  selected: { backgroundColor: tokens.colorBrandBackground2 },
  danger: {
    color: tokens.colorPaletteRedForeground1,
    ":hover": { color: tokens.colorPaletteRedForeground1 },
  },
});

export function HistoryPage({ toast }: { toast: (title: string, intent?: "success" | "error" | "info" | "warning") => void }) {
  const s = useStyles();
  const [items, setItems] = React.useState<HistoryEntry[] | null>(null);
  const [kind, setKind] = React.useState<"all" | "single" | "bulk">("all");
  const [text, setText] = React.useState("");
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  const load = async () => {
    setItems(null);
    setSelected(new Set());
    try {
      setItems(await call<HistoryEntry[]>("history"));
    } catch (e: any) {
      toast(e.message, "error");
      setItems([]);
    }
  };

  React.useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = (items ?? []).filter(
    (i) => (kind === "all" || i.kind === kind) && (!text || `${i.name} ${i.table} ${i.environment}`.toLowerCase().includes(text.toLowerCase()))
  );
  // Only rows that are visible with the current filter can be deleted
  const selectedShown = shown.filter((i) => selected.has(i.path));
  const allShownSelected = shown.length > 0 && selectedShown.length === shown.length;

  const toggle = (path: string, on: boolean) => {
    const next = new Set(selected);
    on ? next.add(path) : next.delete(path);
    setSelected(next);
  };

  const deleteSelected = async () => {
    setDeleting(true);
    try {
      const result = await call<{ deleted: number; failed: string[] }>("deleteHistory", { paths: selectedShown.map((i) => i.path) });
      toast(
        result.failed.length
          ? `${result.deleted} deleted, ${result.failed.length} could not be deleted: ${result.failed.join(", ")}`
          : `${result.deleted} log${result.deleted === 1 ? "" : "s"} deleted`,
        result.failed.length ? "warning" : "success"
      );
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setDeleting(false);
      setConfirmOpen(false);
      load();
    }
  };

  return (
    <Card className={s.card}>
      <div className={s.row}>
        <HistoryRegular style={{ fontSize: 28, color: tokens.colorBrandForeground1 }} />
        <div>
          <Title3 block>Merge history</Title3>
          <Body1 className={s.muted}>Every merge writes a log with each changed record. Open a log to see exactly what was moved, or delete the logs you no longer need.</Body1>
        </div>
        <span style={{ flexGrow: 1 }} />
        <Button icon={<ArrowClockwiseRegular />} onClick={load}>
          Refresh
        </Button>
      </div>
      <div className={s.row}>
        <SearchBox placeholder="Filter by table, environment or file…" value={text} onChange={(_, d) => setText(d.value)} style={{ width: 320 }} />
        {(["all", "single", "bulk"] as const).map((k) => (
          <ToggleButton key={k} checked={kind === k} onClick={() => setKind(k)} shape="circular" size="small">
            {k === "all" ? "All" : k === "single" ? "Single merges" : "Bulk merges"}
          </ToggleButton>
        ))}
        <span style={{ flexGrow: 1 }} />
        <Button
          icon={<DeleteRegular />}
          className={mergeClasses(selectedShown.length > 0 && s.danger)}
          disabled={selectedShown.length === 0}
          onClick={() => setConfirmOpen(true)}
        >
          Delete selected{selectedShown.length ? ` (${selectedShown.length})` : ""}
        </Button>
      </div>
      {!items ? (
        <Skeleton>
          <SkeletonItem size={32} />
          <SkeletonItem size={32} style={{ marginTop: 8 }} />
        </Skeleton>
      ) : shown.length === 0 ? (
        <EmptyState icon={<HistoryRegular />} title="No merges yet" text="When you merge records, the log of every merge appears here." />
      ) : (
        <Table size="small">
          <TableHeader>
            <TableRow>
              <TableHeaderCell style={{ width: 44 }}>
                <Checkbox
                  aria-label="Select all"
                  checked={allShownSelected ? true : selectedShown.length > 0 ? "mixed" : false}
                  onChange={(_, d) => {
                    const next = new Set(selected);
                    shown.forEach((i) => (d.checked ? next.add(i.path) : next.delete(i.path)));
                    setSelected(next);
                  }}
                />
              </TableHeaderCell>
              <TableHeaderCell style={{ width: 150 }}>Date</TableHeaderCell>
              <TableHeaderCell style={{ width: 90 }}>Type</TableHeaderCell>
              <TableHeaderCell style={{ width: 160 }}>Table</TableHeaderCell>
              <TableHeaderCell>Environment</TableHeaderCell>
              <TableHeaderCell style={{ width: 110 }}>Changes</TableHeaderCell>
              <TableHeaderCell style={{ width: 210 }} />
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((i) => (
              <TableRow key={i.path} className={mergeClasses(selected.has(i.path) && s.selected)}>
                <TableCell>
                  <Checkbox aria-label={`Select ${i.name}`} checked={selected.has(i.path)} onChange={(_, d) => toggle(i.path, !!d.checked)} />
                </TableCell>
                <TableCell>{i.date}</TableCell>
                <TableCell>
                  <Badge appearance="tint" color={i.kind === "bulk" ? "brand" : "informative"}>
                    {i.kind === "bulk" ? "Bulk" : "Single"}
                  </Badge>
                </TableCell>
                <TableCell>
                  <span className={s.mono}>{i.table}</span>
                </TableCell>
                <TableCell>
                  <TableCellLayout truncate>{i.environment ?? ""}</TableCellLayout>
                </TableCell>
                <TableCell>
                  {i.changes >= 399 ? "400+" : i.changes} <Caption1 className={s.muted}>rows</Caption1>
                </TableCell>
                <TableCell>
                  <Button size="small" appearance="subtle" icon={<DocumentRegular />} onClick={() => call("openLog", { path: i.path })}>
                    Open log
                  </Button>
                  <Button size="small" appearance="subtle" icon={<FolderOpenRegular />} onClick={() => call("openLogFolder", { path: i.path })}>
                    Folder
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Dialog open={confirmOpen} onOpenChange={(_, d) => !deleting && setConfirmOpen(d.open)}>
        <DialogSurface style={{ maxWidth: 500 }}>
          <DialogBody>
            <DialogTitle>
              Delete {selectedShown.length} log{selectedShown.length === 1 ? "" : "s"}?
            </DialogTitle>
            <DialogContent style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <Body1>
                The selected log file{selectedShown.length === 1 ? " is" : "s are"} removed from your computer. The merged records in Dynamics are <b>not</b> changed.
              </Body1>
              <Caption1 className={s.muted}>The log is the only list of what each merge changed. Keep it if you might need to check or undo a merge later.</Caption1>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setConfirmOpen(false)} disabled={deleting}>
                Cancel
              </Button>
              <Button appearance="primary" icon={<DeleteRegular />} onClick={deleteSelected} disabled={deleting}>
                {deleting ? "Deleting…" : "Delete"}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </Card>
  );
}
