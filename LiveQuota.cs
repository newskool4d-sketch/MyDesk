using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Map = System.Collections.Generic.Dictionary<string,object>;

namespace MyDesk
{
    // One schedule per provider. File reads do not advance either clock.
    internal sealed class QuotaFeed
    {
        internal readonly string Id;
        internal readonly int Period;
        long measured, attempted, retryAt;
        int failures;

        internal QuotaFeed(string id)
        {
            Id=id;
            Period=id=="claude"?120:60;
        }

        internal int WaitSeconds(long now,bool requested)
        {
            if(now<measured-60 || now<attempted-60) {
                attempted=measured=retryAt=0;
                failures=0;
            }
            int interval=requested?Period/2:Period;
            long due=Math.Max(retryAt,Math.Max(attempted,measured)+interval);
            return (int)Math.Max(0,due-now);
        }

        internal void Begin(long now){ attempted=now; }

        internal void Fail(long now)
        {
            retryAt=now+Math.Min(1800,Period*(1L<<Math.Min(5,failures)));
            if(failures<6)failures++;
        }

        internal bool Accept(Map data,long now,bool local)
        {
            long stamp=Limits.Unix(Limits.At(data,"updated"))??0;
            if(stamp<=0 || stamp>now+10 || stamp<measured || (local && stamp==measured))return false;
            if(Id=="antigravity") {
                var rows=Limits.At(data,"quotas") as IList;
                if(rows==null || rows.Count==0)return false;
            } else if(Limits.At(data,"shortLeft")==null && Limits.At(data,"weekLeft")==null)return false;
            measured=stamp;
            if(!local || now-stamp<Period) { failures=0;retryAt=0; }
            return true;
        }
    }

    internal static class LiveQuota
    {
        internal static Map Query(string id)
        {
            if(id=="codex")return (Map)Limits.Read("codex");
            if(id!="claude" && id!="antigravity")throw new ArgumentException("provider");
            bool ag=id=="antigravity";
            string root=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string exe=ag?Path.Combine(root,"agy","bin","agy.exe"):
                Path.Combine(root,"SPECTRA","spectra-native.exe");
            if(!File.Exists(exe))return Error(ag?"Antigravity CLI(agy)가 필요합니다.":
                "실시간 조회에는 SPECTRA가 필요합니다. Claude Code 상태 표시줄 기록은 계속 확인합니다.");
            if(ag && !SupportsUsage(Run(exe,"--version",6000,1024)))
                return Error("Antigravity CLI 1.5.22 이상에서 사용량을 조회할 수 있습니다.");
            long started=Now();
            Map raw=Limits.Decode(Run(exe,ag?"usage --json":"--provider-snapshot claude",ag?22000:35000,1024*1024));
            long now=Now();
            Map result=ag?AgyQuota.Parse(raw,now):ParseClaude(raw,started,now);
            if(result==null)return Error(ag?"Antigravity CLI에서 새 한도를 받지 못했습니다. 로그인 상태를 확인하세요.":
                "SPECTRA가 Claude의 최신 한도를 받지 못했습니다. 잠시 후 자동으로 다시 확인합니다.");
            return result;
        }

        internal static long Now(){return DateTimeOffset.UtcNow.ToUnixTimeSeconds();}
        static Map Error(string reason){return new Map {{"reason",reason}};}

        // Never pass "usage" as a positional prompt on older CLI releases.
        internal static bool SupportsUsage(string version)
        {
            Version parsed;
            return Version.TryParse(version.Trim().TrimStart('v'),out parsed) && parsed>=new Version(1,5,22);
        }

        internal static Map ParseClaude(Map response,long started,long now)
        {
            if(Limits.At(response,"providerId") as string!="claude" ||
               Limits.At(response,"connectionState") as string!="connected" ||
               Limits.At(response,"liveFailure")!=null)return null;
            long stamp=Limits.Unix(Limits.At(response,"lastSyncedAt"))??0;
            if(stamp<started-2 || stamp>now+2)return null;
            var windows=Limits.At(response,"windows") as IList;
            if(windows==null)return null;
            var snapshot=new Map {{"updated",stamp}};
            foreach(var raw in windows) {
                var item=raw as Map;
                if(Limits.At(item,"modelGroupId")!=null)continue;
                string kind=Limits.At(item,"id") as string;
                if(kind!="rolling" && kind!="weekly")continue;
                string key=kind=="rolling"?"short":"week";
                var left=Limits.Number(Limits.At(item,"remainingPercent"));
                var reset=Limits.Unix(Limits.At(item,"resetsAt"));
                bool undated=kind=="rolling" && item.ContainsKey("resetsAt") && item["resetsAt"]==null;
                if(!left.HasValue || left<0 || left>100 || (!undated && (!reset.HasValue || reset<=now)))continue;
                snapshot[key+"Used"]=100m-left.Value;
                snapshot[key+"Reset"]=reset;
            }
            var result=(Map)Limits.ParseClaude(snapshot,now);
            if(result["shortLeft"]==null && result["weekLeft"]==null)return null;
            result["source"]="SPECTRA";
            return result;
        }

        // Only fixed commands in their own install directory, never a prompt or user path.
        // Drain both pipes concurrently. Ignore diagnostics and keep a bounded JSON payload.
        static string Run(string exe,string args,int timeout,int limit)
        {
            using(var proc=new Process()) {
                proc.StartInfo=new ProcessStartInfo(exe,args) {
                    WorkingDirectory=Path.GetDirectoryName(exe),UseShellExecute=false,CreateNoWindow=true,
                    RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
                    StandardOutputEncoding=Encoding.UTF8
                };
                if(!proc.Start())throw new IOException();
                try {
                    proc.StandardInput.Close();
                    var output=Drain(proc.StandardOutput,limit);
                    var errors=Drain(proc.StandardError,0);
                    if(!proc.WaitForExit(timeout) || !Task.WaitAll(new Task[]{output,errors},1500))
                        throw new TimeoutException();
                    if(proc.ExitCode!=0 || String.IsNullOrWhiteSpace(output.Result))throw new InvalidDataException();
                    return output.Result;
                } finally {
                    try {if(!proc.HasExited){proc.Kill();proc.WaitForExit(500);}}
                    catch(InvalidOperationException){}
                }
            }
        }
        static async Task<string> Drain(TextReader stream,int limit)
        {
            var buffer=new char[4096];
            var result=new StringBuilder();
            bool overflow=false;
            int n;
            while((n=await stream.ReadAsync(buffer,0,buffer.Length).ConfigureAwait(false))!=0) {
                if(result.Length+n>limit)overflow=true;
                if(!overflow)result.Append(buffer,0,n);
            }
            return overflow?null:result.ToString();
        }
    }
}
