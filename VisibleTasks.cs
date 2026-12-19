using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Automation;

namespace MyDesk
{
    internal sealed class TaskRow
    {
        internal string Title, Status;
        internal bool Current;
        internal string Route;
    }

    internal sealed class TaskSnapshot
    {
        internal string Status="상태 미확인";
        internal string Route;
        internal bool Composer,Ready,Settling;
        internal string Caption;
        internal DateTime Seen,Since;
#if AG_VIEW_TEST
        internal int Buttons,Bars;
        internal HashSet<string> Signals=new HashSet<string>();
#endif
        internal List<TaskRow> Rows=new List<TaskRow>();
    }

    // One instance per sample. Never inspect composer values, transcripts or
    // cookies. Compare the app's /c/<id> routes only inside the active window.
    internal static class AntigravityView
    {
        static readonly Regex Route=new Regex(@"^https?://([^/?#\s@]+)/c/([a-f0-9-]{36})/?(?:[?#].*)?$",RegexOptions.IgnoreCase);
        internal static string Conversation(string value)
        {
            if(String.IsNullOrEmpty(value) || value.Length>2048)return null;
            var m=Route.Match(value);
            Guid id;
            if(!m.Success || !Guid.TryParseExact(m.Groups[2].Value,"D",out id))return null;
            return m.Groups[1].Value.ToLowerInvariant()+"/"+id.ToString("D");
        }
        internal static string RouteOf(AutomationElement el)
        {
            var role=el.Current.ControlType;
            if(role!=ControlType.Document && role!=ControlType.Hyperlink)return null;
            return Conversation(el.GetCurrentPropertyValue(ValuePattern.ValueProperty,true) as string);
        }
        static readonly Condition Signals=new AndCondition(
            new PropertyCondition(AutomationElement.IsOffscreenProperty,false),
            new OrCondition(Array.ConvertAll(new[]{ControlType.Document,ControlType.Button,
                ControlType.ComboBox,ControlType.ProgressBar,ControlType.StatusBar},
                v=>(Condition)new PropertyCondition(AutomationElement.ControlTypeProperty,v))));
        static string Normal(string text)
        {
            return Regex.Replace((text??"").Trim(),@"\s*(?:\((?:esc|escape|ctrl\+enter)\)|[·,]\s*esc)$","",RegexOptions.IgnoreCase).TrimEnd().ToLowerInvariant();
        }
        internal static bool IsStop(string name)
        {
            switch(Normal(name)) {
                case "stop":case "stop agent":case "stop generation":case "stop generating":
                case "stop response":case "stop conversation":case "stop execution":
                case "stop streaming":case "stop processing":case "cancel generation":
                case "cancel response":case "cancel agent":case "cancel execution":
                case "cancel current generation":case "cancel current request":
                case "stop current response":case "stop current generation":
                case "중지":case "생성 중지":case "작업 중지":case "응답 중지":case "생성 중단":
                case "응답 중단":case "작업 중단":case "응답 생성 중지":return true;
                default:return false;
            }
        }
        // A generic Cancel belongs to many unrelated dialogs. Match the exact
        // composer shortcut seen on the Windows desktop UI, only on a chat page.
        internal static bool CancelGeneration(string label)
        {
            return Regex.IsMatch((label??"").Trim(),@"^(?:Cancel|취소)\s*\(\s*(?:Ctrl|Control)\s*\+\s*D\s*\)$",RegexOptions.IgnoreCase);
        }
        internal static string Heading(string label)
        {
            var match=Regex.Match(label??"",@"^(?:Conversation|대화)\s*:\s*(.{1,150})$",RegexOptions.IgnoreCase);
            if(!match.Success)return null;
            var row=VisibleTasks.Parse(match.Groups[1].Value,"");
            return row==null?null:row.Title;
        }
        internal static void Resolve(TaskSnapshot s,bool stop,bool model,bool shortcut,bool working)
        {
            if(s.Status!="상태 미확인")return;
            if((stop && (s.Composer||model||s.Route!=null)) ||
                (s.Route!=null && s.Composer && (shortcut || working)))s.Status="진행 중";
        }
        static readonly Condition WorkingHeading=new AndCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Text),
            new PropertyCondition(AutomationElement.IsOffscreenProperty,false),
            new OrCondition(new PropertyCondition(AutomationElement.LocalizedControlTypeProperty,"제목"),
                new PropertyCondition(AutomationElement.LocalizedControlTypeProperty,"heading")),
            new OrCondition(new PropertyCondition(AutomationElement.NameProperty,"Agent working"),
                new PropertyCondition(AutomationElement.NameProperty,"에이전트 작업 중")));
        internal static void Inspect(AutomationElement root,TaskSnapshot snap)
        {
            var req=new CacheRequest();
            foreach(var p in new[]{AutomationElement.ControlTypeProperty,AutomationElement.NameProperty,
                AutomationElement.HelpTextProperty,AutomationElement.IsEnabledProperty,
                AutomationElement.IsPasswordProperty})req.Add(p);
            AutomationElementCollection items;
            using(req.Activate())items=root.FindAll(TreeScope.Descendants,Signals);
            bool stop=false,model=false,conflict=false,shortcut=false;
            int headings=0;
            foreach(AutomationElement item in items) {
                var c=item.Cached;
                if(c.IsPassword)continue;
                if(c.ControlType==ControlType.Document) {
                    var key=RouteOf(item);
                    if(key!=null) {
                        if(snap.Route!=null && snap.Route!=key)conflict=true;
                        snap.Route=key;
                    }
                    continue;
                }
                string name=c.Name??"",tip=c.HelpText??"";
                bool button=c.ControlType==ControlType.Button;
                if(c.ControlType==ControlType.ComboBox && (name=="Message input" || name=="메시지 입력"))
                    snap.Composer=c.IsEnabled;
                if(button && name.StartsWith("Select model",StringComparison.OrdinalIgnoreCase))model=true;
                if(button && c.IsEnabled) {
                    if(IsStop(name)||IsStop(tip))stop=true;
                    if(CancelGeneration(name)||CancelGeneration(tip))shortcut=true;
                    var heading=Heading(name);
                    if(heading!=null) {snap.Caption=heading;headings++;}
                }
                if(button && c.IsEnabled && Regex.IsMatch(name,@"^(Start Voice mode|Record voice memo|Send|Send message|음성 모드 시작|보내기)$",RegexOptions.IgnoreCase))
                    snap.Ready=true;
#if AG_VIEW_TEST
                if(button) snap.Buttons++;
                if(c.ControlType==ControlType.ProgressBar)snap.Bars++;
                if(button || c.ControlType==ControlType.StatusBar || c.ControlType==ControlType.ProgressBar)
                    foreach(var flag in new[]{"cancel","stop","pause","send","resume","abort","voice","skip","interrupt","loading","working","generating","review","accept","reject","respond","allow","retry","thinking","running","pending","queue","continue","waiting","done","finish","중지","전송","취소","생성","대기","정지","실행"})
                        if(name.IndexOf(flag,StringComparison.OrdinalIgnoreCase)>=0 || tip.IndexOf(flag,StringComparison.OrdinalIgnoreCase)>=0)
                            snap.Signals.Add(flag+(c.IsEnabled?"":"-disabled"));
#endif
            }
            if(conflict)snap.Route=null;
            if(headings!=1 || snap.Route==null)snap.Caption=null;
            bool working=!stop && !shortcut && snap.Composer && snap.Route!=null &&
                root.FindFirst(TreeScope.Descendants,WorkingHeading)!=null;
            Resolve(snap,stop,model,shortcut,working);
        }
        internal static void Match(TaskSnapshot s)
        {
            if(s.Route==null)return;
            // Project links and buttons in the title bar are not conversations.
            s.Rows.RemoveAll(r=>r.Route==null);
            var matches=s.Rows.FindAll(r=>r.Route==s.Route);
            foreach(var r in s.Rows)r.Current=matches.Count==1 && r==matches[0];
            if(matches.Count==0) {
                // A new thread may be inside a collapsed project or absent from
                // the visible list until it is indexed. Pin its actual header.
                s.Rows.Insert(0,new TaskRow{Title=s.Caption??"현재 대화",Route=s.Route,
                    Current=true,Status=s.Status});
            }
        }
        // The end of a previously observed generation is not proof of success.
        internal static void Track(TaskSnapshot next,TaskSnapshot last,DateTime now)
        {
            const string unknown="상태 미확인";
            bool same=last!=null && next.Route!=null && last.Route==next.Route && (now-last.Seen).TotalSeconds<12;
            next.Seen=now;
            if(next.Status=="진행 중") {
                next.Since=same && last.Status=="진행 중"?last.Since:now;
            } else if(next.Status==unknown && same && next.Composer && next.Ready &&
                      (last.Status=="진행 중" || last.Settling || last.Status=="응답 종료")) {
                if(last.Status=="진행 중"){next.Settling=true;next.Status="종료 확인 중";}
                else next.Status="응답 종료";
            }
            if(next.Status!=unknown) {
                foreach(var row in next.Rows)
                    if(row.Current && row.Status==unknown)row.Status=next.Status;
            }
        }
    }

    // Called on demand by a background thread for the chosen application window.
    // Do not request document text, edit values or UIA interaction patterns.
    internal static class VisibleTasks
    {
        const string Unknown="상태 미확인";
        const RegexOptions Ignore=RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;
        static readonly Regex History=new Regex(
            @"^(?:(?:recent|all|past|my|pinned) )?(?:chats|conversations|threads|sessions|tasks|chat history|recents|(?:최근 |고정된 |모든 )?(?:대화|채팅|스레드|작업|세션)(?: 목록| 기록)?|최근 항목)$",Ignore);
        static readonly Regex Skip=new Regex(
            @"^(?:new (?:chat|thread|conversation|task|session|project)|search(?: chats?)?|settings|projects?|library|artifacts|customize|home|help|more|code|cowork|chat|skills|automations|connectors|show (?:all|more)|새 (?:채팅|대화|스레드|작업|세션|프로젝트)|검색|설정|프로젝트|홈|도움말|더 보기|모두 보기|보관함|메뉴|고정|핀 고정|삭제|이름 변경|스킬|자동화|코드|아티팩트|커넥터)$",Ignore);
        static readonly Regex ListId=new Regex(
            @"(?:^|[\s_-])(?:chat|thread|conversation|session|task)s?[-_]?(?:list|history|sidebar|nav|tree|recents?)(?:$|[\s_-])",Ignore);
        static readonly Regex ItemId=new Regex(
            @"(?:^|[\s_-])(?:chat|thread|conversation|session|task)[-_]?(?:row|item|link|entry)(?:$|[\s_-])",Ignore);

        internal static string StatusOf(string badge)
        {
            switch((badge??"").Trim().TrimEnd('.','…').ToLowerInvariant()) {
                case "진행 중": case "실행 중": case "생성 중": case "작업 중":
                case "running": case "working": case "in progress": case "generating": return "진행 중";
                case "승인 대기": case "승인 필요": case "awaiting approval":
                case "waiting for approval": case "needs approval": return "승인 대기";
                case "대기 중": case "queued": case "in queue": return "대기 중";
                case "입력 대기": case "waiting for input": case "awaiting input": return "입력 대기";
                case "완료": case "completed": case "done": return "완료";
                case "오류": case "실패": case "failed": case "error": return "오류";
                case "중지됨": case "취소됨": case "stopped": case "cancelled": return "중지됨";
                default: return Unknown;
            }
        }

        internal static TaskRow Parse(string label, string badge)
        {
            if(String.IsNullOrWhiteSpace(label) || label.Length>150) return null;
            string title=label.Trim();
            if(title.Length>96 || Regex.IsMatch(title,@"[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]") ||
               Skip.IsMatch(title) || History.IsMatch(title)) return null;
            // ItemStatus is separate metadata. A title is never evidence of progress.
            return new TaskRow { Title=title, Status=StatusOf(badge) };
        }

        internal static bool IsRow(ControlType type,string key,bool navigation,bool history)
        {
            if(!navigation && !history) return false;
            if(type==ControlType.Hyperlink || type==ControlType.ListItem || type==ControlType.TreeItem ||
               type==ControlType.TabItem || type==ControlType.DataItem) return true;
            return (history && type==ControlType.Button) || ItemId.IsMatch(key);
        }

        internal static bool LauncherLink(string app,ControlType type,string key)
        {
            // In Antigravity the global navigation and every workspace's
            // new-conversation shortcut are also links inside the navigation.
            if(app!="antigravity" || type!=ControlType.Hyperlink) return false;
            return key.IndexOf("sidebar",StringComparison.OrdinalIgnoreCase)>=0 &&
                   key.IndexOf("button",StringComparison.OrdinalIgnoreCase)>=0 &&
                   (key.IndexOf("group",StringComparison.OrdinalIgnoreCase)>=0 ||
                    key.IndexOf("icon",StringComparison.OrdinalIgnoreCase)>=0);
        }

        static Condition Buttons(params string[] labels)
        {
            return new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button),
                new PropertyCondition(AutomationElement.IsEnabledProperty,true),
                new PropertyCondition(AutomationElement.IsOffscreenProperty,false),
                new OrCondition(Array.ConvertAll(labels,x=>(Condition)new PropertyCondition(
                    AutomationElement.NameProperty,x,PropertyConditionFlags.IgnoreCase))));
        }

        static readonly Condition Stop=Buttons("Stop generating","Stop generation","Stop response",
            "Stop streaming","Stop agent","생성 중지","응답 중지","응답 생성 중지","작업 중지",
            "중지","Stop","Stop turn","Stop execution","Stop processing","Stop conversation","생성 중단","응답 중단","작업 중단");
        static readonly Condition Approve=Buttons("Allow once","Allow this time","Approve once",
            "이번만 허용","한 번만 허용","한 번만 승인","이번만 승인","Allow","Approve","승인","허용");
        static readonly Condition Decline=Buttons("Deny","Reject","Don't allow","거부","허용 안 함");

        // Only accept a separate badge or a known sidebar link accessibility suffix.
        // Free-form message text, title keywords and process CPU are not status signals.
        internal static TaskRow SidebarRow(string appId,ControlType role,string caption,string status)
        {
            string label=caption??"";
            if(appId=="claude" && role==ControlType.Hyperlink && label.Length<=150) {
                var match=Regex.Match(label,@"^(.+?)\s+(실행 중|작업 중|승인 대기|입력 대기|Running|In progress|Waiting for approval|Waiting for input)$",Ignore);
                if(match.Success) {
                    label=match.Groups[1].Value;
                    if(StatusOf(status)==Unknown) status=match.Groups[2].Value;
                }
            }
            return Parse(label,status);
        }
        static readonly AutomationProperty Aria=AutomationProperty.LookupById(30102);
        static readonly Condition RowElements=new OrCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.StatusBar),
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button),
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.ProgressBar));
        // A Codex row contains its own status bar. Never propagate an active
        // window's stop button to the other conversations in that window.
        static bool ReadRow(AutomationElement element,TaskRow row,bool requireThread)
        {
            int buttons=0;
            var hints=element.FindAll(TreeScope.Descendants,RowElements);
            foreach(AutomationElement hint in hints) {
                if(hint.Current.ControlType==ControlType.Button) {buttons++;continue;}
                if(hint.Current.IsOffscreen)continue;
                string state=StatusOf(hint.Current.Name);
                if(state!=Unknown) row.Status=state;
            }
            return !requireThread || buttons>=2 || row.Status!=Unknown;
        }

        static bool CurrentItem(AutomationElement item)
        {
            object selected=item.GetCurrentPropertyValue(SelectionItemPattern.IsSelectedProperty,true);
            if(Object.Equals(selected,true))return true;
            string aria=Aria==null ? null : item.GetCurrentPropertyValue(Aria,true) as string;
            return Regex.IsMatch(aria??"", @"(?:^|;)(?:current=(?:page|true)|selected=true)(?:;|$)",Ignore);
        }


        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);

        internal static TaskSnapshot Read(IntPtr hwnd, int pid, string appId)
        {
            var result=new TaskSnapshot();
            int owner;
            if(hwnd==IntPtr.Zero || pid<=0 || (appId!="codex" && appId!="claude" && appId!="antigravity") ||
               GetWindowThreadProcessId(hwnd,out owner)==0 || owner!=pid) return result;
            try {
                var root=AutomationElement.FromHandle(hwnd);
                if(root==null || root.Current.ProcessId!=pid || root.Current.IsOffscreen) return result;
                var scan=new Scan(appId);
                // Search exact visible controls before traversing the sidebar. A long
                // transcript can otherwise exhaust the tree-walk budget first.
                if(root.FindFirst(TreeScope.Descendants,Approve)!=null && root.FindFirst(TreeScope.Descendants,Decline)!=null)
                    scan.Result.Status="승인 대기";
                else if(root.FindFirst(TreeScope.Descendants,Stop)!=null)
                    scan.Result.Status="진행 중";
                if(appId=="antigravity")AntigravityView.Inspect(root,scan.Result);
                scan.Visit(root,0,false,false);
                if(appId=="antigravity") {
                    AntigravityView.Match(scan.Result);
                }
                TaskRow current=null; int count=0;
                foreach(var row in scan.Result.Rows)if(row.Current){current=row;count++;}
                if(count==1 && current.Status==Unknown)current.Status=scan.Result.Status;
                if(scan.Result.Status==Unknown && count==1 && current.Status!=Unknown)scan.Result.Status=current.Status;
                if(GetWindowThreadProcessId(hwnd,out owner)==0 || owner!=pid)return result;
                scan.Result.Rows=Order(scan.Result.Rows);
                return scan.Result;
            }
            catch(ElementNotAvailableException) {}
            catch(InvalidOperationException) {}
            catch(UnauthorizedAccessException) {}
            catch(ArgumentException) {}
            catch(COMException) {}
            return result;
        }

        internal static List<TaskRow> Order(List<TaskRow> rows)
        {
            var arranged=new List<TaskRow>();
            foreach(string state in new[]{"승인 대기","입력 대기","진행 중","대기 중"})
                arranged.AddRange(rows.FindAll(r=>r.Status==state));
            arranged.AddRange(rows.FindAll(r=>r.Current && !arranged.Contains(r)));
            arranged.AddRange(rows.FindAll(r=>!arranged.Contains(r)));
            return arranged;
        }

        sealed class Scan
        {
            internal readonly TaskSnapshot Result=new TaskSnapshot();
            readonly Stopwatch timer=new Stopwatch();
            readonly CacheRequest cache=new CacheRequest();
            int remaining=260;

            readonly string app;
            internal Scan(string appId)
            {
                app=appId;
                foreach(var prop in new[]{AutomationElement.ControlTypeProperty,AutomationElement.IsOffscreenProperty,
                    AutomationElement.IsPasswordProperty,AutomationElement.AutomationIdProperty,
                    AutomationElement.ClassNameProperty,AutomationElement.LocalizedControlTypeProperty}) cache.Add(prop);
            }

            internal void Visit(AutomationElement parent,int depth,bool navigation,bool history)
            {
                if(depth==0)timer.Start();
                if(depth>=22 || remaining<1 || timer.ElapsedMilliseconds>2600) return;
                var walker=TreeWalker.ControlViewWalker;
                for(var el=walker.GetFirstChild(parent,cache);el!=null;el=walker.GetNextSibling(el,cache)) {
                    if(--remaining<0 || timer.ElapsedMilliseconds>2600) break;
                    var c=el.Cached;
                    var type=c.ControlType;
                    if(c.IsOffscreen || c.IsPassword || type==ControlType.Edit || type==ControlType.Text ||
                       type==ControlType.Image || type==ControlType.Window) continue;
                    string key=c.AutomationId+" "+c.ClassName;
                    if(Regex.IsMatch(key,@"(?:message-body|chat-messages|transcript|message-list|markdown-body|terminal-screen)",Ignore)) continue;
                    if(Result.Rows.Count<24 && IsRow(type,key,navigation,history)) {
                        if(LauncherLink(app,type,key))continue;
                        if(app=="codex" && type==ControlType.Button && !ItemId.IsMatch(key))continue;
                        var row=SidebarRow(app,type,el.Current.Name,el.Current.ItemStatus);
                        if(row!=null) {
                            if(!ReadRow(el,row,app=="codex" && type==ControlType.ListItem)) continue;
                            row.Current=CurrentItem(el);
                            if(app=="antigravity" && type==ControlType.Hyperlink)
                                row.Route=AntigravityView.RouteOf(el);
                            Result.Rows.Add(row); continue;
                        }
                    }
                    if(type==ControlType.Button || type==ControlType.Hyperlink) continue;
                    bool list=type==ControlType.List || type==ControlType.Tree || type==ControlType.Tab;
                    bool group=type==ControlType.Group || type==ControlType.Pane;
                    bool nav=navigation || Regex.IsMatch(c.LocalizedControlType??"",@"^(navigation|탐색|탐색 영역)$",Ignore) ||
                        Regex.IsMatch(key,@"(?:^|[\s_-])sidebar(?:$|[\s_-])",Ignore);
                    bool section=history || ListId.IsMatch(key) || ((list || (nav && group)) && History.IsMatch(el.Current.Name??""));
                    if(section || nav || type==ControlType.Document || group || list || type==ControlType.Custom ||
                       type==ControlType.ToolBar || type==ControlType.ListItem)
                        Visit(el,depth+1,nav,section);
                }
            }
        }
    }
}
