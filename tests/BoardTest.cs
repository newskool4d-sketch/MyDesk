using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using Map=System.Collections.Generic.Dictionary<string,object>;
using MyDesk;

class BoardTest
{
    static void Check(bool ok,string label){if(!ok) throw new Exception(label);}
    static void PaintFixture(WorkBoard board)
    {
        // A fully off-screen form can be clipped out of WM_PAINT by Windows.
        // Exercise the same paint path without exposing a real user's desktop.
        using(var surface=new Bitmap(board.Width,board.Height))
            board.DrawToBitmap(surface,board.ClientRectangle);
    }
    [STAThread] static int Main(string[] args)
    {
        try {return RunChecks(args);}
        catch(Exception ex) {
            Console.WriteLine("Error {0} {1}",ex.GetType().Name,ex.HResult);
            try{Console.WriteLine(ex.Message);Console.WriteLine(ex.StackTrace);}catch{}
            return 1;
        }
    }
    static int RunChecks(string[] args)
    {
        var rows=CodexThreads.Parse(new Map{{"data",new object[]{
            new Map{{"preview","sensitive"},{"updatedAt",1777777777},{"status",new Map{{"type","notLoaded"}}}},
            new Map{{"name","B"},{"status",new Map{{"type","active"},{"activeFlags",new[]{"waitingOnApproval"}}}}},
            new Map{{"name","C"},{"status",new Map{{"type","idle"}}}},
            new Map{{"name","D"},{"status",new Map{{"type","active"},{"activeFlags",new[]{"waitingOnUserInput"}}}}}
        }}});
        Check(rows.Count==4 && !rows[0].Title.Contains("sensitive") && rows[0].Status.StartsWith("상태 미확인") && rows[0].Status.Contains("갱신") &&
              rows[1].Status=="승인 대기" && rows[2].Status=="유휴" && rows[3].Status=="입력 대기","thread status");
        var past=new List<TaskRow>{new TaskRow{Title="리뷰",Status="상태 미확인   ·   갱신 12:30"}};
        var live=new List<TaskRow>{new TaskRow{Title="리뷰",Status="진행 중"}};
        Check(WorkBoard.WithLiveStatus(past,live)[0].Status=="진행 중   ·   갱신 12:30" &&
            past[0].Status.StartsWith("상태 미확인"),"unique, temporary live status");
        live.Add(live[0]);
        Check(WorkBoard.WithLiveStatus(past,live)[0]==past[0],"ignore duplicate titles");
        var data=Limits.ParseSpectraClaude(new Map{{"captured_at",999},{"five_hour",new Map{{"resets_at",1050},{"used_percentage",12.5m}}},
            {"seven_day",new Map{{"resets_at",1000},{"used_percentage",30}}}},1000);
        Check((decimal)data["shortLeft"]==87.5m && data["weekLeft"]==null,"Claude inversion/expiry");
        Check(Controls.CodexDesktop(@"C:\Program Files\WindowsApps\OpenAI.Codex_9\app\ChatGPT.exe") &&
            !Controls.CodexDesktop(@"C:\Program Files\WindowsApps\OpenAI.ChatGPT-Desktop_9\app\ChatGPT.exe"),"package separation");
        Check(!Controls.IsWorkApp("browser") && Controls.IsWorkApp("antigravity"),"id restriction");
        Check(LivePreview.Fit(new Rectangle(0,0,800,600),new Size(1600,900))==new Rectangle(0,75,800,450),"ratio");
        Console.WriteLine("PASS thread labels, expiry, package and aspect ratio");
        if(Array.IndexOf(args,"--installed")>=0) {
            string stamp;
            var count=Limits.ModelLimits(out stamp).Count;
            var q=(Map)Limits.Read("claude");
            Console.WriteLine("Claude source={0} short={1} weekly={2} model buckets={3} Antigravity exe={4}",
                q.ContainsKey("source")?"SPECTRA":"direct",q["shortLeft"]!=null,q["weekLeft"]!=null,count,
                Controls.ResolveExecutable("antigravity")!=null);
            foreach(var app in new[]{"codex","claude","antigravity","chatgpt"}) {
                Console.WriteLine("{0}: {1} windows",app,Controls.WorkWindows(app,null).Count);
            }
        }
        if(Array.IndexOf(args,"--recent")>=0) {
            try {
                var summaries=CodexThreads.Read();
                Console.WriteLine("Recent metadata: count={0}, titled={1}, knownStatus={2}",summaries.Count,
                    summaries.FindAll(x=>!x.Title.StartsWith("제목 없는 작업 ")).Count,
                    summaries.FindAll(x=>!x.Status.StartsWith("상태 미확인")).Count);
            } catch(Exception ex) {
                Console.WriteLine("Recent metadata failed: "+ex.GetType().Name);return 2;
            }
        }
        if(Array.IndexOf(args,"--mock-window")<0) return 0;
        Console.WriteLine("Initializing test UI");
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
        Application.EnableVisualStyles();
        using(var source=new Form {Text="Synthetic source",ShowInTaskbar=false,Size=new Size(600,400),
                StartPosition=FormStartPosition.Manual,Location=new Point(-8000,-8000)}) {
            source.Show();
            Console.WriteLine("Synthetic source ready");
            var item=new Controls.WorkWindow{Handle=source.Handle,ProcessId=Process.GetCurrentProcess().Id,Title="샘플 작업"};
            var windows=new List<Controls.WorkWindow>{item};
            using(var board=new WorkBoard("codex",()=>windows,()=>{throw new Exception("launch");},
                (h,p,a)=>new TaskSnapshot{Status="진행 중",Rows=rows})) {
                board.Bounds=new Rectangle(-7200,-8000,1194,834);
                board.Show();
                Console.WriteLine("Board ready");
                Application.DoEvents();PaintFixture(board);
                Check(board.PreviewActive,"live DWM preview");
                board.Size=new Size(926,428);PaintFixture(board);Check(board.PreviewActive,"phone landscape");
                board.Size=new Size(2778,1284);PaintFixture(board);Check(board.PreviewActive,"phone landscape 3x");
                board.Size=new Size(428,926);PaintFixture(board);Check(board.PreviewActive,"portrait");
                item.Minimized=true;PaintFixture(board);Check(!board.PreviewActive,"minimized");
                board.Close();
                Console.WriteLine("PASS synthetic DWM window (landscape, portrait, minimized)");
            }
        }
        return 0;
    }
}
