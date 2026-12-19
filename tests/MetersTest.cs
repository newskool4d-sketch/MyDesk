using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Threading;

namespace MyDesk
{
    // Local smoke test. Never issue valid sound, microphone, or playback commands.
    internal static class MetersTest
    {
        private static void Check(bool pass, string message)
        {
            if (!pass) throw new Exception(message);
        }

        private static void Rejected(string command, int value)
        {
            try { Audio.Apply(command, value); }
            catch (ArgumentException) { return; }
            throw new Exception("Unexpected acceptance of an invalid command");
        }

        private static object Prop(object payload, string key)
        {
            return payload.GetType().GetProperty(key).GetValue(payload, null);
        }

        private static void Main()
        {
            Rejected("volume", -1);
            Rejected("volume", 101);
            Rejected("unsupported", 0);
            Rejected(null, 0);
            using (var sampler = new Metrics())
            {
                var first = sampler.Read(false);
                Check(first["cpu"] == null && first["gpu"] == null, "Unsampled rates");
                Check(!first.ContainsKey("processes"), "Unexpected detailed list");
                Thread.Sleep(650);
                var data = sampler.Read(true);
                Check((int)data["cores"] > 0, "Core count");
                foreach (string key in new[] { "cpu", "ram", "gpu" })
                {
                    if (key == "gpu" && data[key] == null) continue;
                    Check(data[key] != null && Convert.ToDouble(data[key]) >= 0 &&
                        Convert.ToDouble(data[key]) <= 100, key);
                }
                Check(Math.Abs((double)data["usedGB"] + (double)data["availableGB"] -
                    (double)data["totalGB"]) < 0.11, "RAM sum");
                var names = (string[])data["running"];
                using (var self = Process.GetCurrentProcess())
                    Check(names.Contains(self.ProcessName, StringComparer.OrdinalIgnoreCase), "Missing self");
                var rows = ((IEnumerable)data["processes"]).Cast<object>().ToArray();
                Check(rows.Length > 0 && rows.Length <= 6, "Row count");
                double previous = double.PositiveInfinity;
                foreach (var row in rows)
                {
                    Check(names.Contains((string)Prop(row, "name")), "Process name");
                    var mb = Convert.ToDouble(Prop(row, "mb"));
                    Check(mb >= 0 && mb <= previous, "Working set order");
                    previous = mb;
                }
                Console.WriteLine("CPU, RAM, top processes ({0}), validation OK. GPU available: {1}",
                    rows.Length, data["gpu"] != null);
            }

            object audio = Audio.Read();
            if (audio != null)
            {
                int level = (int)Prop(audio, "volume");
                Check(level >= 0 && level <= 100 && Prop(audio, "muted") is bool, "Audio state");
                object microphone = Prop(audio, "micMuted");
                Check(microphone == null || microphone is bool, "Microphone state");
                Console.WriteLine("Output available. Input available: {0}", microphone != null);
            }
            else Console.WriteLine("No accessible output endpoint");
        }
    }
}
