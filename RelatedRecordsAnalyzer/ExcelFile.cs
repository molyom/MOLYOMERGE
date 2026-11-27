// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// Minimal, dependency-free spreadsheet support: reads .xlsx and .csv, writes simple .xlsx files.
// Only cell values are read (no formulas are evaluated - the cached value Excel saved is used).

using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security;
using System.Text;
using System.Xml;

namespace Molyom.Merge
{
    internal class Sheet
    {
        public string Name;
        public List<List<string>> Rows = new List<List<string>>();
    }

    internal static class ExcelFile
    {
        private const string MainNs = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
        private const string RelNs = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
        private const string PkgRelNs = "http://schemas.openxmlformats.org/package/2006/relationships";

        /// <summary>Reads all sheets of an .xlsx file, or the single "sheet" of a .csv/.txt file.</summary>
        public static List<Sheet> Read(byte[] content, string fileName)
        {
            var ext = Path.GetExtension(fileName ?? "").ToLowerInvariant();
            if (ext == ".csv" || ext == ".txt")
            {
                return new List<Sheet> { ReadCsv(content, Path.GetFileNameWithoutExtension(fileName)) };
            }
            if (ext == ".xls")
            {
                throw new Exception("The old .xls format is not supported. In Excel choose File > Save As > Excel Workbook (.xlsx), or save as CSV.");
            }
            try
            {
                return ReadXlsx(content);
            }
            catch (InvalidDataException)
            {
                throw new Exception("This file is not a valid .xlsx workbook. Save it as Excel Workbook (.xlsx) or CSV and try again.");
            }
        }

        #region xlsx reading

        private static List<Sheet> ReadXlsx(byte[] content)
        {
            using (var zip = new ZipArchive(new MemoryStream(content), ZipArchiveMode.Read))
            {
                var shared = ReadSharedStrings(zip);
                var workbook = LoadXml(zip, "xl/workbook.xml") ?? throw new Exception("The workbook has no sheets.");
                var rels = LoadXml(zip, "xl/_rels/workbook.xml.rels");
                var ns = new XmlNamespaceManager(workbook.NameTable);
                ns.AddNamespace("m", MainNs);
                ns.AddNamespace("r", RelNs);
                var result = new List<Sheet>();
                foreach (XmlElement sheet in workbook.SelectNodes("/m:workbook/m:sheets/m:sheet", ns))
                {
                    var relId = sheet.GetAttribute("id", RelNs);
                    var target = RelationshipTarget(rels, relId);
                    if (target == null)
                    {
                        continue;
                    }
                    var path = target.StartsWith("/") ? target.TrimStart('/') : "xl/" + target;
                    var xml = LoadXml(zip, path);
                    if (xml != null)
                    {
                        result.Add(new Sheet { Name = sheet.GetAttribute("name"), Rows = ReadSheetRows(xml, shared) });
                    }
                }
                return result;
            }
        }

        private static string RelationshipTarget(XmlDocument rels, string id)
        {
            if (rels == null)
            {
                return null;
            }
            foreach (XmlElement rel in rels.GetElementsByTagName("Relationship", PkgRelNs))
            {
                if (rel.GetAttribute("Id") == id)
                {
                    return rel.GetAttribute("Target");
                }
            }
            return null;
        }

        private static List<string> ReadSharedStrings(ZipArchive zip)
        {
            var list = new List<string>();
            var xml = LoadXml(zip, "xl/sharedStrings.xml");
            if (xml == null)
            {
                return list;
            }
            foreach (XmlElement si in xml.GetElementsByTagName("si", MainNs))
            {
                // Plain <t>, or rich text runs <r><t>..</t></r>; phonetic runs (<rPh>) are ignored
                var text = new StringBuilder();
                foreach (XmlElement t in si.GetElementsByTagName("t", MainNs))
                {
                    if (t.ParentNode?.LocalName != "rPh")
                    {
                        text.Append(t.InnerText);
                    }
                }
                list.Add(text.ToString());
            }
            return list;
        }

        private static List<List<string>> ReadSheetRows(XmlDocument sheet, List<string> shared)
        {
            var rows = new List<List<string>>();
            foreach (XmlElement row in sheet.GetElementsByTagName("row", MainNs))
            {
                var rowIndex = int.TryParse(row.GetAttribute("r"), out var r) ? r - 1 : rows.Count;
                while (rows.Count < rowIndex)
                {
                    rows.Add(new List<string>());
                }
                var values = new List<string>();
                foreach (XmlElement cell in row.GetElementsByTagName("c", MainNs))
                {
                    var col = ColumnIndex(cell.GetAttribute("r"), values.Count);
                    while (values.Count < col)
                    {
                        values.Add("");
                    }
                    values.Add(CellValue(cell, shared));
                }
                rows.Add(values);
            }
            // Drop trailing empty rows
            while (rows.Count > 0 && rows[rows.Count - 1].All(string.IsNullOrWhiteSpace))
            {
                rows.RemoveAt(rows.Count - 1);
            }
            return rows;
        }

