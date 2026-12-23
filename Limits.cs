using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using Map = System.Collections.Generic.Dictionary<string, object>;

namespace MyDesk
{
    // No transcript, API key or login file is read here.
    internal static class Limits
    {
        const int TimeoutMs = 12000;
        const int Week = 7 * 24 * 60;
        const string Family = "OpenAI.Codex_2p2nqsd0c76g0";

        internal static object Read(string provider)
        {
            if (provider == "antigravity") return ReadAntigravity();
            if (provider != "claude" && provider != "codex") return Empty("지원하지 않는 서비스입니다.");
            try
            {
                if (provider == "codex") return QueryCodex();
                long now=Now();
                Map own=Snapshot("MyDesk","claude-limits.json");
                Map spectra=Snapshot("SPECTRA","claude-usage.json");
                if(own==null && spectra==null) return Empty("Claude Code 상태 표시줄 연동이 필요합니다.");
                var direct=(Map)ParseClaude(own,now);
                var shared=ParseSpectraClaude(spectra,now);
                if((shared["shortLeft"]!=null || shared["weekLeft"]!=null) &&
                   ((Unix(shared["updated"])??0)>=(Unix(direct["updated"])??0) ||
                    (direct["shortLeft"]==null && direct["weekLeft"]==null))) return shared;
                return direct;
            }
            catch (TimeoutException) { return Empty("Codex 응답 시간이 초과됐습니다. 다시 갱신하세요."); }
            catch (Exception)
            {
                // Never copy CLI output, file paths or service errors into the UI.
                return Empty(provider == "claude" ? "Claude Code 한도를 읽지 못했습니다. 다음 응답 후 확인하세요."
                    : "Codex 한도를 읽지 못했습니다. CLI 버전과 로그인, 인터넷 연결을 확인하세요.");
            }
        }

