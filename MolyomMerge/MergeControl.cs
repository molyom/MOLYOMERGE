// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// The XrmToolBox tool: hosts the Fluent UI 9 front end (WebUI) in WebView2 and connects it to MergeService.
//
// Protocol (JSON):
//   web -> host : { id, method, args }
//   host -> web : { type: "response", id, ok, result | error }   and   { type: "event", name, data }

using McTools.Xrm.Connection;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Xrm.Sdk;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using XrmToolBox.Extensibility;
using XrmToolBox.Extensibility.Interfaces;
using Label = System.Windows.Forms.Label;

namespace Molyom.Merge
{
    public class MergeControl : PluginControlBase, IAboutPlugin, IMessageBusHost
    {
        private const string HostName = "app.molyom.merge";

        private readonly MergeService merge = new MergeService();
        private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 200 };
        private WebView2 web;
        private bool webReady;
        private readonly Queue<string> outbox = new Queue<string>();

        public event EventHandler<MessageBusEventArgs> OnOutgoingMessage;

        public MergeControl()
        {
            Name = "MergeControl";
            BackColor = Color.White;
            TabIcon = Logo.Render(16);
            PluginIcon = Icon.FromHandle(Logo.Render(32).GetHicon());
            merge.Notify = PostEvent;
            web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.White };
            Controls.Add(web);
            Load += (s, e) => InitializeWebView();
        }

        #region XrmToolBox integration

        public override void UpdateConnection(IOrganizationService newService, ConnectionDetail detail, string actionName, object parameter)
        {
            base.UpdateConnection(newService, detail, actionName, parameter);
            merge.SetConnection(newService, detail);
            if (SettingsManager.Instance.TryLoad(typeof(MergeControl), out AnalysisOptions saved, detail?.ConnectionName) && saved != null)
            {
                merge.Options = saved;
            }
            PostEvent("connection", merge.GetContext());
        }

        public override void ClosingPlugin(PluginCloseInfo info)
        {
            try
            {
                SettingsManager.Instance.Save(typeof(MergeControl), merge.Options, ConnectionDetail?.ConnectionName);
            }
            catch
            {
                // settings are a convenience
            }
            base.ClosingPlugin(info);
        }

        public void ShowAboutDialog() => PostEvent("showAbout", null);

        /// <summary>Other tools can send a record to analyze: an Entity, or "logicalname:guid".</summary>
        public void OnIncomingMessage(MessageBusEventArgs message)
        {
            string table = null;
            var id = Guid.Empty;
            if (message.TargetArgument is Entity entity)
            {
                table = entity.LogicalName;
                id = entity.Id;
            }
            else if (message.TargetArgument is string text && text.Contains(":"))
            {
                table = text.Split(':')[0];
                Guid.TryParse(text.Split(':')[1], out id);
            }
            if (table != null && id != Guid.Empty)
            {
                PostEvent("analyzeRecord", new Dictionary<string, object> { ["table"] = table, ["id"] = id.ToString(), ["name"] = id.ToString() });
            }
        }

        #endregion XrmToolBox integration

        #region WebView2 hosting

        private async void InitializeWebView()
        {
            try
            {
                var version = typeof(MergeControl).Assembly.GetName().Version.ToString();
                var root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MolyomMerge");
                var webFolder = Path.Combine(root, version, "web");
                var loaderFolder = Path.Combine(root, version, "runtime", Environment.Is64BitProcess ? "win-x64" : "win-x86");
                ExtractResource("web/index.html", Path.Combine(webFolder, "index.html"));
                ExtractResource("web/app.js", Path.Combine(webFolder, "app.js"));
                ExtractResource($"runtime/{(Environment.Is64BitProcess ? "win-x64" : "win-x86")}/WebView2Loader.dll", Path.Combine(loaderFolder, "WebView2Loader.dll"));
                try
                {
                    CoreWebView2Environment.SetLoaderDllFolderPath(loaderFolder);
                }
                catch (Exception)
                {
                    // Already set (the tool was opened before in this XrmToolBox session) - fine
                }
                var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(root, "WebView2Data"));
                await web.EnsureCoreWebView2Async(environment);
                var core = web.CoreWebView2;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreDevToolsEnabled = true;
                core.Settings.IsZoomControlEnabled = true;
                core.SetVirtualHostNameToFolderMapping(HostName, webFolder, CoreWebView2HostResourceAccessKind.Allow);
                core.WebMessageReceived += OnWebMessage;
                core.NavigationCompleted += (s, e) =>
                {
                    webReady = true;
                    while (outbox.Count > 0)
                    {
                        core.PostWebMessageAsJson(outbox.Dequeue());
                    }
                };
                core.NewWindowRequested += (s, e) =>
                {
                    e.Handled = true;
                    OpenExternal(e.Uri);
                };
                core.Navigate($"https://{HostName}/index.html");
            }
            catch (Exception ex)
            {
                ShowFallback(ex);
            }
        }

        private static void ExtractResource(string name, string path)
        {
            var asm = Assembly.GetExecutingAssembly();
            using (var stream = asm.GetManifestResourceStream(name))
            {
                if (stream == null)
                {
                    throw new FileNotFoundException($"Embedded file '{name}' is missing in {asm.GetName().Name}.");
                }
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                // Always refresh, the files are small and this avoids stale UI after an update
                using (var file = File.Create(path))
                {
                    stream.CopyTo(file);
                }
            }
        }

        private void ShowFallback(Exception ex)
        {
            Controls.Clear();
            var panel = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(40), BackColor = Color.White };
            panel.Controls.Add(new Label
            {
                AutoSize = true,
                Font = new Font("Segoe UI Semibold", 14f),
                Text = "Molyom Merge could not start its interface"
            });
            panel.Controls.Add(new Label
            {
                AutoSize = true,
                MaximumSize = new Size(800, 0),
                Font = new Font("Segoe UI", 10f),
                Text = "The interface needs the Microsoft Edge WebView2 Runtime, which is part of Windows 10/11 and Microsoft Edge.\r\n" +
                       "Install it from https://go.microsoft.com/fwlink/p/?LinkId=2124703 and open the tool again.\r\n\r\n" +
                       $"Details: {ex.Message}\r\n\r\nSupport (send a message on LinkedIn): {Author.LinkedIn}"
            });
            Controls.Add(panel);
        }

        private void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            Dictionary<string, object> msg;
            try
            {
                msg = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
            }
            catch
            {
                return;
            }
            var id = msg.TryGetValue("id", out var i) ? Convert.ToInt32(i) : 0;
            var method = msg.TryGetValue("method", out var m) ? m as string : null;
            var args = msg.TryGetValue("args", out var a) ? a as Dictionary<string, object> ?? new Dictionary<string, object>() : new Dictionary<string, object>();
            Dispatch(id, method, args);
        }

        private async void Dispatch(int id, string method, Dictionary<string, object> args)
        {
            try
            {
                object result;
                switch (method)
                {
                    // ---- UI thread actions ----
                    case "connect":
                        ExecuteMethod(() => { });
                        result = true;
                        break;

                    case "openRecord":
                        OpenExternal(merge.RecordUrl(Str(args, "table"), Guid.Parse(Str(args, "id"))));
                        result = true;
                        break;

                    case "openUrl":
                        OpenExternal(Str(args, "url"));
                        result = true;
                        break;

                    case "support":
                    case "mail":
                        Author.OpenSupport();
                        result = true;
                        break;

                    case "openLog":
                    case "openFile":
                        Process.Start(SafeLocalFile(Str(args, "path")));
                        result = true;
                        break;

                    case "openLogFolder":
                        Process.Start("explorer.exe", $"/select,\"{SafeLocalFile(Str(args, "path"))}\"");
                        result = true;
                        break;

                    case "saveTemplate":
                        result = SaveFile("Molyom Merge - bulk template.xlsx", path => MergeService.WriteTemplate(path, Str(args, "tableLabel")));
                        break;

                    case "exportResults":
                        var rows = args.TryGetValue("rows", out var r) ? r as System.Collections.IEnumerable : null;
                        result = SaveFile($"Molyom Merge - results {DateTime.Now:yyyy-MM-dd HHmm}.xlsx", path => MergeService.WriteResults(path, rows ?? new object[0]));
                        break;

                    case "cancel":
                        merge.Cancel();
                        result = true;
                        break;

                    case "getContext":
                        result = merge.GetContext();
                        break;

                    case "getOptions":
                        result = merge.OptionsDto();
                        break;

                    case "saveOptions":
                        merge.SetOptions(args.TryGetValue("options", out var o) ? o as Dictionary<string, object> : null);
                        SettingsManager.Instance.Save(typeof(MergeControl), merge.Options, ConnectionDetail?.ConnectionName);
                        result = true;
                        break;

                    // ---- Dataverse work, on a background thread ----
                    default:
                        result = await Task.Run(() => Work(method, args));
                        break;
                }
                Respond(id, true, result, null);
            }
            catch (Exception ex)
            {
                Respond(id, false, null, (ex as AggregateException)?.InnerException?.Message ?? ex.Message);
            }
        }

        private object Work(string method, Dictionary<string, object> args)
        {
            switch (method)
            {
                case "listTables":
                    return merge.ListTables();

                case "search":
                    return merge.Search(Str(args, "table"), Str(args, "text"));

                case "analyze":
                    if (args.TryGetValue("options", out var o) && o is Dictionary<string, object> options)
                    {
                        merge.SetOptions(options);
                    }
                    return merge.Analyze(Str(args, "table"), Guid.Parse(Str(args, "id")));

                case "schema":
                    return merge.Schema(Str(args, "table"));

                case "prepareMerge":
                    return merge.PrepareMerge();

                case "searchMaster":
                    return merge.SearchMaster(Str(args, "text"));

                case "verifyMaster":
                    return merge.VerifyMaster(Str(args, "text"));

                case "merge":
                    var keys = args.TryGetValue("keys", out var k) && k is System.Collections.IEnumerable list ? list.Cast<object>().Select(x => x.ToString()).ToList() : new List<string>();
                    return merge.Merge(Guid.Parse(Str(args, "masterId")), Str(args, "masterName"), keys, Settings(args));

                case "deactivate":
                    merge.DeactivateDuplicate();
                    return true;

                case "parseSheet":
                    return merge.ParseSheet(Str(args, "fileName"), Str(args, "base64"), Str(args, "sheet"));

                case "bulkValidate":
                    return merge.BulkValidate(Str(args, "table"), args.TryGetValue("pairs", out var vp) ? vp as System.Collections.IEnumerable : new object[0]);

                case "bulkMerge":
                    return merge.BulkMerge(Str(args, "table"),
                        args.TryGetValue("pairs", out var mp) ? mp as System.Collections.IEnumerable : new object[0],
                        args.TryGetValue("deactivate", out var d) && d is bool deactivate && deactivate,
                        Flag(args, "manyToMany", true),
                        Settings(args));

                case "history":
                    return merge.History();

                case "deleteHistory":
                    return MergeService.DeleteHistory(args.TryGetValue("paths", out var hp) && hp is System.Collections.IEnumerable paths
                        ? paths.Cast<object>().Select(x => x?.ToString())
                        : new string[0]);

                default:
                    throw new Exception($"Unknown request '{method}'.");
            }
        }

        /// <summary>Asks where to save, writes the file and returns its path (null when the user cancels).</summary>
        private string SaveFile(string defaultName, Action<string> write)
        {
            using (var dialog = new SaveFileDialog
            {
                FileName = defaultName,
                Filter = "Excel workbook (*.xlsx)|*.xlsx",
                InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
                OverwritePrompt = true
            })
            {
                if (dialog.ShowDialog(this) != DialogResult.OK)
                {
                    return null;
                }
                write(dialog.FileName);
                return dialog.FileName;
            }
        }

        /// <summary>Only existing local files may be opened from the web view (no URLs or commands).</summary>
        private static string SafeLocalFile(string path)
        {
            if (string.IsNullOrEmpty(path) || !Path.IsPathRooted(path) || !File.Exists(path))
            {
                throw new Exception("The file was not found.");
            }
            var ext = Path.GetExtension(path).ToLowerInvariant();
            if (ext != ".csv" && ext != ".xlsx")
            {
                throw new Exception("Only log and Excel files can be opened.");
            }
            return path;
        }

        private static string Str(Dictionary<string, object> args, string key) => args.TryGetValue(key, out var v) ? v?.ToString() : null;

        private static bool Flag(Dictionary<string, object> args, string key, bool defaultValue) =>
            args.TryGetValue(key, out var v) && v is bool b ? b : defaultValue;

        /// <summary>How the merge handles records the master already has. Both are on unless the UI turns them off.</summary>
        private static TransferSettings Settings(Dictionary<string, object> args) => new TransferSettings
        {
            SkipDuplicates = Flag(args, "skipDuplicates", true),
            RecreateAddresses = Flag(args, "recreateAddresses", true),
            FillEmptyFields = Flag(args, "fillEmptyFields", true),
            UseNativeMerge = Flag(args, "useNativeMerge", true)
        };

        private void Respond(int id, bool ok, object result, string error) =>
            Post(json.Serialize(new Dictionary<string, object> { ["type"] = "response", ["id"] = id, ["ok"] = ok, ["result"] = result, ["error"] = error }));

        private void PostEvent(string name, object data) =>
            Post(json.Serialize(new Dictionary<string, object> { ["type"] = "event", ["name"] = name, ["data"] = data }));

        /// <summary>Sends a message to the web view; safe to call from any thread.</summary>
        private void Post(string message)
        {
            if (IsDisposed)
            {
                return;
            }
            if (InvokeRequired)
            {
                try
                {
                    BeginInvoke((Action)(() => Post(message)));
                }
                catch (InvalidOperationException)
                {
                    // handle not created yet or closing
                }
                return;
            }
            if (!webReady || web?.CoreWebView2 == null)
            {
                outbox.Enqueue(message);
                return;
            }
            web.CoreWebView2.PostWebMessageAsJson(message);
        }

        private static void OpenExternal(string url)
        {
            if (!string.IsNullOrEmpty(url) && (url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || url.StartsWith("http://", StringComparison.OrdinalIgnoreCase)))
            {
                Process.Start(url);
            }
        }

        #endregion WebView2 hosting
    }
}
