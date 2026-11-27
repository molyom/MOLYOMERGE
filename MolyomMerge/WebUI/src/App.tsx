// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// Application shell: app bar with the working table, navigation (single merge, bulk merge, history), dialogs.

import * as React from "react";
import {
  Avatar,
  Badge,
  Body1,
  Button,
  Caption1,
  Combobox,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  FluentProvider,
  Hamburger,
  Link,
  makeStyles,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
  NavDivider,
  NavDrawer,
  NavDrawerBody,
  NavItem,
  NavSectionHeader,
  Option,
  OptionGroup,
  mergeClasses,
  shorthands,
  Subtitle1,
  Subtitle2,
  Toast,
  Toaster,
  ToastTitle,
  tokens,
  Tooltip,
  useId,
  useToastController,
  webDarkTheme,
  webLightTheme,
} from "@fluentui/react-components";
import {
  DocumentTableRegular,
  FilterRegular,
  HistoryRegular,
  InfoRegular,
  ChatRegular,
  PersonRegular,
  PlugConnectedRegular,
  PlugDisconnectedRegular,
  TableRegular,
  TargetRegular,
  WeatherMoonRegular,
  WeatherSunnyRegular,
  SparkleRegular,
} from "@fluentui/react-icons";
import { call, isDemo, on } from "./bridge";
import type { AppContext, Options, Progress, TableInfo } from "./types";
import { ProgressCard } from "./parts";
import { OptionsDrawer } from "./OptionsDrawer";
import { SinglePage } from "./SinglePage";
import { BulkPage } from "./BulkPage";
import { HistoryPage } from "./HistoryPage";
import { Logo } from "./Logo";

type Page = "single" | "bulk" | "history";

const useStyles = makeStyles({
  root: { height: "100vh", display: "flex", flexDirection: "column", backgroundColor: tokens.colorNeutralBackground2 },
  appBar: {
    display: "flex",
    alignItems: "center",
    columnGap: "12px",
    ...shorthands.padding("8px", "16px", "8px", "8px"),
    backgroundColor: tokens.colorNeutralBackground1,
    ...shorthands.borderBottom("1px", "solid", tokens.colorNeutralStroke2),
    boxShadow: tokens.shadow2,
    zIndex: 2,
  },
  brand: { display: "flex", flexDirection: "column", lineHeight: 1.1, marginRight: "12px" },
  tablePicker: { display: "flex", alignItems: "center", columnGap: "8px" },
  // Table list: wide, two clean lines per table, never wrapping
  tableList: { width: "440px", maxHeight: "60vh" },
  tableOption: { alignItems: "center" },
  tableOptionText: { display: "flex", flexDirection: "column", minWidth: 0, lineHeight: "18px" },
  ellipsis: { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "block" },
  logical: { color: tokens.colorNeutralForeground3, fontFamily: tokens.fontFamilyMonospace, fontSize: tokens.fontSizeBase100 },
  spacer: { flexGrow: 1 },
  body: { flexGrow: 1, display: "flex", minHeight: 0 },
  nav: { height: "100%" },
  content: { flexGrow: 1, overflowY: "auto" },
  main: {
    width: "100%",
    maxWidth: "1320px",
    marginLeft: "auto",
    marginRight: "auto",
    ...shorthands.padding("20px", "24px", "32px"),
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    rowGap: "18px",
  },
  footer: { textAlign: "center", color: tokens.colorNeutralForeground3, ...shorthands.padding("8px") },
});

const defaultOptions: Options = {
  activities: true, bpf: false, privateTables: false, notAdvancedFind: false, hidden: true, onlyData: true, regarding: true, manyToMany: false,
  userOwned: true, userCreated: true, userModified: true, userOnBehalf: false,
  assign: ["Cascade", "Active", "UserOwned", "NoCascade"], share: ["Cascade", "Active", "UserOwned", "NoCascade"], delete: ["Cascade", "RemoveLink", "Restrict", "NoCascade"],
};

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* ignore */
    }
  },
};