        static long Now() { return DateTimeOffset.UtcNow.ToUnixTimeSeconds(); }
        static Map Snapshot(string folder,string name)
        {
            string file=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),folder,name);
            try {
                if(!File.Exists(file))return null;
                using(var stream=File.Open(file,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)) {
                    if(stream.Length>32768) return null;
                    using(var reader=new StreamReader(stream,Encoding.UTF8)) return Decode(reader.ReadToEnd());
                }
            } catch(IOException) {} catch(UnauthorizedAccessException) {}
            catch(ArgumentException) {} catch(InvalidOperationException) {}
            catch(FormatException) {} catch(OverflowException) {}
            return null;
        }

        internal static Map ParseSpectraClaude(Map snapshot,long now)
        {
            var shortWindow=At(snapshot,"five_hour") as Map;
            var weekWindow=At(snapshot,"seven_day") as Map;
            var result=(Map)ParseClaude(new Map {
                {"updated",At(snapshot,"captured_at")},{"shortUsed",At(shortWindow,"used_percentage")},
                {"shortReset",shortWindow!=null && shortWindow.ContainsKey("resets_at")?shortWindow["resets_at"]:(object)0},{"weekUsed",At(weekWindow,"used_percentage")},
                {"weekReset",At(weekWindow,"resets_at")}
            },now);
            result["source"]="SPECTRA";
            return result;
        }

        static volatile Map liveModels;
        internal static void RememberModels(Map data)
        {
            // Publish a complete, read-only snapshot for the home screen and the work board.
            var rows=new List<Map>();
            foreach(Map row in (Map[])data["quotas"]) {
                rows.Add(new Map {{"group",row["group"]},{"period",row["period"]},
                    {"remaining",row["remaining"]},{"resets_at",row["reset"]}});
            }
            liveModels=new Map {{"captured_at",data["updated"]},{"quotas",rows.ToArray()}};
        }
        static Map ReadAntigravity()
        {
            long now=Now();
            Map data=ParseAntigravity(Snapshot("SPECTRA","antigravity-usage.json"),
                Snapshot("SPECTRA","antigravity-cli-usage.json"),now);
            var live=liveModels;
            if(live!=null && (Unix(live["captured_at"])??0)>=(Unix(data["updated"])??0)) {
                var direct=ParseAntigravity(null,live,now);
                if(direct["updated"]!=null) {
                    direct["source"]="Antigravity CLI";
                    return direct;
                }
            }
            return data;
        }

        internal static Map ParseAntigravity(Map desktop,Map cli,long now)
        {
            // A snapshot is a single measurement. Never mix periods from different captures.
            long latest=0;
            var result=new Map {
                {"updated",null},{"source","SPECTRA"},{"quotas",new Map[0]},
                {"reason","최근 24시간 내 유효한 잔여량이 없습니다. SPECTRA에서 Antigravity 사용량을 갱신하세요."}
            };
            foreach(var data in new[]{desktop,cli}) {
                long captured=Unix(At(data,"captured_at"))??0;
                if(captured<=latest || captured>now || now-captured>86400) continue;
                var quotas=At(data,"quotas") as System.Collections.IList;
                if(quotas==null) continue;
                var values=new Dictionary<string,Map>();
                foreach(var entry in quotas) {
                    var item=entry as Map;
                    var group=At(item,"group") as string;
                    var period=At(item,"period") as string;
                    if(group!="gemini" && group!="claude-gpt")continue;
                    if(period!="rolling" && period!="weekly")continue;
                    var left=Number(At(item,"remaining"));
                    var rawReset=At(item,"resets_at");
                    var reset=Unix(rawReset);
                    if(!left.HasValue || left<0 || left>100)continue;
                    if(rawReset!=null && (!reset.HasValue || reset<=now))continue;
                    values[group+"/"+period]=new Map {
                        {"group",group},{"period",period},{"remaining",left.Value},{"reset",reset}
                    };
                }
                if(values.Count==0)continue;
                latest=captured;
                result["updated"]=captured;
                result["source"]=data==desktop?"SPECTRA":"SPECTRA CLI";
                result["reason"]="";
                result["quotas"]=new List<Map>(values.Values).ToArray();
            }
            return result;
        }

        internal static Dictionary<string,string> ModelLimits(out string stamp)
        {
            return FormatModelLimits(ReadAntigravity(),out stamp);
        }

        internal static Dictionary<string,string> FormatModelLimits(Map data,out string stamp)
        {
            stamp="모델별 잔여량";
            var rows=new Dictionary<string,string>();
            if(data["updated"]==null)return rows;
            stamp=data["source"]+"  ·  "+
                DateTimeOffset.FromUnixTimeSeconds((long)data["updated"]).ToLocalTime().ToString("M/d HH:mm")+" 기준";
            foreach(var item in (Map[])data["quotas"]) {
                string key=((string)item["group"]=="gemini"?"Gemini":"Claude / GPT")+
                    ((string)item["period"]=="weekly"?" · 주간":" · 단기");
                rows[key]=((decimal)item["remaining"]).ToString("0.##")+"% 남음"+(item["reset"]!=null?
                    "   ·   "+DateTimeOffset.FromUnixTimeSeconds((long)item["reset"]).ToLocalTime().ToString("M/d HH:mm")+" 갱신":"");
            }
            return rows;
        }
        static Map Empty(string reason)
        {
            return new Map {
                { "shortLeft", null }, { "shortMinutes", null }, { "shortReset", null },
                { "weekLeft", null }, { "weekReset", null }, { "reason", reason }, { "updated", null }
            };
        }

        internal static Map Decode(string json)
        {
            return new JavaScriptSerializer { MaxJsonLength = 1024 * 1024, RecursionLimit = 30 }
                .DeserializeObject(json) as Map;
        }
        internal static object At(Map m, string key)
        {
            object obj;
            return m != null && m.TryGetValue(key, out obj) ? obj : null;
        }
        internal static decimal? Number(object value)
        {
            if (value is int || value is long || value is decimal || value is double) {
                try { return Convert.ToDecimal(value); }
                catch(OverflowException) { return null; }
            }
            return null;
        }
        internal static long? Unix(object value)
        {
            decimal? n = Number(value);
            if (!n.HasValue || n < 1 || n > 253402300799L || n % 1 != 0) return null;
            return (long)n;
        }

        static void Window(Map result, object usedValue, object resetValue, int minutes, long now)
        {
            decimal? used = Number(usedValue);
            long? reset = Unix(resetValue);
            if (used == null || used < 0 || used > 100 || reset == null || reset <= now) return;
            string key = minutes == Week ? "week" : "short";
            if (result[key + "Left"] != null) return;
            result[key + "Left"] = 100m - used.Value;
            result[key + "Reset"] = reset;
            if (key == "short") result["shortMinutes"] = minutes;
            result["reason"] = "";
        }

        internal static object ParseClaude(Map snapshot, long now)
        {
            Map result = Empty("Claude Code의 다음 응답 후 다시 확인하세요.");
            long? recorded = Unix(At(snapshot, "updated"));
            if (!recorded.HasValue || recorded > now + 60) return result;
            result["updated"] = recorded;
            Window(result, At(snapshot, "shortUsed"), At(snapshot, "shortReset"), 300, now);
            // Claude can return a measured percentage and an explicit null reset before a window starts.
            // Bound its freshness separately. Never use the freshness deadline as a provider reset.
            if(snapshot.ContainsKey("shortReset") && snapshot["shortReset"]==null && now-recorded.Value<300) {
                var used=Number(At(snapshot,"shortUsed"));
                if(used.HasValue && used.Value>=0 && used.Value<=100) {
                    result["shortLeft"]=100m-used.Value;
                    result["shortMinutes"]=300;
                    result["reason"]="";
                }
            }
            Window(result, At(snapshot, "weekUsed"), At(snapshot, "weekReset"), Week, now);
            return result;
        }

        internal static object ParseCodex(Map data, long now)
        {
            Map result = Empty("현재 계정에서 유효한 Codex 한도를 제공하지 않았습니다.");
            // New and compatibility views may contain different subsets of windows.
            // Prefer the named bucket. Never substitute another product's quota.
            AddCodexWindows(result, At(At(data, "rateLimitsByLimitId") as Map, "codex") as Map, now);
            AddCodexWindows(result, At(data, "rateLimits") as Map, now);
            if(result["shortLeft"] != null || result["weekLeft"] != null) result["updated"] = now;
            return result;
        }

        static void AddCodexWindows(Map result, Map bucket, long now)
        {
            object id = At(bucket, "limitId");
            if (bucket == null || (id != null && id as string != "codex")) return;
            // A weekly-only account may put its weekly limit in primary.
            foreach (string name in new[] { "primary", "secondary" })
            {
                Map w = At(bucket, name) as Map;
                decimal? minutes = Number(At(w, "windowDurationMins"));
                if (!minutes.HasValue || minutes < 1 || minutes > Week || minutes % 1 != 0) continue;
                Window(result, At(w, "usedPercent"), At(w, "resetsAt"), (int)minutes, now);
            }
        }

        // Look up the signed Store package by its family instead of searching PATH or invoking a shell.
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        static extern int GetPackagesByPackageFamily(string family, ref uint count, [Out] IntPtr[] names,
            ref uint length, IntPtr buffer);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        static extern int GetPackagePathByFullName(string fullName, ref uint length, StringBuilder path);

        static string PackagedCli()
        {
            uint count = 0, length = 0;
            const int MoreSpace = 122;
            if (GetPackagesByPackageFamily(Family, ref count, null, ref length, IntPtr.Zero) != MoreSpace ||
                count == 0 || count > 128 || length > 65536) return null;
            var names = new IntPtr[count];
            IntPtr buf = Marshal.AllocHGlobal((int)length * 2);
            try
            {
                if (GetPackagesByPackageFamily(Family, ref count, names, ref length, buf) != 0) return null;
                for (int i = 0; i < count; i++)
                {
                    var path = new StringBuilder(4096);
                    uint size = (uint)path.Capacity;
                    if (GetPackagePathByFullName(Marshal.PtrToStringUni(names[i]), ref size, path) != 0) continue;
                    string exe = Path.Combine(path.ToString(), "app", "resources", "codex.exe");
                    if (File.Exists(exe)) return exe;
                }
                return null;
            }
            finally { Marshal.FreeHGlobal(buf); }
        }

        internal static string FindCli()
        {
            string packaged = PackagedCli();
            if (packaged != null) return packaged;
            string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "npm", "node_modules", "@openai");
            string arch = "x86_64-pc-windows-msvc";
            foreach (string package in new[] { Path.Combine(root, "codex", "node_modules", "@openai", "codex-win32-x64"),
                Path.Combine(root, "codex-win32-x64"), Path.Combine(root, "codex") })
            {
                foreach (string folder in new[] { "bin", "codex" })
                {
                    string exe = Path.Combine(package, "vendor", arch, folder, "codex.exe");
                    if (File.Exists(exe)) return exe;
                }
            }
            return null;
        }

        static object QueryCodex()
        {
            string exe = FindCli();
            if (exe == null) return Empty("Codex 앱 또는 공식 npm CLI 설치가 필요합니다.");
            using (Process p = new Process())
            {
                p.StartInfo = new ProcessStartInfo(exe, "app-server --listen stdio://") {
                    WorkingDirectory = Path.GetDirectoryName(exe), CreateNoWindow = true, UseShellExecute = false,
                    RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
                    StandardOutputEncoding = Encoding.UTF8
                };
                if (!p.Start()) return Empty("Codex CLI를 시작하지 못했습니다.");
                try
                {
                    p.ErrorDataReceived += delegate { };
                    p.BeginErrorReadLine();
                    // Requests are ASCII JSON. No credentials or arbitrary strings are sent.
                    return Exchange(p.StandardOutput, p.StandardInput, Stopwatch.StartNew());
                }
                finally
                {
                    try { p.StandardInput.Close(); } catch (IOException) { }
                    if (!p.WaitForExit(1200))
                    {
                        try { p.Kill(); } catch (InvalidOperationException) { }
                        p.WaitForExit(500);
                    }
                }
            }
        }

        internal static object Exchange(TextReader reader, TextWriter writer, Stopwatch clock)
        {
                    writer.WriteLine(@"{""id"":1,""method"":""initialize"",""params"":{""clientInfo"":{""name"":""mydesk"",""title"":""MyDesk"",""version"":""0.4.3""}}}");
            writer.Flush();
            for (int id = 1; id <= 2; )
            {
                int remaining = TimeoutMs - (int)clock.ElapsedMilliseconds;
                if (remaining <= 0) throw new TimeoutException();
                var task = reader.ReadLineAsync();
                if (!task.Wait(remaining)) throw new TimeoutException();
                if (task.Result == null) throw new EndOfStreamException();
                Map message = Decode(task.Result);
                if (!Object.Equals(At(message, "id"), id) || At(message, "method") != null) continue;
                if (At(message, "error") != null || !(At(message, "result") is Map))
                    return Empty("Codex가 요청을 거절했습니다. ChatGPT 로그인과 CLI 버전을 확인하세요.");
                if (id == 2) return ParseCodex((Map)message["result"], Now());
                writer.WriteLine(@"{""method"":""initialized"",""params"":{}}");
                writer.WriteLine(@"{""id"":2,""method"":""account/rateLimits/read""}");
                writer.Flush();
                id++;
            }
            return Empty("한도 응답이 없습니다.");
        }
    }
}
