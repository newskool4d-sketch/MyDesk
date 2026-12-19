using System;
using System.Diagnostics;
using System.Linq;
using System.Threading;
using MyDesk;

// Opt-in integration test. Print control categories and counts only.
class AntigravityWatch
{
    static int Main(string[] args)
    {
        int seconds=args.Length>0?Math.Min(180,Math.Max(1,int.Parse(args[0]))):1;
        var windows=Controls.WorkWindows("antigravity",null).Where(w=>!w.Ide).ToList();
        if(windows.Count!=1) {Console.WriteLine("Expected one Antigravity window");return 1;}
        var window=windows[0];
        var t=Stopwatch.StartNew();
        TaskSnapshot last=null;
        string prev="";
        int samples=0,active=0,matched=0,ended=0;
        do {
            var snap=VisibleTasks.Read(window.Handle,window.ProcessId,"antigravity");
            AntigravityView.Track(snap,last,DateTime.UtcNow);
            string state=String.Format("{0} rows={1}, linked={2}, doc={3}, current={4}, input={5}, ready={6}, buttons={7}, bars={8}, controls={9}",
                snap.Status,snap.Rows.Count,snap.Rows.Count(r=>r.Route!=null),snap.Route!=null,
                snap.Rows.Count(r=>r.Current),snap.Composer,snap.Ready,snap.Buttons,snap.Bars,
                String.Join(",",snap.Signals.OrderBy(s=>s)));
            if(state!=prev) Console.WriteLine("+{0}s {1}",(int)t.Elapsed.TotalSeconds,state);
            if(snap.Status=="진행 중")active++;
            if(snap.Rows.Any(r=>r.Current && r.Status=="진행 중"))matched++;
            if(snap.Status=="응답 종료")ended++;
            samples++;
            prev=state; last=snap;
            if(seconds==1 || ended>=3)break;
            Thread.Sleep(550);
        }while(t.Elapsed.TotalSeconds<seconds);
        Console.WriteLine("samples={0} running={1} linkedRunning={2} ended={3}",samples,active,matched,ended);
        return seconds>1 && (active==0 || matched==0 || ended==0)?2:0;
    }
}
