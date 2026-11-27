// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// Side drawer with the analysis filters. Every option explains itself.

import * as React from "react";
import {
  Button,
  Caption1,
  Checkbox,
  Divider,
  DrawerBody,
  DrawerFooter,
  DrawerHeader,
  DrawerHeaderTitle,
  InfoLabel,
  makeStyles,
  OverlayDrawer,
  Subtitle2,
  Switch,
  tokens,
} from "@fluentui/react-components";
import { DismissRegular } from "@fluentui/react-icons";
import type { Options } from "./types";

const useStyles = makeStyles({
  section: { display: "flex", flexDirection: "column", rowGap: "2px", marginBottom: "18px" },
  sectionTitle: { marginBottom: "6px" },
  hint: { color: tokens.colorNeutralForeground3, marginBottom: "6px" },
  grid: { display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: "8px" },
});

const assignTypes = [
  ["Cascade", "Cascade all"],
  ["Active", "Active only"],
  ["UserOwned", "Same owner only"],
  ["NoCascade", "No cascade"],
];
const deleteTypes = [
  ["Cascade", "Deleted too"],
  ["RemoveLink", "Link cleared"],
  ["Restrict", "Blocks delete"],
  ["NoCascade", "No cascade"],
];

export function OptionsDrawer({
  open,
  options,
  isUser,
  onClose,
  onApply,
}: {
  open: boolean;
  options: Options;
  isUser: boolean;
  onClose: () => void;
  onApply: (o: Options) => void;
}) {
  const s = useStyles();
  const [o, setO] = React.useState<Options>(options);
  React.useEffect(() => setO(options), [options, open]);
  const set = (k: keyof Options, v: any) => setO({ ...o, [k]: v });
  const toggleIn = (k: "assign" | "share" | "delete", value: string, on: boolean) =>
    set(k, on ? Array.from(new Set([...o[k], value])) : o[k].filter((x) => x !== value));

  const sw = (k: keyof Options, label: string, info: string) => (
    <Switch checked={!!o[k]} onChange={(_, d) => set(k, d.checked)} label={<InfoLabel info={info}>{label}</InfoLabel>} />
  );

  return (
    <OverlayDrawer open={open} position="end" size="medium" onOpenChange={(_, d) => !d.open && onClose()}>
      <DrawerHeader>
        <DrawerHeaderTitle action={<Button appearance="subtle" aria-label="Close" icon={<DismissRegular />} onClick={onClose} />}>
          What should be analyzed?
        </DrawerHeaderTitle>
        <Caption1>The defaults fit most cases. The settings are remembered per connection.</Caption1>
      </DrawerHeader>
      <DrawerBody>
        <div className={s.section}>
          <Subtitle2 className={s.sectionTitle}>Relationships</Subtitle2>
          {sw("onlyData", "Only relationships that have records", "Hide relationships where nothing is linked to the record.")}
          {sw("hidden", "Include relationships hidden on the form", "Also look at relationships that are not shown in the navigation of the record's form.")}
          {sw("regarding", "Include activities (Regarding)", "E-mails, tasks, appointments… where this record is set as 'Regarding'.")}
          {sw("manyToMany", "Include many-to-many relationships", "Records linked through N:N relationships, e.g. marketing list members.")}
        </div>
        <Divider />
        <div className={s.section} style={{ marginTop: 14 }}>
          <Subtitle2 className={s.sectionTitle}>Kinds of tables</Subtitle2>
          {sw("activities", "Activity tables", "E-mail, Task, Phone Call, Appointment…")}
          {sw("bpf", "Business process flows", "Tables that store business process flow stages.")}
          {sw("privateTables", "Private system tables", "Internal tables that Dynamics marks as private.")}
          {sw("notAdvancedFind", "Tables hidden from Advanced Find", "Tables that are not available in Advanced Find.")}
        </div>
        {isUser && (
          <>
            <Divider />
            <div className={s.section} style={{ marginTop: 14 }}>
              <Subtitle2 className={s.sectionTitle}>Links to the user</Subtitle2>
              {sw("userOwned", "Owned by", "Records owned by the user.")}
              {sw("userCreated", "Created by", "Records created by the user.")}
              {sw("userModified", "Modified by", "Records last modified by the user.")}
              {sw("userOnBehalf", "On behalf of", "Records created or modified on behalf of the user.")}
            </div>
          </>
        )}
        <Divider />
        <div className={s.section} style={{ marginTop: 14 }}>
          <Subtitle2 className={s.sectionTitle}>Advanced: cascade behaviour</Subtitle2>
          <Caption1 className={s.hint}>Only include relationships whose rules match the ticked values.</Caption1>
          <InfoLabel info="What happens to the related records when the record gets a new owner.">When assigning</InfoLabel>
          <div className={s.grid}>
            {assignTypes.map(([v, l]) => (
              <Checkbox key={v} label={l} checked={o.assign.includes(v)} onChange={(_, d) => toggleIn("assign", v, !!d.checked)} />
            ))}
          </div>
          <InfoLabel info="What happens to the related records when the record is shared.">When sharing</InfoLabel>
          <div className={s.grid}>
            {assignTypes.map(([v, l]) => (
              <Checkbox key={v} label={l} checked={o.share.includes(v)} onChange={(_, d) => toggleIn("share", v, !!d.checked)} />
            ))}
          </div>
          <InfoLabel info="What happens to the related records when the record is deleted.">When deleting</InfoLabel>
          <div className={s.grid}>
            {deleteTypes.map(([v, l]) => (
              <Checkbox key={v} label={l} checked={o.delete.includes(v)} onChange={(_, d) => toggleIn("delete", v, !!d.checked)} />
            ))}
          </div>
        </div>
      </DrawerBody>
      <DrawerFooter>
        <Button appearance="primary" onClick={() => onApply(o)}>
          Apply and analyze again
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </DrawerFooter>
    </OverlayDrawer>
  );
}
