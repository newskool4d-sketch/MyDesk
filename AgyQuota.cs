using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using Map = System.Collections.Generic.Dictionary<string,object>;

namespace MyDesk
{
    // Copy only the quota fields from agy usage --json. Ignore account and response text.
    internal static class AgyQuota
    {
        static object Get(Map item, string key)
        {
            object value;
            return item != null && item.TryGetValue(key, out value) ? value : null;
        }

        static decimal? Number(object value)
        {
            if (!(value is decimal || value is double || value is int || value is long)) return null;
            try { return Convert.ToDecimal(value); }
            catch (OverflowException) { return null; }
        }

        static bool Reset(Map bucket, long now, out long? reset)
        {
            reset = null;
            object absolute = Get(bucket, "reset_time");
            if (absolute != null) {
                string stamp = absolute as string;
                DateTimeOffset parsed;
                // An unzoned timestamp would be interpreted using the PC's local time.
                if (stamp == null || !(stamp.EndsWith("Z", StringComparison.Ordinal) ||
                    (stamp.Length >= 25 && (stamp[stamp.Length-6] == '+' || stamp[stamp.Length-6] == '-'))) ||
                    !DateTimeOffset.TryParseExact(stamp, "yyyy-MM-dd'T'HH:mm:ss.FFFFFFFK",
                        CultureInfo.InvariantCulture, DateTimeStyles.None, out parsed)) return false;
                reset = parsed.ToUnixTimeSeconds();
                return reset > now;
            }
            object relative = Get(bucket, "reset_in_seconds");
            if (relative == null) return true;
            decimal? seconds = Number(relative);
            if (!seconds.HasValue || seconds <= 0 || seconds > 8 * 86400 || seconds % 1 != 0) return false;
            reset = now + (long)seconds.Value;
            return true;
        }

        static Map ReadBucket(Map item, long now)
        {
            if (item == null || (item.ContainsKey("disabled") && !Equals(item["disabled"], false)) ||
                (item.ContainsKey("enabled") && !Equals(item["enabled"], true))) return null;
            string id = Get(item, "id") as string;
            if (id == null || id.Length > 48) return null;
            id = id.ToLowerInvariant().Replace('_', '-');
            string group, period;
            switch (id) {
                case "gemini-5h": case "gemini-five-hour": case "gemini-rolling":
                    group = "gemini"; period = "rolling"; break;
                case "gemini-weekly": case "gemini-7d":
                    group = "gemini"; period = "weekly"; break;
                case "3p-5h": case "3p-five-hour": case "3p-rolling":
                case "claude-gpt-5h": case "claude-gpt-five-hour": case "claude-gpt-rolling":
                    group = "claude-gpt"; period = "rolling"; break;
                case "3p-weekly": case "3p-7d": case "claude-gpt-weekly": case "claude-gpt-7d":
                    group = "claude-gpt"; period = "weekly"; break;
                default: return null;
            }
            object window = Get(item, "window");
            if (window != null && !Equals(window, period) &&
                !Equals(window, period == "weekly" ? "7d" : "5h")) return null;

            decimal? fraction = Number(Get(item, "remaining_fraction"));
            long? reset;
            if (!fraction.HasValue || fraction < 0 || fraction > 1 || !Reset(item, now, out reset)) return null;
            return new Map {
                {"group",group}, {"period",period}, {"remaining",fraction.Value * 100m}, {"reset",reset}
            };
        }

        internal static Map Parse(Map payload, long now)
        {
            var command = Get(payload, "command") as Map;
            var data = Get(command, "data") as Map;
            var groups = Get(data, "groups") as IList;
            if (groups == null || now <= 0 || now > 253402300799L - 8*86400 ||
                Equals(Get(payload, "success"), false) || Equals(Get(command, "success"), false)) return null;

            var values = new Dictionary<string, Map>();
            foreach (object rawGroup in groups) {
                var buckets = Get(rawGroup as Map, "buckets") as IList;
                if (buckets == null) continue;
                foreach (object raw in buckets) {
                    var row = ReadBucket(raw as Map, now);
                    if (row == null) continue;
                    string key = (string)row["group"] + "/" + (string)row["period"];
                    Map old;
                    // Aliases can occur together. The lowest remaining fraction wins.
                    if (!values.TryGetValue(key, out old) || (decimal)row["remaining"] < (decimal)old["remaining"])
                        values[key] = row;
                }
            }
            if (values.Count == 0) return null;
            return new Map {
                {"updated",now}, {"source","Antigravity CLI"}, {"reason",""},
                {"quotas",new List<Map>(values.Values).ToArray()}
            };
        }
    }
}
