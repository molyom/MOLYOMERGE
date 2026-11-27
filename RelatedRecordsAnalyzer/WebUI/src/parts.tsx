// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// Shared building blocks: progress card, KPI cards, cascade badges, empty states.

import * as React from "react";
import {
  Badge,
  Body1,
  Button,
  Caption1,
  Card,
  CounterBadge,
  makeStyles,
  ProgressBar,
  shorthands,
  Spinner,
  Subtitle1,
  Text,
  tokens,
  Tooltip,
} from "@fluentui/react-components";
import { CheckmarkRegular, DismissRegular } from "@fluentui/react-icons";
import { InfoLabel, mergeClasses, MessageBar, MessageBarBody, MessageBarTitle, Switch } from "@fluentui/react-components";
import type { CascadeConfig, Counter, Progress, Tone } from "./types";

const useStyles = makeStyles({
  // Fixed layout: nothing moves while the texts and numbers change
  progressCard: {
    ...shorthands.padding("16px", "20px"),
    display: "flex",
    flexDirection: "column",
    rowGap: "10px",
    ...shorthands.borderLeft("4px", "solid", tokens.colorBrandBackground),
  },
  progressHead: { display: "grid", gridTemplateColumns: "32px minmax(0, 1fr) 64px 104px", alignItems: "center", columnGap: "12px" },
  progressTitle: { minWidth: 0, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" },
  elapsed: { fontFamily: tokens.fontFamilyMonospace, color: tokens.colorNeutralForeground3, textAlign: "right", fontVariantNumeric: "tabular-nums" },
  stop: { width: "104px", minWidth: "104px" },
  detail: { color: tokens.colorNeutralForeground2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0, display: "block" },
  percent: { fontVariantNumeric: "tabular-nums", color: tokens.colorNeutralForeground3, width: "44px", textAlign: "right" },
  barRow: { display: "grid", gridTemplateColumns: "minmax(0, 1fr) 44px", alignItems: "center", columnGap: "12px" },
  counters: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", columnGap: "8px", rowGap: "6px" },
  counter: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    ...shorthands.padding("6px", "10px"),
    ...shorthands.borderRadius(tokens.borderRadiusMedium),
    fontVariantNumeric: "tabular-nums",
  },
  help: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
    ...shorthands.gap("12px"),
  },
  helpItem: { display: "flex", columnGap: "10px", alignItems: "flex-start" },
  helpNo: {
    width: "24px",
    height: "24px",
    flexShrink: 0,
    ...shorthands.borderRadius("50%"),
    backgroundColor: tokens.colorBrandBackground2,
    color: tokens.colorBrandForeground1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: tokens.fontWeightSemibold,
    fontSize: tokens.fontSizeBase200,
  },
  kpiRow: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", ...shorthands.gap("12px") },
  kpi: { ...shorthands.padding("14px", "18px"), position: "relative", overflow: "hidden" },
  kpiValue: { fontSize: "34px", lineHeight: "40px", fontWeight: tokens.fontWeightSemibold },
  kpiIcon: { position: "absolute", right: "14px", top: "14px", fontSize: "26px", opacity: 0.55 },
  empty: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    textAlign: "center",
    rowGap: "8px",
    ...shorthands.padding("40px", "24px"),
    color: tokens.colorNeutralForeground2,
  },
  emptyIcon: { fontSize: "48px", color: tokens.colorBrandForeground1 },
  stepper: { display: "flex", alignItems: "center", columnGap: "10px" },
  step: { display: "flex", alignItems: "center", columnGap: "8px", whiteSpace: "nowrap" },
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
    flexShrink: 0,
  },
  bubbleActive: { backgroundColor: tokens.colorBrandBackground, color: tokens.colorNeutralForegroundOnBrand, ...shorthands.borderColor(tokens.colorBrandBackground) },
  bubbleDone: { backgroundColor: tokens.colorPaletteGreenBackground3, color: tokens.colorNeutralForegroundOnBrand, ...shorthands.borderColor(tokens.colorPaletteGreenBackground3) },
  line: { flexGrow: 1, height: "2px", backgroundColor: tokens.colorNeutralStroke2, minWidth: "24px" },
});

const toneColor: Record<Tone, string> = {
  brand: tokens.colorBrandForeground1,
  success: tokens.colorPaletteGreenForeground1,
  danger: tokens.colorPaletteRedForeground1,
  warning: tokens.colorPaletteDarkOrangeForeground1,
  informative: tokens.colorNeutralForeground2,
};

const badgeColor: Record<Tone, "brand" | "success" | "danger" | "warning" | "informative"> = {
  brand: "brand",
  success: "success",
  danger: "danger",
  warning: "warning",
  informative: "informative",
};

