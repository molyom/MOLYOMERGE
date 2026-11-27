// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/

using System.Diagnostics;
using System.Windows.Forms;

namespace Molyom.Merge
{
    /// <summary>Author and product information, used everywhere the tool shows who made it.</summary>
    internal static class Author
    {
        public const string Name = "Moly Omidvar";

        /// <summary>Support and contact go through LinkedIn (send a message) - no e-mail address is published.</summary>
        public const string LinkedIn = "https://www.linkedin.com/in/moly-omidvar/";

        public const string Product = "Molyom Merge";

        /// <summary>Opens the author's LinkedIn profile, where users can send a message for support.</summary>
        public static void OpenSupport()
        {
            try
            {
                Process.Start(LinkedIn);
            }
            catch
            {
                Clipboard.SetText(LinkedIn);
                MessageBox.Show($"The browser could not be opened. The LinkedIn address has been copied to the clipboard:\r\n{LinkedIn}", Product,
                    MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
        }
    }
}
