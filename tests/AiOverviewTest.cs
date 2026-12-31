using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;
using System.Web.Script.Serialization;
using MyDesk;
using Window=MyDesk.Controls.WorkWindow;

internal static class AiOverviewTest
{
    static void Check(bool ok,string message){if(!ok)throw new Exception(message);}
    static AiOverview.Counts[] Read(AiOverview overview){return (AiOverview.Counts[])overview.Read();}
    static int Main()
    {
        var w=new Window{Handle=new IntPtr(42),ProcessId=174,Title="PRIVATE"};
        int phase=0;
        var reader=new AiOverview(app=>new List<Window>{w,w},(h,p,a)=>{
            if(a=="claude")throw new InvalidOperationException("PRIVATE");
            if(a=="antigravity")return new TaskSnapshot{Route="PRIVATE",Composer=true,Ready=true,
                Status=phase==0?"진행 중":"상태 미확인"};
            return new TaskSnapshot{Rows=new List<TaskRow>{
                new TaskRow{Status="진행 중",Title="PRIVATE"},new TaskRow{Status="완료"},
                new TaskRow{Status="승인 대기"},new TaskRow{Status="상태 미확인"},new TaskRow{Status="종료 확인 중"}}};
        },1400);
        var r=Read(reader);
        Check(r.Length==3 && r[0].windows==1 && r[0].running==1 && r[0].waiting==1 && r[0].ended==1 &&
            r[0].unknown==2 && r[1].unknown==1 && r[2].running==1,"statuses");
        Check(!new JavaScriptSerializer().Serialize(r).Contains("PRIVATE"),"payload");
        phase=1;Thread.Sleep(1050);
        Check(Read(reader)[2].unknown==1,"settling");
        Thread.Sleep(1050);
        Check(Read(reader)[2].ended==1,"confirmed response end");
        int calls=0;
        using(var release=new ManualResetEvent(false)) {
            var slow=new AiOverview(a=>new List<Window>{w},(h,p,a)=>{
                if(a=="codex"){Interlocked.Increment(ref calls);release.WaitOne(3000);}
                return new TaskSnapshot{Status="입력 대기"};
            },140);
            var timer=Stopwatch.StartNew();
            r=Read(slow);Read(slow);
            release.Set();
            Check(timer.ElapsedMilliseconds<1800 && calls==1 && r[0].unknown==1 && r[0].ended==0 &&
                r[1].waiting==1 && r[2].waiting==1,"timeout isolation");
        }
        Console.WriteLine("PASS aggregate AI counts, duplicate window, privacy, delayed completion, timeout");
        return 0;
    }
}
