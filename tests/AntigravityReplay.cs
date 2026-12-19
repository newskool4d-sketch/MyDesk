using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;
using MyDesk;

// Deliberately no AI client, app launcher, or real conversation data.
class AntigravityReplay
{
    static TaskSnapshot Frame(int index)
    {
        var snap=new TaskSnapshot{Route="synthetic",Composer=true,Ready=true,
            Caption=AntigravityView.Heading("Conversation: 태블릿 알림 문구 작성 예시")};
        for(int i=0;i<10;i++)snap.Rows.Add(new TaskRow{Title="작업 예시 "+(i+1),Route="demo"+i,Status="상태 미확인"});
        snap.Rows.Add(new TaskRow{Title="Project: demo",Status="상태 미확인"});
        snap.Rows.Add(new TaskRow{Title="메뉴",Status="상태 미확인"});
        var label=index<3?"Cancel (Ctrl+D)":"";
        AntigravityView.Resolve(snap,false,true,AntigravityView.CancelGeneration(label),false);
        AntigravityView.Match(snap);
        snap.Rows=VisibleTasks.Order(snap.Rows);
        if(snap.Rows.Count!=11 || !snap.Rows[0].Current || snap.Rows[1].Status!="상태 미확인")
            throw new Exception("row isolation");
        return snap;
    }
    [STAThread] static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        var target=IpadDisplay.Find();
        if(target==null || target.Primary){Console.WriteLine("no connected iPad");return 1;}
        using(var source=new Form {Text="MyDesk 표시 테스트",ShowInTaskbar=false,Size=new Size(800,480),
            BackColor=Color.FromArgb(22,35,56),ForeColor=Color.White,FormBorderStyle=FormBorderStyle.None,
            StartPosition=FormStartPosition.Manual,Location=new Point(-8000,-8000)}) {
            var caption=new Label{Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleCenter,
                Text="MyDesk 표시 테스트\r\n\r\n실제 요청 없이 상태를 재현하고 있습니다.",
                Font=new Font("맑은 고딕",18)};
            source.Controls.Add(caption);
            source.Show();
            var window=new Controls.WorkWindow{Handle=source.Handle,ProcessId=Process.GetCurrentProcess().Id,
                Title="표시 테스트  /  예시 데이터"};
            int reads=0;
            var observed=new List<string>();
            using(var board=new WorkBoard("antigravity",()=>new List<Controls.WorkWindow>{window},
                ()=>{throw new Exception("No launch allowed");},(h,p,a)=>Frame(Interlocked.Increment(ref reads)))) {
                board.Bounds=target.Bounds;
                board.Show();
                var timer=Stopwatch.StartNew();
                while(!board.IsDisposed && timer.Elapsed.TotalSeconds<12) {
                    Application.DoEvents();
                    if(board.IsDisposed)break;
                    string line=board.AccessibleName??"";
                    foreach(string stage in new[]{"진행 중","종료 확인 중","응답 종료"}) {
                        if(board.Visible && board.PreviewActive && board.Bounds==target.Bounds &&
                           line.Contains("목록 11개 · 상태 확인 1개") && line.Contains("선택 대화 "+stage) &&
                           line.Contains(target.DeviceName) && !observed.Contains(stage)) {
                            observed.Add(stage);
                            Console.WriteLine("REPLAY "+line);
                        }
                    }
                    if(observed.Count==3 && timer.Elapsed.TotalSeconds>=6)break;
                    Thread.Sleep(25);
                }
                if(!board.IsDisposed)board.Close();
            }
            source.Close();
            return String.Join(",",observed)=="진행 중,종료 확인 중,응답 종료"?0:2;
        }
    }
}