export function useElapsed(running: boolean) {
  const [start, setStart] = React.useState<number>(0);
  const [now, setNow] = React.useState<number>(0);
  React.useEffect(() => {
    if (!running) return;
    const s = Date.now();
    setStart(s);
    setNow(s);
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [running]);
  const sec = Math.max(0, Math.floor((now - start) / 1000));
  return `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
}

const toneBack: Record<Tone, string> = {
  brand: tokens.colorBrandBackground2,
  success: tokens.colorPaletteGreenBackground1,
  danger: tokens.colorPaletteRedBackground1,
  warning: tokens.colorPaletteDarkOrangeBackground1,
  informative: tokens.colorNeutralBackground3,
};

/** Live counters in fixed-size tiles (numbers use fixed-width digits, so nothing jumps). */
export function CounterChips({ counters }: { counters: Counter[] }) {
  const s = useStyles();
  return (
    <div className={s.counters}>
      {counters.map((c) => (
        <div key={c.label} className={s.counter} style={{ backgroundColor: toneBack[c.tone], color: toneColor[c.tone] }}>
          <Caption1>{c.label}</Caption1>
          <Text weight="semibold">{c.value.toLocaleString()}</Text>
        </div>
      ))}
    </div>
  );
}

/** "How it works" in numbered steps - shown at the top of a page so the flow is clear. */
export function HowItWorks({ steps }: { steps: { title: string; text: string }[] }) {
  const s = useStyles();
  return (
    <div className={s.help}>
      {steps.map((st, i) => (
        <div key={i} className={s.helpItem}>
          <span className={s.helpNo}>{i + 1}</span>
          <div>
            <Text weight="semibold" block>
              {st.title}
            </Text>
            <Caption1>{st.text}</Caption1>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Live status of a running operation: what is happening now, how far, live counters, elapsed time, stop. */
export function ProgressCard({ progress, onStop, hint }: { progress: Progress; onStop?: () => void; hint?: string }) {
  const s = useStyles();
  const elapsed = useElapsed(true);
  return (
    <Card className={s.progressCard} appearance="filled-alternative">
      <div className={s.progressHead}>
        <Spinner size="small" />
        <Subtitle1 className={s.progressTitle} title={progress.title}>
          {progress.title}
        </Subtitle1>
        <Text className={s.elapsed}>{elapsed}</Text>
        {onStop ? (
          <Button className={s.stop} icon={<DismissRegular />} onClick={onStop}>
            Stop
          </Button>
        ) : (
          <span />
        )}
      </div>
      <Body1 className={s.detail} title={progress.detail}>
        {progress.detail}
      </Body1>
      <div className={s.barRow}>
        <ProgressBar thickness="large" shape="rounded" value={progress.percent < 0 ? undefined : progress.percent / 100} />
        <Caption1 className={s.percent}>{progress.percent >= 0 ? `${progress.percent}%` : ""}</Caption1>
      </div>
      {progress.counters.length > 0 && <CounterChips counters={progress.counters} />}
      {hint && <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{hint}</Caption1>}
    </Card>
  );
}

export function KpiCard({ value, label, tone, icon, hint }: { value: number; label: string; tone: Tone; icon: JSX.Element; hint: string }) {
  const s = useStyles();
  return (
    <Tooltip content={hint} relationship="description">
      <Card className={s.kpi} style={{ borderTop: `3px solid ${toneColor[tone]}` }}>
        <span className={s.kpiIcon} style={{ color: toneColor[tone] }}>
          {icon}
        </span>
        <span className={s.kpiValue} style={{ color: toneColor[tone] }}>
          {value.toLocaleString()}
        </span>
        <Caption1>{label}</Caption1>
      </Card>
    </Tooltip>
  );
}

export function KpiRow({ children }: { children: React.ReactNode }) {
  const s = useStyles();
  return <div className={s.kpiRow}>{children}</div>;
}

const deleteInfo: Record<string, { text: string; color: "danger" | "warning" | "brand" | "informative"; hint: string }> = {
  Restrict: { text: "Blocks delete", color: "danger", hint: "Restrict: the record can't be deleted while these records exist." },
  RemoveLink: { text: "Link cleared on delete", color: "warning", hint: "Remove link: these records stay, but their link is cleared if the record is deleted." },
  Cascade: { text: "Deleted too", color: "brand", hint: "Cascade: these records are deleted together with the record." },
  NoCascade: { text: "No effect on delete", color: "informative", hint: "No cascade: nothing happens to these records." },
};

const followInfo: Record<string, string> = {
  Cascade: "follow",
  Active: "follow (active only)",
  UserOwned: "follow (same owner only)",
  NoCascade: "stay",
};

export function DeleteBadge({ cascade }: { cascade?: CascadeConfig }) {
  if (!cascade) {
    return (
      <Badge appearance="outline" color="informative">
        Many-to-many
      </Badge>
    );
  }
  const info = deleteInfo[cascade.delete] ?? deleteInfo.NoCascade;
  return (
    <Tooltip content={info.hint} relationship="description">
      <Badge appearance="tint" color={info.color}>
        {info.text}
      </Badge>
    </Tooltip>
  );
}

export function cascadeSentence(c?: CascadeConfig) {
  if (!c) return "Linked through a many-to-many relationship.";
  return `When the record is assigned these records ${followInfo[c.assign] ?? c.assign}; when shared they ${followInfo[c.share] ?? c.share}; on delete: ${(deleteInfo[c.delete] ?? deleteInfo.NoCascade).hint}`;
}

export function CountBadge({ count, more }: { count: number; more?: boolean }) {
  return <CounterBadge count={count} overflowCount={99999} appearance="filled" color="brand" aria-label={`${count}${more ? "+" : ""} records`} />;
}

export function EmptyState({ icon, title, text, action }: { icon: JSX.Element; title: string; text: string; action?: React.ReactNode }) {
  const s = useStyles();
  return (
    <div className={s.empty}>
      <span className={s.emptyIcon}>{icon}</span>
      <Subtitle1>{title}</Subtitle1>
      <Body1>{text}</Body1>
      {action}
    </div>
  );
}

/** Horizontal step indicator: done steps get a check mark, the current step is highlighted. */
export function Stepper({ steps, current, done }: { steps: string[]; current: number; done?: boolean }) {
  const s = useStyles();
  return (
    <div className={s.stepper}>
      {steps.map((label, i) => {
        const finished = i < current || (done && i === steps.length - 1);
        return (
          <React.Fragment key={label}>
            <div className={s.step}>
              <span className={mergeClasses(s.bubble, i === current && !finished && s.bubbleActive, finished && s.bubbleDone)}>{finished ? <CheckmarkRegular /> : i + 1}</span>
              <Text weight={i === current ? "semibold" : "regular"}>{label}</Text>
            </div>
            {i < steps.length - 1 && <span className={s.line} />}
          </React.Fragment>
        );
      })}
    </div>
  );
}

/** What to do with records the master already has (both on by default). Used by single and bulk merge. */
export function DuplicateOptions({
  skipDuplicates,
  recreateAddresses,
  onSkipDuplicates,
  onRecreateAddresses,
}: {
  skipDuplicates: boolean;
  recreateAddresses: boolean;
  onSkipDuplicates: (v: boolean) => void;
  onRecreateAddresses: (v: boolean) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <Switch
        checked={skipDuplicates}
        onChange={(_, d) => onSkipDuplicates(d.checked)}
        label={
          <InfoLabel info="Some tables don't allow two identical records under the same parent (a unique or alternate key). If the master already has that record, it stays on the duplicate and is listed as a note - it is not an error and doesn't block deactivating the duplicate.">
            If the master already has the same record, skip it (no error)
          </InfoLabel>
        }
      />
      <Switch
        checked={recreateAddresses}
        onChange={(_, d) => onRecreateAddresses(d.checked)}
        label={
          <InfoLabel info="Extra addresses (More Addresses) are numbered per account/contact. If the master already uses the same number, the address is copied to the master with the next free number and removed from the duplicate. The built-in Address 1-3 are never moved.">
            Extra addresses: copy them to the master with a new number when needed
          </InfoLabel>
        }
      />
    </div>
  );
}

/** Tables Dynamics can merge itself (MergeRequest). */
export const NATIVE_MERGE_TABLES = ["account", "contact", "lead", "incident"];

/** How the records are merged: Dynamics' own merge (when available) and filling empty fields of the master. */
export function MergeMethodOptions({
  tableLabel,
  nativeAvailable,
  useNative,
  onUseNative,
  fillEmpty,
  onFillEmpty,
}: {
  tableLabel: string;
  nativeAvailable: boolean;
  useNative: boolean;
  onUseNative: (v: boolean) => void;
  fillEmpty: boolean;
  onFillEmpty: (v: boolean) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      {nativeAvailable && (
        <Switch
          checked={useNative}
          onChange={(_, d) => onUseNative(d.checked)}
          label={
            <InfoLabel
              info={`Dynamics can merge ${tableLabel} records itself. Its merge moves every related record - also e-mail senders/recipients and meeting attendees of closed activities, which can't be changed otherwise - marks the duplicate as "merged" with a link to the master, and deactivates it.`}
            >
              Use the Dynamics merge for {tableLabel} (recommended)
            </InfoLabel>
          }
        />
      )}
      <Switch
        checked={fillEmpty}
        onChange={(_, d) => onFillEmpty(d.checked)}
        label={
          <InfoLabel info="Fields that are empty on the master (phone, address, e-mail, …) get the value of the duplicate. Values that the master already has are never overwritten.">
            Fill empty fields of the master with the duplicate's values
          </InfoLabel>
        }
      />
    </div>
  );
}

/** Explains that parental (cascade-all) relationships are safe: records move, the duplicate is never deleted. */
export function ParentalNote({ labels }: { labels: string[] }) {
  if (!labels.length) return null;
  return (
    <MessageBar intent="info" layout="multiline">
      <MessageBarBody>
        <MessageBarTitle>Parental relationships are safe</MessageBarTitle>
        {labels.slice(0, 4).join(", ")}
        {labels.length > 4 ? ` and ${labels.length - 4} more` : ""} would be deleted together with the duplicate. They are moved to the master first, and the duplicate
        is only deactivated - never deleted - so nothing is lost.
      </MessageBarBody>
    </MessageBar>
  );
}
