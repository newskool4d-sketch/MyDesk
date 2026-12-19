using System;
using System.Windows.Automation;
using MyDesk;

internal static class VisibleTasksTest
{
    static int count;
    static void Assert(bool match) {
        if(!match) throw new Exception("Case "+(count+1));
        count++;
    }

    public static void Main()
    {
        var unknown=VisibleTasks.Read(IntPtr.Zero,0,"codex");
        Assert(unknown.Rows.Count==0 && unknown.Status=="상태 미확인");
        Assert(VisibleTasks.Read(new IntPtr(1),1,"browser").Rows.Count==0);
        Assert(VisibleTasks.Parse(null,"done")==null);
        Assert(VisibleTasks.Parse("새 대화","running")==null);
        Assert(VisibleTasks.Parse("Search chats","")==null);
        Assert(VisibleTasks.Parse("한 줄\n두 줄","")==null);
        Assert(VisibleTasks.Parse(new string('x',97),"")==null);
        Assert(VisibleTasks.Parse("완료 보고 양식","").Status=="상태 미확인");
        Assert(VisibleTasks.Parse("Working","").Status=="상태 미확인");
        Assert(VisibleTasks.Parse("진행 확인","Not completed").Status=="상태 미확인");
        Assert(VisibleTasks.Parse("자료 정리","진행 중…").Status=="진행 중");
        Assert(VisibleTasks.Parse("자료 정리","Awaiting approval").Status=="승인 대기");
        Assert(VisibleTasks.Parse("자료 정리","Waiting for input").Status=="입력 대기");
        Assert(VisibleTasks.Parse("자료 정리","Completed").Status=="완료");
        Assert(VisibleTasks.Parse("자료 정리","Failed").Status=="오류");
        Assert(VisibleTasks.Parse("자료 정리","Stopped").Status=="중지됨");
        Assert(VisibleTasks.IsRow(ControlType.Hyperlink,"",true,false));
        Assert(VisibleTasks.IsRow(ControlType.Button,"",false,true));
        Assert(!VisibleTasks.IsRow(ControlType.Button,"",true,false));
        Assert(!VisibleTasks.IsRow(ControlType.ListItem,"chat-item",false,false));
        Assert(!VisibleTasks.IsRow(ControlType.Hyperlink,"",false,false));
        Assert(VisibleTasks.IsRow(ControlType.Group,"thread-item",true,false));
        var active=VisibleTasks.SidebarRow("claude",ControlType.Hyperlink,"검토 실행 중","");
        Assert(active.Title=="검토" && active.Status=="진행 중");
        Assert(VisibleTasks.SidebarRow("codex",ControlType.ListItem,"검토 실행 중","").Status=="상태 미확인");
        Assert(VisibleTasks.SidebarRow("claude",ControlType.Hyperlink,"검토 실행 중","승인 대기").Status=="승인 대기");
        Assert(VisibleTasks.SidebarRow("claude",ControlType.Hyperlink,"검토 실행 중단","").Status=="상태 미확인");
        var sorted=VisibleTasks.Order(new System.Collections.Generic.List<TaskRow>{
            VisibleTasks.Parse("일반",""), active, VisibleTasks.Parse("승인","승인 대기"),VisibleTasks.Parse("기타","")});
        Assert(sorted[0].Status=="승인 대기" && sorted[1]==active && sorted[2].Title=="일반" && sorted[3].Title=="기타");
        Assert(VisibleTasks.LauncherLink("antigravity",ControlType.Hyperlink,"sidebar-item icon button"));
        Assert(VisibleTasks.LauncherLink("antigravity",ControlType.Hyperlink,"group sidebar-item button"));
        Assert(!VisibleTasks.LauncherLink("antigravity",ControlType.Hyperlink,"item button"));
        Assert(!VisibleTasks.LauncherLink("claude",ControlType.Hyperlink,"sidebar-item icon button"));
        string id=Guid.NewGuid().ToString("D");
        string route=AntigravityView.Conversation("https://app.invalid/c/"+id+"?preview=omit");
        Assert(route=="app.invalid/"+id);
        Assert(AntigravityView.Conversation("https://app.invalid/?goto=/c/"+id)==null);
        Assert(AntigravityView.Conversation("https://app.invalid/c/test")==null);
        Assert(AntigravityView.Conversation("https://other.invalid/c/"+id)!=route);
        Assert(AntigravityView.IsStop("Stop generating (Esc)") && !AntigravityView.IsStop("Stop notifications"));
        var now=DateTime.UtcNow;
        var run=new TaskSnapshot{Route=route,Status="진행 중"};
        run.Rows.Add(new TaskRow{Title="제목",Route="other",Status="상태 미확인"});
        run.Rows.Add(new TaskRow{Title="제목",Route=route,Status="상태 미확인"});
        AntigravityView.Match(run);
        AntigravityView.Track(run,null,now);
        Assert(!run.Rows[0].Current && run.Rows[0].Status=="상태 미확인");
        Assert(run.Rows[1].Current && run.Rows[1].Status=="진행 중");
        var second=new TaskSnapshot{Route=route,Status="진행 중"};
        AntigravityView.Track(second,run,now.AddSeconds(2));
        Assert(second.Since==now);
        var unlinked=new TaskSnapshot{Route="other",Composer=true,Ready=true};
        AntigravityView.Track(unlinked,run,now.AddSeconds(1));
        Assert(!unlinked.Settling);
        var neither=new TaskSnapshot{Route=route,Composer=false,Ready=true};
        AntigravityView.Track(neither,run,now.AddSeconds(1));
        Assert(!neither.Settling);
        var idle=new TaskSnapshot{Route=route,Composer=true,Ready=true};
        AntigravityView.Track(idle,run,now.AddSeconds(1));
        Assert(idle.Settling && idle.Status=="종료 확인 중");
        var end=new TaskSnapshot{Route=route,Composer=true,Ready=true};
        AntigravityView.Track(end,idle,now.AddSeconds(3));
        Assert(end.Status=="응답 종료");
        var stale=new TaskSnapshot{Route=route,Composer=true,Ready=true};
        AntigravityView.Track(stale,run,now.AddSeconds(40));
        Assert(!stale.Settling && stale.Status=="상태 미확인");
        run.Rows.Add(new TaskRow{Title="다른 제목",Route=route});
        AntigravityView.Match(run);
        Assert(!run.Rows.Exists(x=>x.Current));
        Assert(AntigravityView.CancelGeneration("Cancel (Ctrl+D)"));
        Assert(!AntigravityView.CancelGeneration("Cancel"));
        Assert(!AntigravityView.CancelGeneration("Cancel (Ctrl+X)"));
        Assert(!AntigravityView.CancelGeneration("Project Cancel (Ctrl+D)"));
        var home=new TaskSnapshot{Composer=true};
        AntigravityView.Resolve(home,false,false,true,true);
        Assert(home.Status=="상태 미확인");
        var missing=new TaskSnapshot{Route=route,Composer=true,Ready=true,
            Caption=AntigravityView.Heading("Conversation: 샘플 작업")};
        missing.Rows.Add(new TaskRow{Title="Project: demo"});
        missing.Rows.Add(new TaskRow{Title="샘플 작업",Route="other",Status="상태 미확인"});
        AntigravityView.Resolve(missing,false,true,AntigravityView.CancelGeneration("Cancel (Ctrl+D)"),false);
        AntigravityView.Match(missing);
        Assert(missing.Rows.Count==2 && missing.Rows[0].Current && missing.Rows[0].Title=="샘플 작업");
        Assert(missing.Rows[0].Status=="진행 중" && missing.Rows[1].Status=="상태 미확인");
        var headingOnly=new TaskSnapshot{Route=route,Composer=true};
        AntigravityView.Resolve(headingOnly,false,false,false,true);
        Assert(headingOnly.Status=="진행 중");
        var pending=new TaskSnapshot{Route=route,Composer=true,Status="승인 대기"};
        AntigravityView.Resolve(pending,false,true,true,false);
        Assert(pending.Status=="승인 대기");
        var settled=new TaskSnapshot{Route=route,Composer=true,Ready=true};
        AntigravityView.Match(settled);
        AntigravityView.Track(settled,null,now);
        Assert(settled.Rows.Count==1 && settled.Status=="상태 미확인");
        Console.WriteLine("PASS: {0} synthetic visible-task checks",count);
    }
}
