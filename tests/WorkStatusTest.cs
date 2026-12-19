using System;
using System.Diagnostics;
using System.Linq;
using System.Threading.Tasks;
using MyDesk;

// Exercise the shipping read-only collectors. Do not print titles, text, IDs or images.
internal class WorkStatusTest
{
    static int Main()
    {
        int failures=0;
        foreach(var id in new[]{"codex","antigravity","claude"}) {
            var windows=Controls.WorkWindows(id,null);
            Console.WriteLine("{0}: windows={1}",id,windows.Count);
            if(windows.Count==0) failures++;
            foreach(var w in windows) {
                var timer=Stopwatch.StartNew();
                try {
                    var task=Task.Run(()=>VisibleTasks.Read(w.Handle,w.ProcessId,id));
                    if(!task.Wait(8000)) {Console.WriteLine("reader timeout");failures++;continue;}
                    var snap=task.Result;
                    Console.WriteLine("  minimized={0}, state={1}, rows={2}, known={3}, elapsed={4}ms",
                        w.Minimized,snap.Status,snap.Rows.Count,
                        snap.Rows.Count(x=>x.Status!="상태 미확인"),timer.ElapsedMilliseconds);
                    if(snap.Rows.Count==0 && snap.Status=="상태 미확인")failures++;
                } catch(Exception e){Console.WriteLine("  "+e.GetBaseException().GetType().Name);failures++;}
            }
        }
        return failures==0?0:2;
    }
}
