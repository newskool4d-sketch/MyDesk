using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
using Map = System.Collections.Generic.Dictionary<string,object>;

namespace MyDesk
{
    // Only used when the user presses "최근 대화". No thread/read, resume or turns.
    internal static class CodexThreads
    {
        static object Get(Map map,string key)
        {
            object value;
            return map!=null && map.TryGetValue(key,out value) ? value : null;
        }

        internal static List<TaskRow> Parse(Map result)
        {
            var rows=new List<TaskRow>();
            var data=Get(result,"data") as IEnumerable;
            if(data==null) throw new InvalidDataException();
            foreach(var item in data) {
                var thread=item as Map;
                if(thread==null || rows.Count==20) break;
                string title=Get(thread,"name") as string;
                // The preview field may contain the user's original prompt.
                if(String.IsNullOrWhiteSpace(title)) title="제목 없는 작업 "+(rows.Count+1);
                var status=Get(thread,"status") as Map;
                string label="상태 미확인";
                switch(Get(status,"type") as string) {
                    case "active":
                        label="진행 중";
                        var flags=Get(status,"activeFlags") as IEnumerable;
                        if(flags!=null) foreach(var flag in flags) {
                            if(Object.Equals(flag,"waitingOnApproval")) { label="승인 대기";break; }
                            if(Object.Equals(flag,"waitingOnUserInput")) label="입력 대기";
                        }
                        break;
                    case "idle": label="유휴"; break;
                    case "systemError": label="오류"; break;
                }
                long updated;
                if(Int64.TryParse(Convert.ToString(Get(thread,"updatedAt")),out updated) &&
                    updated>0 && updated<253402214400L) {
                    label+="   ·   "+DateTimeOffset.FromUnixTimeSeconds(updated).ToLocalTime().ToString("M/d HH:mm")+" 갱신";
                }
                rows.Add(new TaskRow{Title=title.Replace('\r',' ').Replace('\n',' ').Trim(),Status=label});
            }
            return rows;
        }

        internal static List<TaskRow> Read()
        {
            string exe=Limits.FindCli();
            if(exe==null) throw new FileNotFoundException();
            using(var process=new Process()) {
                process.StartInfo=new ProcessStartInfo(exe,"app-server --listen stdio://") {
                    WorkingDirectory=Path.GetDirectoryName(exe),CreateNoWindow=true,UseShellExecute=false,
                    RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
                    StandardOutputEncoding=Encoding.UTF8
                };
                if(!process.Start()) throw new IOException();
                try {
                    process.ErrorDataReceived+=delegate {};
                    process.BeginErrorReadLine();
                    var json=new JavaScriptSerializer {MaxJsonLength=2*1024*1024,RecursionLimit=48};
                    var clock=Stopwatch.StartNew();
                    var writer=process.StandardInput;
                    writer.AutoFlush=true;
                    writer.WriteLine(@"{""id"":1,""method"":""initialize"",""params"":{""clientInfo"":{""name"":""mydesk"",""version"":""0.2.0""}}}");
                    for(int id=1;id<=2;) {
                        int remaining=18000-(int)clock.ElapsedMilliseconds;
                        if(remaining<=0) throw new TimeoutException();
                        var next=process.StandardOutput.ReadLineAsync();
                        if(!next.Wait(remaining)) throw new TimeoutException();
                        if(next.Result==null) throw new EndOfStreamException();
                        var message=json.Deserialize<Map>(next.Result);
                        if(!Object.Equals(Get(message,"id"),id) || Get(message,"method")!=null) continue;
                        var result=Get(message,"result") as Map;
                        if(result==null) throw new InvalidDataException();
                        if(id==2) return Parse(result);
                        writer.WriteLine(@"{""method"":""initialized"",""params"":{}}");
                        writer.WriteLine(@"{""method"":""thread/list"",""id"":2,""params"":{""limit"":20,""sortKey"":""updated_at"",""archived"":false,""useStateDbOnly"":true}}");
                        id++;
                    }
                    throw new InvalidDataException();
                } finally {
                    try { process.StandardInput.Close(); } catch(IOException) {}
                    if(!process.WaitForExit(1200)) {
                        try { process.Kill(); } catch(InvalidOperationException) {}
                    }
                }
            }
        }
    }
}
