using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Window=MyDesk.Controls.WorkWindow;

namespace MyDesk
{
    // Return only aggregate counters. Never retain titles, bodies or task lists.
    internal sealed class AiOverview
    {
        internal sealed class Counts
        {
            public string id;
            public int running,waiting,ended,unknown,windows;
            internal void Add(string status)
            {
                switch(status) {
                    case "진행 중":running++;break;
                    case "대기 중":case "승인 대기":case "입력 대기":waiting++;break;
                    case "응답 종료":case "완료":ended++;break;
                    default:unknown++;break;
                }
            }
        }
        static readonly string[] apps={"codex","claude","antigravity"};
        readonly Func<string,List<Window>> enumerate;
        readonly Func<IntPtr,int,string,TaskSnapshot> scan;
        readonly int timeout;
        readonly object gate=new object();
        readonly Task<Counts>[] jobs=new Task<Counts>[apps.Length];
        DateTime started;
        // Accessed only by the single Antigravity reader.
        Dictionary<Tuple<IntPtr,int>,TaskSnapshot> previous=new Dictionary<Tuple<IntPtr,int>,TaskSnapshot>();
        internal AiOverview():this(app=>Controls.WorkWindows(app,null),VisibleTasks.Read,2300){}
        internal AiOverview(Func<string,List<Window>> enumerate,Func<IntPtr,int,string,TaskSnapshot> scan,int timeout)
        {
            this.enumerate=enumerate;this.scan=scan;this.timeout=timeout;
        }
        internal object Read()
        {
            Task<Counts>[] pending;
            lock(gate) {
                if((DateTime.UtcNow-started).TotalMilliseconds>=1000) {
                    started=DateTime.UtcNow;
                    for(int i=0;i<apps.Length;i++) {
                        if(jobs[i]!=null && !jobs[i].IsCompleted)continue;
                        string app=apps[i];
                        jobs[i]=Task.Run(()=>Collect(app));
                    }
                }
                pending=(Task<Counts>[])jobs.Clone();
            }
            // A stalled UIA provider can consume only one slot for its app.
            Task.WaitAll(pending,timeout);
            return pending.Select((job,i)=>job.Status==TaskStatus.RanToCompletion?
                job.Result:new Counts{id=apps[i],unknown=1}).ToArray();
        }
        Counts Collect(string app)
        {
            var result=new Counts{id=app};
            var seen=new HashSet<IntPtr>();
            var next=new Dictionary<Tuple<IntPtr,int>,TaskSnapshot>();
            try {
                foreach(var window in enumerate(app)) {
                    if(window==null || window.Handle==IntPtr.Zero || !seen.Add(window.Handle))continue;
                    result.windows++;
                    if(window.Minimized){result.unknown++;continue;}
                    TaskSnapshot data;
                    try {data=scan(window.Handle,window.ProcessId,app);}
                    catch(Exception){result.unknown++;continue;}
                    if(data==null){result.unknown++;continue;}
                    if(app=="antigravity") {
                        var key=Tuple.Create(window.Handle,window.ProcessId);
                        TaskSnapshot last;
                        previous.TryGetValue(key,out last);
                        AntigravityView.Track(data,last,DateTime.UtcNow);
                        if(data.Route!=null)next[key]=new TaskSnapshot{
                            Route=data.Route,Seen=data.Seen,Since=data.Since,Status=data.Status,Settling=data.Settling
                        };
                    }
                    foreach(var row in data.Rows)result.Add(row.Status);
                    if(data.Rows.Count==0 || (app=="antigravity" && data.Status!="상태 미확인" &&
                       !data.Rows.Any(r=>r.Current || r.Route==data.Route && data.Route!=null)))result.Add(data.Status);
                }
            } catch(Exception){result.unknown++;}
            if(app=="antigravity")previous=next;
            return result;
        }
    }
}
