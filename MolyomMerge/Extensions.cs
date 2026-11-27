// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// Based on Related Records Analyzer by Jonas Rapp (GPL-3.0).

using Microsoft.Xrm.Sdk;

namespace Molyom.Merge
{
    public static class Extensions
    {
        /// <summary>The display name of a record (its primary name), or its id when it has none.</summary>
        public static string Name(this Entity record, EntityMetadataProxy entity)
        {
            var attribute = entity?.Metadata?.PrimaryNameAttribute;
            return !string.IsNullOrEmpty(attribute) && record.Contains(attribute) && record[attribute] != null
                ? record[attribute].ToString()
                : record.Id.ToString();
        }
    }
}
