# Molyom Merge for [XrmToolBox](https://www.xrmtoolbox.com)

![Molyom Merge logo](images/logo-150.png)

**Merge duplicate records of any table in Microsoft Dataverse / Dynamics 365, and see every relationship of a record.**

The standard Dynamics merge only works for accounts, contacts, leads and cases. Molyom Merge works for **every table**, including custom tables such as `new_sector`.

## What it does

1. **Find the record.** Choose a table and search by name, GUID or a record link copied from Dynamics.
2. **Analyze.** See everything linked to the record:
   - big counters (linked records, relationships, tables, relationships that block deletion)
   - a chart of where the records are
   - a tree you can expand level by level
   - one tab per relationship, with labels that explain its cascade rules
3. **Merge into a master record.** Every related record of the duplicate is moved to the master. Lookups are updated and many-to-many links are moved. A live progress panel shows what is happening, how many records were moved and how many failed.
4. **Deactivate the duplicate** (optional). The duplicate's history is kept, and it can be reactivated at any time.

Analyzing only reads data. Data is changed only after you confirm a merge, and every change is written to a CSV log in `Documents\Molyom Merge Logs`.

## Bulk merge from Excel

1. Choose the table in the top bar.
2. Open **Bulk merge (Excel)** and drop an `.xlsx` or `.csv` file that has a **Master** column (the record to keep) and a **Slave** column (the duplicate). Use **Download the template** to get a ready-made file.
3. Pick the two columns. Every row is checked: valid GUID or record link, both records exist, master and slave are different, no slave is used twice, and no master is itself merged away.
4. Choose whether to deactivate each slave, then confirm.
5. Every slave is merged into its master. You see live progress and the results per row; you can retry the rows with problems and export the results to Excel. One log file contains every change.

## How records are merged

- **Account, contact, lead and case:** by default the tool uses **Dynamics' own merge** (`MergeRequest`). It moves every related record, including e-mail senders/recipients and attendees of closed activities, which can't be changed any other way. It also marks the duplicate as merged, links it to the master and deactivates it. You can switch this off in the merge options.
- **Any other table (also custom tables):** every relationship of the duplicate is re-pointed to the master, then the duplicate can be deactivated.
- **Empty fields:** optionally, fields that are empty on the master are filled with the duplicate's values. The master's own values are never overwritten.
- **Parental relationships** (cascade *all*, e.g. contacts of an account): their records are moved to the master first. The duplicate is only deactivated, never deleted, so no cascade delete can remove anything.

## Good to know

- The built-in addresses of a record (Address 1-2 of an account, Address 1-3 of a contact) are part of the record itself. They are not shown as relations and are not moved.
- Extra addresses are moved. If the master already uses the same address number, the address is copied to the master with a new number.
- If the master already has an identical record (a unique or alternate key), that record stays on the duplicate and is listed as a note, not as an error. Both behaviours can be switched off in the merge options.
- Fields that the system sets (created by, modified by) and the generic activity table are not moved. The specific activity types (e-mail, task, …) are.
- Plugins, flows and cascade rules on the related tables run as for any normal update.

## How it is built

- **Interface:** React with [Fluent UI 9](https://react.fluentui.dev) in `RelatedRecordsAnalyzer/WebUI`, hosted inside XrmToolBox in Microsoft Edge WebView2.
- **Logic:** C# (`MergeService.cs`, `Transfer.cs`). `MergeControl.cs` connects the two with JSON messages.
- The interface and a private copy of WebView2 are embedded in `Molyom.Merge.dll`, so the tool doesn't depend on the WebView2 version that ships with XrmToolBox.

To build:

1. Build the interface: `cd RelatedRecordsAnalyzer/WebUI`, then `npm install`, then `npm run build`.
   To preview the design in a browser, open `WebUI/dist/index.html`. It runs with sample data.
2. Open `RelatedRecordsAnalyzer.sln` in Visual Studio and build in **Debug**.
3. Close XrmToolBox and run `deploy-to-xrmtoolbox.bat`. It copies `RelatedRecordsAnalyzer\bin\Debug\Plugins\Molyom.Merge.dll` to the XrmToolBox `Plugins` folder. Don't copy the `…Unmerged.dll` file.

The Microsoft Edge WebView2 Runtime is required. It is included in Windows 10 and 11.

## Author and support

**Moly Omidvar** · for support, questions or ideas, send me a message on [LinkedIn](https://www.linkedin.com/in/moly-omidvar/).

## License

GNU General Public License v3.0, see [LICENSE](LICENSE).

Molyom Merge is based on [Related Records Analyzer](https://github.com/rappen/RelatedRecordsAnalyzer) by Jonas Rapp, and was modified and extended by Moly Omidvar. Changes include the merge feature, the new interface, the counters and progress display, and removing usage telemetry.