export function App() {
  const s = useStyles();
  const toasterId = useId("toaster");
  const { dispatchToast } = useToastController(toasterId);
  const [dark, setDark] = React.useState(() => store.get("mm-theme") === "dark");
  const [navOpen, setNavOpen] = React.useState(true);
  const [page, setPage] = React.useState<Page>("single");
  const [ctx, setCtx] = React.useState<AppContext | null>(null);
  const [tables, setTables] = React.useState<TableInfo[]>([]);
  const [table, setTable] = React.useState<TableInfo | null>(null);
  const [tableQuery, setTableQuery] = React.useState("");
  const [options, setOptions] = React.useState<Options>(defaultOptions);
  const [optionsOpen, setOptionsOpen] = React.useState(false);
  const [aboutOpen, setAboutOpen] = React.useState(false);
  const [progress, setProgress] = React.useState<Progress | null>(null);
  const [openRequest, setOpenRequest] = React.useState<{ table: string; id: string; name: string } | null>(null);

  const toast = React.useCallback(
    (title: string, intent: "success" | "error" | "info" | "warning" = "info") =>
      dispatchToast(
        <Toast>
          <ToastTitle>{title}</ToastTitle>
        </Toast>,
        { intent, timeout: intent === "error" ? 8000 : 4000 }
      ),
    [dispatchToast]
  );

  const chooseTable = (t: TableInfo | null) => {
    setTable(t);
    setTableQuery(t?.displayName ?? "");
    if (t) store.set("mm-table", t.logicalName);
  };

  const loadTables = async () => {
    try {
      const list = await call<TableInfo[]>("listTables");
      setTables(list);
      setOptions(await call<Options>("getOptions"));
      const last = list.find((t) => t.logicalName === store.get("mm-table"));
      if (last) chooseTable(last);
      return list;
    } catch (e: any) {
      toast(e.message, "error");
      return [];
    }
  };

  React.useEffect(() => {
    const offs = [
      // Single-record operations show their progress here; merge / bulk / validate show it in their own page
      on("progress", (p: Progress) => ["analyze", "prepare", "deactivate"].includes(p.op) && setProgress(p)),
      on("progressEnd", (p: { op: string }) => ["analyze", "prepare", "deactivate"].includes(p.op) && setProgress(null)),
      on("connection", async (c: AppContext) => {
        setCtx(c);
        if (c.connected) await loadTables();
      }),
      on("analyzeRecord", (r: { table: string; id: string; name: string }) => {
        setPage("single");
        setOpenRequest({ ...r });
      }),
      on("showAbout", () => setAboutOpen(true)),
    ];
    call<AppContext>("getContext").then(async (c) => {
      setCtx(c);
      const list = c.connected ? await loadTables() : [];
      // Design preview only: jump to a screen, e.g. index.html#record, #wizard, #bulk, #bulk-check, #bulk-run, #history, #dark
      if (isDemo && location.hash) {
        const h = location.hash;
        if (h.includes("dark")) setDark(true);
        if (h.includes("filters")) setOptionsOpen(true);
        const sector = list.find((t) => t.logicalName === "new_sector") ?? null;
        if (h.includes("bulk") || h.includes("record") || h.includes("wizard")) chooseTable(sector);
        if (h.includes("bulk")) setPage("bulk");
        if (h.includes("history")) setPage("history");
        if (h.includes("record") || h.includes("wizard")) setOpenRequest({ table: "new_sector", id: "6f1c2a3e-1b2c-4d5e-8f90-1a2b3c4d5e6f", name: "Financial Services" });
      }
    });
    return () => offs.forEach((off) => off());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => store.set("mm-theme", dark ? "dark" : "light"), [dark]);

  const applyOptions = async (o: Options) => {
    setOptions(o);
    setOptionsOpen(false);
    await call("saveOptions", { options: o });
    toast("Filters saved", "success");
  };

  const filteredTables = tables.filter((t) => !tableQuery || t.displayName === tableQuery || `${t.displayName} ${t.logicalName}`.toLowerCase().includes(tableQuery.toLowerCase())).sort((a, b) => a.displayName.localeCompare(b.displayName)).slice(0, 300);
  const environment = ctx?.environment ?? "the connected environment";

  return (
    <FluentProvider theme={dark ? webDarkTheme : webLightTheme}>
      <div className={s.root}>
        <Toaster toasterId={toasterId} position="top-end" />

        {/* ---------- app bar ---------- */}
        <header className={s.appBar}>
          <Tooltip content={navOpen ? "Hide navigation" : "Show navigation"} relationship="label">
            <Hamburger onClick={() => setNavOpen(!navOpen)} />
          </Tooltip>
          <Logo size={32} />
          <div className={s.brand}>
            <Subtitle1>Molyom Merge</Subtitle1>
            <Caption1>Merge any record</Caption1>
          </div>
          <div className={s.tablePicker}>
            <TableRegular style={{ fontSize: 20, color: tokens.colorBrandForeground1 }} />
            <Combobox
              aria-label="Working table"
              placeholder={ctx?.connected ? "Choose the table to work with…" : "Connect first"}
              disabled={!ctx?.connected}
              value={tableQuery}
              selectedOptions={table ? [table.logicalName] : []}
              onChange={(e) => setTableQuery((e.target as HTMLInputElement).value)}
              onOptionSelect={(_, d) => chooseTable(tables.find((x) => x.logicalName === d.optionValue) ?? null)}
              onBlur={() => setTableQuery(table?.displayName ?? "")}
              style={{ minWidth: 320 }}
              listbox={{ className: s.tableList }}
              positioning="below-start"
              open={isDemo && location.hash.includes("tables") ? true : undefined}
            >
              {[
                { label: "Custom tables", list: filteredTables.filter((t) => t.isCustom) },
                { label: "Standard tables", list: filteredTables.filter((t) => !t.isCustom) },
              ]
                .filter((g) => g.list.length > 0)
                .map((g) => (
                  <OptionGroup key={g.label} label={`${g.label} (${g.list.length})`}>
                    {g.list.map((t) => (
                      <Option key={t.logicalName} value={t.logicalName} text={t.displayName} className={s.tableOption}>
                        <span className={s.tableOptionText}>
                          <span className={s.ellipsis}>{t.displayName}</span>
                          <Caption1 className={mergeClasses(s.ellipsis, s.logical)}>{t.logicalName}</Caption1>
                        </span>
                      </Option>
                    ))}
                  </OptionGroup>
                ))}
              {filteredTables.length === 0 && (
                <Option value="" text="" disabled>
                  No table matches "{tableQuery}"
                </Option>
              )}
            </Combobox>
            {table && !table.nativeMerge && (
              <Tooltip content={`Dynamics can't merge ${table.displayName} records - Molyom Merge can.`} relationship="description">
                <Badge appearance="tint" color="brand" icon={<SparkleRegular />}>
                  Not mergeable in Dynamics
                </Badge>
              </Tooltip>
            )}
          </div>
          <span className={s.spacer} />
          {ctx &&
            (ctx.connected ? (
              <Badge appearance="tint" color="success" icon={<PlugConnectedRegular />} size="large">
                {ctx.environment}
              </Badge>
            ) : (
              <Badge appearance="tint" color="warning" icon={<PlugDisconnectedRegular />} size="large">
                Not connected
              </Badge>
            ))}
          {isDemo && (
            <Badge appearance="outline" color="informative">
              Design preview
            </Badge>
          )}
          <Tooltip content={dark ? "Light theme" : "Dark theme"} relationship="label">
            <Button appearance="subtle" icon={dark ? <WeatherSunnyRegular /> : <WeatherMoonRegular />} onClick={() => setDark(!dark)} />
          </Tooltip>
          <Tooltip content="Questions or ideas? Send Moly Omidvar a message on LinkedIn" relationship="label">
            <Button appearance="subtle" icon={<ChatRegular />} onClick={() => call("support")}>
              Support
            </Button>
          </Tooltip>
          <Tooltip content="Moly Omidvar on LinkedIn" relationship="label">
            <Button appearance="transparent" onClick={() => call("openUrl", { url: ctx?.author.linkedin })} style={{ minWidth: 0, padding: 0 }}>
              <Avatar name="Moly Omidvar" color="brand" size={32} />
            </Button>
          </Tooltip>
        </header>

        <div className={s.body}>
          {/* ---------- navigation ---------- */}
          <NavDrawer
            className={s.nav}
            type="inline"
            open={navOpen}
            size="small"
            selectedValue={page}
            onNavItemSelect={(_, d) => {
              const v = d.value as string;
              if (v === "filters") setOptionsOpen(true);
              else if (v === "about") setAboutOpen(true);
              else setPage(v as Page);
            }}
          >
            <NavDrawerBody>
              <NavSectionHeader>Merge</NavSectionHeader>
              <NavItem value="single" icon={<TargetRegular />}>
                Single merge
              </NavItem>
              <NavItem value="bulk" icon={<DocumentTableRegular />}>
                Bulk merge (Excel)
              </NavItem>
              <NavSectionHeader>Logs</NavSectionHeader>
              <NavItem value="history" icon={<HistoryRegular />}>
                History
              </NavItem>
              <NavDivider />
              <NavItem value="filters" icon={<FilterRegular />}>
                Filters
              </NavItem>
              <NavItem value="about" icon={<InfoRegular />}>
                About
              </NavItem>
            </NavDrawerBody>
          </NavDrawer>

          {/* ---------- page ---------- */}
          <div className={s.content}>
            <main className={s.main}>
              {ctx && !ctx.connected && (
                <MessageBar intent="warning">
                  <MessageBarBody>
                    <MessageBarTitle>Not connected</MessageBarTitle>
                    Connect to a Dataverse environment to start.
                  </MessageBarBody>
                  <MessageBarActions>
                    <Button appearance="primary" icon={<PlugConnectedRegular />} onClick={() => call("connect")}>
                      Connect
                    </Button>
                  </MessageBarActions>
                </MessageBar>
              )}
              {ctx?.connected && !table && (
                <MessageBar intent="info">
                  <MessageBarBody>
                    <MessageBarTitle>Start by choosing a table</MessageBarTitle>
                    Pick the table of the records you want to merge in the top bar - for example Account or your own table like Sector. Both single and bulk merge use it.
                  </MessageBarBody>
                </MessageBar>
              )}
              {progress && page === "single" && <ProgressCard progress={progress} onStop={progress.op === "analyze" ? () => call("cancel") : undefined} />}

              <div style={{ display: page === "single" ? "contents" : "none" }}>
                <SinglePage table={table} options={options} environment={environment} busy={!!progress} toast={toast} openRequest={openRequest} />
              </div>
              {/* Kept mounted, so a running bulk merge keeps its progress when you look at another page */}
              <div style={{ display: page === "bulk" ? "contents" : "none" }}>
                <BulkPage table={table} environment={environment} toast={toast} />
              </div>
              {page === "history" && <HistoryPage toast={toast} />}

              <Caption1 className={s.footer}>
                Molyom Merge {ctx?.version} · made by <Link onClick={() => call("openUrl", { url: ctx?.author.linkedin })}>Moly Omidvar</Link> · support:{" "}
                <Link onClick={() => call("support")}>send a message on LinkedIn</Link>
              </Caption1>
            </main>
          </div>
        </div>

        <OptionsDrawer open={optionsOpen} options={options} isUser={table?.logicalName === "systemuser"} onClose={() => setOptionsOpen(false)} onApply={applyOptions} />

        <Dialog open={aboutOpen} onOpenChange={(_, d) => setAboutOpen(d.open)}>
          <DialogSurface style={{ maxWidth: 540 }}>
            <DialogBody>
              <DialogTitle>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
                  <Logo size={40} /> Molyom Merge
                </span>
              </DialogTitle>
              <DialogContent style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <Body1>Version {ctx?.version}</Body1>
                <Body1>
                  Merge duplicate records of any Dataverse table - one by one or in bulk from an Excel file - also for custom tables the standard merge can't handle,
                  and see every relationship of a record.
                </Body1>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Avatar name="Moly Omidvar" color="brand" />
                  <div>
                    <Subtitle2 block>Moly Omidvar</Subtitle2>
                    <Link onClick={() => call("support")}>
                      <PersonRegular /> LinkedIn
                    </Link>
                    <Caption1 block>For support, questions or ideas, send a message on LinkedIn.</Caption1>
                  </div>
                </div>
                <Caption1>
                  Free software under the GNU General Public License v3.0. Based on "Related Records Analyzer" by Jonas Rapp, modified and extended by Moly Omidvar.
                </Caption1>
              </DialogContent>
              <DialogActions>
                <Button appearance="primary" onClick={() => setAboutOpen(false)}>
                  Close
                </Button>
              </DialogActions>
            </DialogBody>
          </DialogSurface>
        </Dialog>
      </div>
    </FluentProvider>
  );
}