        private static string CellValue(XmlElement cell, List<string> shared)
        {
            var type = cell.GetAttribute("t");
            var v = cell.GetElementsByTagName("v", MainNs).Cast<XmlElement>().FirstOrDefault()?.InnerText ?? "";
            switch (type)
            {
                case "s":
                    return int.TryParse(v, out var i) && i >= 0 && i < shared.Count ? shared[i] : "";
                case "inlineStr":
                    return string.Concat(cell.GetElementsByTagName("t", MainNs).Cast<XmlElement>().Select(t => t.InnerText));
                case "b":
                    return v == "1" ? "TRUE" : "FALSE";
                default:
                    return v;
            }
        }

        private static int ColumnIndex(string reference, int fallback)
        {
            if (string.IsNullOrEmpty(reference))
            {
                return fallback;
            }
            var col = 0;
            foreach (var ch in reference)
            {
                if (!char.IsLetter(ch))
                {
                    break;
                }
                col = col * 26 + (char.ToUpperInvariant(ch) - 'A' + 1);
            }
            return col > 0 ? col - 1 : fallback;
        }

        private static XmlDocument LoadXml(ZipArchive zip, string path)
        {
            var entry = zip.GetEntry(path) ?? zip.Entries.FirstOrDefault(e => string.Equals(e.FullName, path, StringComparison.OrdinalIgnoreCase));
            if (entry == null)
            {
                return null;
            }
            var doc = new XmlDocument { XmlResolver = null };
            using (var stream = entry.Open())
            using (var reader = XmlReader.Create(stream, new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null }))
            {
                doc.Load(reader);
            }
            return doc;
        }

        #endregion xlsx reading

        #region csv reading

        private static Sheet ReadCsv(byte[] content, string name)
        {
            var text = DecodeText(content);
            var firstLine = text.Split('\n').FirstOrDefault() ?? "";
            var delimiter = new[] { ';', ',', '\t' }.OrderByDescending(d => firstLine.Count(c => c == d)).First();
            var sheet = new Sheet { Name = name };
            var row = new List<string>();
            var field = new StringBuilder();
            var quoted = false;
            for (var i = 0; i < text.Length; i++)
            {
                var c = text[i];
                if (quoted)
                {
                    if (c == '"')
                    {
                        if (i + 1 < text.Length && text[i + 1] == '"')
                        {
                            field.Append('"');
                            i++;
                        }
                        else
                        {
                            quoted = false;
                        }
                    }
                    else
                    {
                        field.Append(c);
                    }
                }
                else if (c == '"')
                {
                    quoted = true;
                }
                else if (c == delimiter)
                {
                    row.Add(field.ToString());
                    field.Clear();
                }
                else if (c == '\n' || c == '\r')
                {
                    if (c == '\r' && i + 1 < text.Length && text[i + 1] == '\n')
                    {
                        i++;
                    }
                    row.Add(field.ToString());
                    field.Clear();
                    sheet.Rows.Add(row);
                    row = new List<string>();
                }
                else
                {
                    field.Append(c);
                }
            }
            if (field.Length > 0 || row.Count > 0)
            {
                row.Add(field.ToString());
                sheet.Rows.Add(row);
            }
            while (sheet.Rows.Count > 0 && sheet.Rows[sheet.Rows.Count - 1].All(string.IsNullOrWhiteSpace))
            {
                sheet.Rows.RemoveAt(sheet.Rows.Count - 1);
            }
            return sheet;
        }

        private static string DecodeText(byte[] content)
        {
            if (content.Length >= 3 && content[0] == 0xEF && content[1] == 0xBB && content[2] == 0xBF)
            {
                return Encoding.UTF8.GetString(content, 3, content.Length - 3);
            }
            if (content.Length >= 2 && content[0] == 0xFF && content[1] == 0xFE)
            {
                return Encoding.Unicode.GetString(content, 2, content.Length - 2);
            }
            try
            {
                return new UTF8Encoding(false, true).GetString(content);
            }
            catch (DecoderFallbackException)
            {
                // Excel "CSV" without UTF-8 is usually Windows-1252
                return Encoding.GetEncoding(1252).GetString(content);
            }
        }

        #endregion csv reading

        #region xlsx writing

