# Publishing Molyom Merge in the XrmToolBox Tool Library

How a tool gets into the Tool Library ([XrmToolBox documentation](https://www.xrmtoolbox.com/documentation/for-developers/deploy-your-plugin-in-plugins-store/)):

1. The tool is a **NuGet package on nuget.org**.
2. You **register** the package ID on the XrmToolBox portal.
3. An XrmToolBox administrator **reviews** the tool, which takes a few days.

## 1. Public source repository (required)

Molyom Merge is based on *Related Records Analyzer* (GPL-3.0). When you publish a GPL tool, its **source code must be public under the same license**. The repository is also the tool's **Project URL** and hosts its **icon**.

1. On GitHub, create a public repository, for example `MolyomMerge`. You can also fork [rappen/RelatedRecordsAnalyzer](https://github.com/rappen/RelatedRecordsAnalyzer), which keeps the original history and credit.
2. Push this folder to it. Keep `LICENSE` (GPL-3.0) and the credit to Jonas Rapp in the README.
3. Check that the icon opens: `https://github.com/<account>/<repository>/raw/main/images/logo-150.png`.

## 2. Build the package

1. In Visual Studio, select **Release** and build the solution. This creates `RelatedRecordsAnalyzer\bin\Release\Molyom.Merge.dll`.
2. Run `publish.bat https://github.com/<account>/<repository>`.
3. The package is created as `publish\Molyom.Merge.<version>.nupkg`. It contains:
   - `lib\net462\Plugins\Molyom.Merge.dll`, a single DLL with the interface and its own WebView2 copy;
   - a dependency on `XrmToolBox`;
   - the tags `XrmToolBox Plugins …`;
   - the Project URL and the Icon URL.

## 3. Publish on nuget.org

1. Create an account on [nuget.org](https://www.nuget.org) (a Microsoft account works).
2. Upload the `.nupkg` on [nuget.org/packages/manage/upload](https://www.nuget.org/packages/manage/upload).
   Alternatively, create an API key and run `nuget push publish\Molyom.Merge.<version>.nupkg -Source https://api.nuget.org/v3/index.json -ApiKey <key>`.
3. Wait until nuget.org has validated and indexed the package. This can take up to an hour.

## 4. Register in XrmToolBox

1. Sign in on [xrmtoolbox.com](https://www.xrmtoolbox.com) and open [Submit a tool](https://www.xrmtoolbox.com/plugins/new/).
2. Enter the package ID **`Molyom.Merge`**. The portal reads all the details from the package.
3. Wait for the review, which takes a few days.

## Review checklist (from the XrmToolBox documentation)

| Rule | Molyom Merge |
|---|---|
| Package has an Icon URL | ✔ `iconUrl` points to `images/logo-150.png` in the repository |
| Package has a Project URL | ✔ the GitHub repository |
| Tool DLL is in a `Plugins` folder | ✔ `lib\net462\Plugins` |
| Package version = tool DLL version | ✔ both `3.2026.11.27` (see below for updates) |
| Large and small image for the tool list | ✔ 80×80 and 32×32 in `RRADescription.cs` |
| Tool resizes with XrmToolBox | ✔ |
| Opens without a connection, with no errors | ✔ shows "Not connected" with a Connect button |
| Controls that need a connection open the connection dialog | ✔ the **Connect** button |
| Long operations run asynchronously | ✔ all Dataverse work runs in the background with a progress display |
| Only your own assemblies in the package | ✔ one merged DLL |

## Publishing an update

1. Raise the version in **both** `RelatedRecordsAnalyzer\Properties\AssemblyInfo.cs` (AssemblyVersion and AssemblyFileVersion) and `RelatedRecordsAnalyzer\Molyom.Merge.nuspec`. They must be identical, otherwise XrmToolBox keeps offering an update.
2. Update the `<releaseNotes>` in the nuspec.
3. Make a Release build, run `publish.bat …` and upload the new package to nuget.org. A tool that is already validated is updated automatically in the Tool Library.
