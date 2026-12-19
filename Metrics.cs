using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;

namespace MyDesk
{
    // One sampler per dashboard. The first CPU/GPU reading has no previous
    // sample, so leave it null rather than reporting an idle machine.
    internal sealed class Metrics : IDisposable
    {
        private const double GB = 1024d * 1024 * 1024;
        private long previousIdle, previousTotal;
        private IntPtr gpuQuery, gpuCounter;
        private bool gpuStarted;

        internal Dictionary<string, object> Read(bool detailed)
        {
            var result = new Dictionary<string, object>
            {
                { "cpu", Cpu() }, { "cores", Environment.ProcessorCount }, { "gpu", Gpu() },
                { "ram", null }, { "usedGB", null }, { "totalGB", null }, { "availableGB", null }
            };
            var memory = new MemoryInfo { Length = (uint)Marshal.SizeOf(typeof(MemoryInfo)) };
            if (GlobalMemoryStatusEx(ref memory) && memory.Total > 0 && memory.Available <= memory.Total)
            {
                ulong used = memory.Total - memory.Available;
                result["ram"] = Math.Round(100d * used / memory.Total);
                result["usedGB"] = Math.Round(used / GB, 1);
                result["totalGB"] = Math.Round(memory.Total / GB, 1);
                result["availableGB"] = Math.Round(memory.Available / GB, 1);
            }

            var apps = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
            Process[] processes;
            try { processes = Process.GetProcesses(); }
            catch (InvalidOperationException) { processes = new Process[0]; }
            catch (Win32Exception) { processes = new Process[0]; }
            foreach (Process process in processes)
            {
                using (process)
                {
                    try
                    {
                        if (process.Id == 0) continue;
                        string name = process.ProcessName;
                        long bytes;
                        apps.TryGetValue(name, out bytes);
                        apps[name] = bytes + (detailed ? process.WorkingSet64 : 0L);
                    }
                    // A process can disappear or be inaccessible between enumeration and reading it.
                    catch (InvalidOperationException) { }
                    catch (Win32Exception) { }
                }
            }
            result["running"] = apps.Keys.ToArray();
            if (detailed)
            {
                // Resident working sets include shared pages. Do not sum them for total RAM.
                result["processes"] = apps.OrderByDescending(p => p.Value).Take(6)
                    .Select(p => new { name = p.Key, mb = Math.Round(p.Value / 1048576d, 1) })
                    .ToArray();
            }
            return result;
        }

        private double? Cpu()
        {
            long idle, kernel, user;
            if (!GetSystemTimes(out idle, out kernel, out user)) return null;
            // Kernel time already includes idle time.
            long total = kernel + user;
            long elapsed = total - previousTotal;
            long inactive = idle - previousIdle;
            bool valid = previousTotal > 0 && elapsed > 0 && inactive >= 0;
            previousTotal = total;
            previousIdle = idle;
            if (!valid) return null;
            return Math.Round(100d * Math.Max(0L, elapsed - inactive) / elapsed);
        }

        private double? Gpu()
        {
            const uint moreData = 0x800007D2, formatDouble = 0x200;
            if (!gpuStarted)
            {
                gpuStarted = true;
                if (PdhOpenQueryW(null, IntPtr.Zero, out gpuQuery) != 0)
                {
                    gpuQuery = IntPtr.Zero;
                    return null;
                }
                if (PdhAddEnglishCounterW(gpuQuery, @"\GPU Engine(*)\Utilization Percentage",
                    IntPtr.Zero, out gpuCounter) != 0)
                {
                    Dispose();
                    return null;
                }
                PdhCollectQueryData(gpuQuery);
                return null;
            }
            if (gpuQuery == IntPtr.Zero || PdhCollectQueryData(gpuQuery) != 0) return null;

            uint size = 0, count = 0;
            if (PdhGetFormattedCounterArrayW(gpuCounter, formatDouble, ref size, out count,
                IntPtr.Zero) != moreData || size == 0 || size > 16 * 1024 * 1024) return null;
            IntPtr buffer = Marshal.AllocHGlobal((int)size);
            try
            {
                if (PdhGetFormattedCounterArrayW(gpuCounter, formatDouble, ref size, out count,
                    buffer) != 0) return null;
                var engines = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
                int stride = Marshal.SizeOf(typeof(GpuItem));
                for (int i = 0; i < count; i++)
                {
                    var item = (GpuItem)Marshal.PtrToStructure(IntPtr.Add(buffer, i * stride), typeof(GpuItem));
                    if (item.Status > 1 || item.Name == IntPtr.Zero || double.IsNaN(item.Percent) ||
                        double.IsInfinity(item.Percent) || item.Percent < 0) continue;
                    string instance = Marshal.PtrToStringUni(item.Name);
                    // Each engine is split by PID. Combine PIDs, retaining the adapter LUID.
                    int adapter = instance.IndexOf("_luid_", StringComparison.OrdinalIgnoreCase);
                    if (adapter < 0) continue;
                    string engine = instance.Substring(adapter);
                    double percent;
                    engines.TryGetValue(engine, out percent);
                    engines[engine] = percent + item.Percent;
                }
                if (engines.Count == 0) return null;
                return Math.Round(Math.Min(100d, engines.Values.Max()));
            }
            finally { Marshal.FreeHGlobal(buffer); }
        }

        public void Dispose()
        {
            if (gpuQuery == IntPtr.Zero) return;
            PdhCloseQuery(gpuQuery);
            gpuQuery = IntPtr.Zero;
            gpuCounter = IntPtr.Zero;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MemoryInfo
        {
            public uint Length, Load;
            public ulong Total, Available, PageTotal, PageAvailable, VirtualTotal, VirtualAvailable, Extended;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct GpuItem
        {
            public IntPtr Name;
            public uint Status;
            public double Percent;
        }

        [DllImport("kernel32.dll")]
        private static extern bool GlobalMemoryStatusEx(ref MemoryInfo memory);
        [DllImport("kernel32.dll")]
        private static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
        [DllImport("pdh.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        private static extern uint PdhOpenQueryW(string source, IntPtr data, out IntPtr query);
        [DllImport("pdh.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        private static extern uint PdhAddEnglishCounterW(IntPtr query, string path, IntPtr data, out IntPtr counter);
        [DllImport("pdh.dll")]
        private static extern uint PdhCollectQueryData(IntPtr query);
        [DllImport("pdh.dll", ExactSpelling = true)]
        private static extern uint PdhGetFormattedCounterArrayW(IntPtr counter, uint format, ref uint size,
            out uint count, IntPtr buffer);
        [DllImport("pdh.dll")]
        private static extern uint PdhCloseQuery(IntPtr query);
    }
}