        /// <summary>Writes a simple workbook: every sheet is a list of rows; the first row is shown bold as header.</summary>
        public static void Write(string path, IEnumerable<Sheet> sheets)
        {
            var list = sheets.ToList();
            using (var file = File.Create(path))
            using (var zip = new ZipArchive(file, ZipArchiveMode.Create))
            {
                Entry(zip, "[Content_Types].xml",
                    "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
                    "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">" +
                    "<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>" +
                    "<Default Extension=\"xml\" ContentType=\"application/xml\"/>" +
                    "<Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/>" +
                    "<Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/>" +
                    string.Concat(list.Select((s, i) => $"<Override PartName=\"/xl/worksheets/sheet{i + 1}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>")) +
                    "</Types>");
                Entry(zip, "_rels/.rels",
                    "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
                    $"<Relationships xmlns=\"{PkgRelNs}\">" +
                    "<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/>" +
                    "</Relationships>");
                Entry(zip, "xl/workbook.xml",
                    "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
                    $"<workbook xmlns=\"{MainNs}\" xmlns:r=\"{RelNs}\"><sheets>" +
                    string.Concat(list.Select((s, i) => $"<sheet name=\"{Escape(SheetName(s.Name, i))}\" sheetId=\"{i + 1}\" r:id=\"rId{i + 1}\"/>")) +
                    "</sheets></workbook>");
                Entry(zip, "xl/_rels/workbook.xml.rels",
                    "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
                    $"<Relationships xmlns=\"{PkgRelNs}\">" +
                    string.Concat(list.Select((s, i) => $"<Relationship Id=\"rId{i + 1}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet{i + 1}.xml\"/>")) +
                    $"<Relationship Id=\"rId{list.Count + 1}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/>" +
                    "</Relationships>");
                // Style 1 = bold header with light fill
                Entry(zip, "xl/styles.xml",
                    "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
                    $"<styleSheet xmlns=\"{MainNs}\">" +
                    "<fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts>" +
                    "<fills count=\"3\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill>" +
                    "<fill><patternFill patternType=\"solid\"><fgColor rgb=\"FFE0E7FF\"/><bgColor indexed=\"64\"/></patternFill></fill></fills>" +
                    "<borders count=\"1\"><border/></borders>" +
                    "<cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs>" +
                    "<cellXfs count=\"2\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/>" +
                    "<xf numFmtId=\"0\" fontId=\"1\" fillId=\"2\" borderId=\"0\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\"/></cellXfs>" +
                    "</styleSheet>");
                for (var i = 0; i < list.Count; i++)
                {
                    Entry(zip, $"xl/worksheets/sheet{i + 1}.xml", SheetXml(list[i]));
                }
            }
        }

        private static string SheetXml(Sheet sheet)
        {
            var columns = sheet.Rows.Any() ? sheet.Rows.Max(r => r.Count) : 0;
            var widths = Enumerable.Range(0, columns)
                .Select(c => Math.Min(70, Math.Max(10, sheet.Rows.Max(r => c < r.Count ? (r[c] ?? "").Length : 0) + 2)))
                .ToList();
            var sb = new StringBuilder();
            sb.Append("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>");
            sb.Append($"<worksheet xmlns=\"{MainNs}\">");
            sb.Append("<sheetViews><sheetView workbookViewId=\"0\"><pane ySplit=\"1\" topLeftCell=\"A2\" activePane=\"bottomLeft\" state=\"frozen\"/></sheetView></sheetViews>");
            if (columns > 0)
            {
                sb.Append("<cols>");
                for (var c = 0; c < columns; c++)
                {
                    sb.Append($"<col min=\"{c + 1}\" max=\"{c + 1}\" width=\"{widths[c]}\" customWidth=\"1\"/>");
                }
                sb.Append("</cols>");
            }
            sb.Append("<sheetData>");
            for (var r = 0; r < sheet.Rows.Count; r++)
            {
                sb.Append($"<row r=\"{r + 1}\">");
                for (var c = 0; c < sheet.Rows[r].Count; c++)
                {
                    var value = sheet.Rows[r][c] ?? "";
                    var style = r == 0 ? " s=\"1\"" : "";
                    sb.Append($"<c r=\"{ColumnName(c)}{r + 1}\" t=\"inlineStr\"{style}><is><t xml:space=\"preserve\">{Escape(value)}</t></is></c>");
                }
                sb.Append("</row>");
            }
            sb.Append("</sheetData></worksheet>");
            return sb.ToString();
        }

        private static string SheetName(string name, int index)
        {
            var clean = new string((name ?? "").Where(ch => "[]:*?/\\".IndexOf(ch) < 0).ToArray()).Trim();
            if (clean.Length > 31)
            {
                clean = clean.Substring(0, 31);
            }
            return string.IsNullOrEmpty(clean) ? $"Sheet{index + 1}" : clean;
        }

        private static string ColumnName(int index)
        {
            var name = "";
            index++;
            while (index > 0)
            {
                var m = (index - 1) % 26;
                name = (char)('A' + m) + name;
                index = (index - 1) / 26;
            }
            return name;
        }

        private static string Escape(string text) =>
            SecurityElement.Escape(new string((text ?? "").Where(ch => ch == '\t' || ch == '\n' || ch == '\r' || ch >= 0x20).ToArray()));

        private static void Entry(ZipArchive zip, string path, string content)
        {
            var entry = zip.CreateEntry(path, CompressionLevel.Optimal);
            using (var writer = new StreamWriter(entry.Open(), new UTF8Encoding(false)))
            {
                writer.Write(content);
            }
        }

        #endregion xlsx writing
    }
}
