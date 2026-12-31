using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace MyDesk
{
    // The client selects a short-lived entry from this process's last inventory.
    // Neither the handle, the process ID nor a path is accepted from the client.
    internal static class DeskWindows
    {
        static readonly int OwnPid=Process.GetCurrentProcess().Id;
        static readonly Dictionary<string,string> Labels=new Dictionary<string,string>{
            {"hwp","한글"},{"excel","Excel"},{"ppt","PowerPoint"},{"note","메모장"},
            {"calc","계산기"},{"explorer","탐색기"},{"browser","브라우저"},{"codex","Codex"},
            {"chatgpt","ChatGPT"},{"claude","Claude"},{"antigravity","Antigravity"},{"obsidian","Obsidian"}
        };
        internal sealed class Entry
        {
            internal IntPtr Handle,ChildHandle;
            internal int Pid,ChildPid;
            internal long Start,ChildStart;
            internal string App,Class;
            internal bool Matches(Entry other)
            {
                return other!=null && Handle==other.Handle && Pid==other.Pid && Start==other.Start &&
                    ChildHandle==other.ChildHandle && ChildPid==other.ChildPid && ChildStart==other.ChildStart &&
                    App==other.App && Class==other.Class;
            }
        }
        internal sealed class Ticket
        {
            internal Entry Target;
            internal DateTime Expires;
            internal string Id=Guid.NewGuid().ToString("N");
        }
        internal sealed class Inventory
        {
            readonly Dictionary<string,Ticket> tickets=new Dictionary<string,Ticket>();
            internal void Prune(IEnumerable<Entry> windows,DateTime now)
            {
                foreach(var t in tickets.Values.ToArray())
                    if(t.Expires<=now || !windows.Any(t.Target.Matches))tickets.Remove(t.Id);
            }
            internal string Issue(Entry current,DateTime now)
            {
                var t=tickets.Values.FirstOrDefault(x=>x.Expires>now && x.Target.Matches(current));
                if(t==null){t=new Ticket{Target=current};tickets.Add(t.Id,t);}
                t.Expires=now.AddMinutes(10);
                return t.Id;
            }
            internal Ticket Resolve(string id,DateTime now)
            {
                Ticket t;
                if(id==null || !tickets.TryGetValue(id,out t) || t.Expires<=now)
                    throw new InvalidOperationException("창 목록을 새로 고친 뒤 다시 선택하세요.");
                return t;
            }
        }
        static readonly Inventory Usb=new Inventory(),Wireless=new Inventory();

        static bool AllowedWindow(string cls,string title)
        {
            if(string.IsNullOrWhiteSpace(title)||string.IsNullOrEmpty(cls)||cls=="#32770"||
                cls=="tooltips_class32"||cls=="screenClass")return false;
            foreach(string marker in new[]{"로그인","암호","비밀번호","본인 인증","인증서","보안 경고",
                "password","sign in","log in","login","authentication","verification","inprivate","시크릿 모드"})
                if(title.IndexOf(marker,StringComparison.OrdinalIgnoreCase)>=0)return false;
            return true;
        }
        internal static string Identify(string process,string cls,string title,string path)
        {
            if(!AllowedWindow(cls,title))return null;
            switch(process.ToLowerInvariant()){
                case "hwp":return cls.StartsWith("Hwp",StringComparison.OrdinalIgnoreCase)?"hwp":null;
                case "excel":return cls=="XLMAIN"?"excel":null;
                case "powerpnt":return cls=="PPTFrameClass"?"ppt":null;
                case "notepad":return cls=="Notepad"?"note":null;
                case "calculatorapp":case "calculator":return "calc";
                case "explorer":return cls=="CabinetWClass"?"explorer":null;
                case "chrome":case "msedge":case "brave":case "whale":
                    return cls=="Chrome_WidgetWin_1"?"browser":null;
                case "firefox":return cls=="MozillaWindowClass"?"browser":null;
                case "codex":return path!=null&&!path.EndsWith(@"\resources\codex.exe",StringComparison.OrdinalIgnoreCase)?"codex":null;
                case "chatgpt":return Controls.CodexDesktop(path)?"codex":"chatgpt";
                case "claude":return "claude";
                case "antigravity":case "antigravity ide":return "antigravity";
                case "obsidian":return "obsidian";
                default:return null;
            }
        }
        static string ClassOf(IntPtr handle)
        {
            var s=new StringBuilder(160);
            return GetClassName(handle,s,s.Capacity)>0?s.ToString():"";
        }
        // On Windows 10 an ApplicationFrameHost window can contain the
        // Calculator. Only the actual calculator child identifies such a frame.
        static bool IsCalculatorFrame(Entry frame)
        {
            EnumChildWindows(frame.Handle,delegate(IntPtr child,IntPtr data){
                int pid;
                if(ClassOf(child)!="Windows.UI.Core.CoreWindow"||
                    GetWindowThreadProcessId(child,out pid)==0||pid==frame.Pid||!IsWindowVisible(child))return true;
                try{
                    using(var p=Process.GetProcessById(pid)){
                        string name=p.ProcessName.ToLowerInvariant();
                        if(name!="calculatorapp"&&name!="calculator")return true;
                        frame.ChildStart=p.StartTime.ToFileTimeUtc();
                        frame.ChildPid=pid;
                        frame.ChildHandle=child;
                        return false;
                    }
                }catch(ArgumentException){}catch(InvalidOperationException){}catch(Win32Exception){}
                 catch(UnauthorizedAccessException){}catch(System.Security.SecurityException){}
                return true;
            },IntPtr.Zero);
            return frame.ChildPid!=0;
        }
        static Entry Inspect(IntPtr hwnd,out string title)
        {
            title="";
            int pid,cloaked;
            if(!IsWindowVisible(hwnd)||!IsWindowEnabled(hwnd)||GetWindow(hwnd,4)!=IntPtr.Zero||
               (GetWindowLong(hwnd,-20)&0x80)!=0||GetWindowThreadProcessId(hwnd,out pid)==0||
               pid==0||pid==OwnPid||DwmGetWindowAttribute(hwnd,14,out cloaked,4)!=0||cloaked!=0)return null;
            var text=new StringBuilder(512);
            if(GetWindowText(hwnd,text,text.Capacity)<1)return null;
            title=text.ToString();
            try{
                using(var p=Process.GetProcessById(pid)){
                    string name=p.ProcessName,cls=ClassOf(hwnd);
                    if(name.Equals("ApplicationFrameHost",StringComparison.OrdinalIgnoreCase)&&cls=="ApplicationFrameWindow"){
                        if(!AllowedWindow(cls,title))return null;
                        var frame=new Entry{Handle=hwnd,Pid=pid,Start=p.StartTime.ToFileTimeUtc(),App="calc",Class=cls};
                        return IsCalculatorFrame(frame)?frame:null;
                    }
                    string path=null;
                    if(name.Equals("ChatGPT",StringComparison.OrdinalIgnoreCase)||
                        name.Equals("Codex",StringComparison.OrdinalIgnoreCase)){
                        var module=p.MainModule;
                        if(module==null)return null;
                        path=module.FileName;
                    }
                    string app=Identify(name,cls,title,path);
                    if(app!=null)return new Entry{Handle=hwnd,Pid=pid,Start=p.StartTime.ToFileTimeUtc(),App=app,Class=cls};
                }
            }catch(Exception ex){
                if(!(ex is ArgumentException||ex is Win32Exception||ex is InvalidOperationException||
                     ex is UnauthorizedAccessException||ex is System.Security.SecurityException))throw;
            }
            return null;
        }
        internal sealed class Item
        {
            public string id,app,label;
        }
        internal static string Caption(string app,string title,bool wireless,int index)
        {
            if(wireless)return Labels[app]+" "+index;
            int n=Math.Min(96,title.Length);
            if(n>0&&char.IsHighSurrogate(title[n-1]))n--;
            return Labels[app]+" · "+title.Substring(0,n);
        }
        static Item[] Enumerate(bool wireless)
        {
            var inventory=wireless?Wireless:Usb;
            var entries=new Dictionary<Entry,string>();
            EnumWindows(delegate(IntPtr hwnd,IntPtr data){
                string title;
                var e=Inspect(hwnd,out title);
                if(e!=null)entries.Add(e,wireless?"":title);
                return true;
            },IntPtr.Zero);
            lock(inventory){
                var now=DateTime.UtcNow;
                inventory.Prune(entries.Keys,now);
                return entries.Keys.GroupBy(e=>e.App).OrderBy(g=>g.Key)
                    .SelectMany(g=>g.OrderBy(e=>e.Handle.ToInt64()).Select((e,i)=>new Item{
                        app=e.App,id=inventory.Issue(e,now),label=Caption(e.App,entries[e],wireless,i+1)
                    })).ToArray();
            }
        }
        internal static object List(bool wireless){return Enumerate(wireless);}
        internal static string FindUnique(string app,bool wireless)
        {
            if(app==null||!Labels.ContainsKey(app))return null;
            var matches=Enumerate(wireless).Where(w=>w.app==app).ToArray();
            return matches.Length==1?matches[0].id:null;
        }
        static void Verify(Entry target)
        {
            string title;
            if(!target.Matches(Inspect(target.Handle,out title)))
                throw new InvalidOperationException("대상 창이 바뀌었습니다. 창 목록에서 다시 선택하세요.");
        }
        static Entry Target(string token,bool wireless)
        {
            var inventory=wireless?Wireless:Usb;
            lock(inventory){
                var ticket=inventory.Resolve(token,DateTime.UtcNow);
                Verify(ticket.Target);
                ticket.Expires=DateTime.UtcNow.AddMinutes(10);
                return ticket.Target;
            }
        }
        static void Activate(Entry window)
        {
            Controls.ShowWorkWindow(new Controls.WorkWindow{Handle=window.Handle,ProcessId=window.Pid});
            Verify(window);
        }
        static void State(Entry window,int state)
        {
            var h=window.Handle;
            if(ShowWindowAsync(h,state))
                for(int i=0;i<20;i++){
                    if((state==6?IsIconic(h):state==3?IsZoomed(h):!IsIconic(h)&&!IsZoomed(h))){
                        Verify(window);
                        return;
                    }
                    Thread.Sleep(12);
                }
            throw new InvalidOperationException("창 상태를 변경하지 못했습니다.");
        }
        internal static Rectangle Place(string action,Rectangle area,Size size)
        {
            if(action=="left")return new Rectangle(area.Left,area.Top,area.Width/2,area.Height);
            if(action=="right")return new Rectangle(area.Left+area.Width/2,area.Top,area.Width-area.Width/2,area.Height);
            if(action!="nextMonitor")throw new InvalidOperationException("지원하지 않는 창 동작입니다.");
            int w=Math.Min(size.Width,area.Width),h=Math.Min(size.Height,area.Height);
            return new Rectangle(area.Left+(area.Width-w)/2,area.Top+(area.Height-h)/2,w,h);
        }
        internal static void Arrange(string token,string action,bool wireless)
        {
            var window=Target(token,wireless);
            switch(action){
                case "focus":Activate(window);return;
                case "minimize":State(window,6);return;
                case "maximize":State(window,3);return;
                case "restore":State(window,9);return;
                case "left":case "right":case "nextMonitor":break;
                default:throw new InvalidOperationException("지원하지 않는 창 동작입니다.");
            }
            IntPtr hwnd=window.Handle;
            var screens=Screen.AllScreens;
            string name=Screen.FromHandle(hwnd).DeviceName;
            int index=Array.FindIndex(screens,s=>s.DeviceName==name);
            if(index<0 || (action=="nextMonitor"&&screens.Length<2))
                throw new InvalidOperationException("현재 사용할 수 있는 모니터를 확인하세요.");
            if(action=="nextMonitor")index=(index+1)%screens.Length;
            if(IsIconic(hwnd)||IsZoomed(hwnd))State(window,9);
            Rect rect;
            if(!GetWindowRect(hwnd,out rect))throw new InvalidOperationException("창 크기를 확인할 수 없습니다.");
            var area=Place(action,screens[index].WorkingArea,new Size(rect.right-rect.left,rect.bottom-rect.top));
            Verify(window);
            // SWP_ASYNCWINDOWPOS | SWP_NOACTIVATE | SWP_NOZORDER
            if(!SetWindowPos(hwnd,IntPtr.Zero,area.Left,area.Top,area.Width,area.Height,0x4014))
                throw new InvalidOperationException("Windows에서 창 배치를 거부했습니다.");
        }

        internal static int[] KeyCodes(string key)
        {
            if(key!=null && key.Length==1 && key[0]>='0' && key[0]<='9')return new[]{(int)key[0]};
            switch(key){
                case "00":return new[]{48,48};
                case "000":return new[]{48,48,48};
                case "dot":return new[]{0x6E};
                case "plus":return new[]{0x6B};
                case "minus":return new[]{0x6D};
                case "mul":return new[]{0x6A};
                case "div":return new[]{0x6F};
                case "back":return new[]{8};
                case "enter":return new[]{13};
                case "tab":return new[]{9};
                case "left":return new[]{0x25};
                case "right":return new[]{0x27};
                case "up":return new[]{0x26};
                case "down":return new[]{0x28};
                case "percent":return new[]{-'%'};
                default:throw new InvalidOperationException("지원하지 않는 숫자 키입니다.");
            }
        }
        internal static bool SafeText(string app,string text)
        {
            if(app!="excel"&&app!="note"&&app!="ppt"&&app!="hwp")return false;
            if(string.IsNullOrWhiteSpace(text)||text.Length>2048||
                text.Any(c=>char.IsControl(c)||c=='\u2028'||c=='\u2029'))return false;
            if(app=="excel"&&"=+-@".IndexOf(text.TrimStart()[0])>=0)return false;
            try{new UTF8Encoding(false,true).GetByteCount(text);return true;}
            catch(EncoderFallbackException){return false;}
        }
        internal static void Number(string token,string key,bool wireless)
        {
            var target=Target(token,wireless);
            if(target.App!="excel"&&target.App!="calc")
                throw new InvalidOperationException("Excel 또는 계산기를 선택하세요.");
            Send(target,KeyCodes(key));
        }
        internal static void Insert(string token,string text,bool wireless)
        {
            var target=Target(token,wireless);
            if(!SafeText(target.App,text))throw new InvalidOperationException("문서와 한 줄 문구를 확인하세요. Excel 수식은 입력할 수 없습니다.");
            Send(target,text.Select(c=>-c).ToArray());
        }
        internal static bool Editing(string app,string cls)
        {
            switch(app){
                case "excel":return cls=="EXCEL7"||cls=="EXCEL6";
                case "note":return cls=="Edit"||cls.StartsWith("RichEdit",StringComparison.OrdinalIgnoreCase);
                case "ppt":return cls=="paneClassDC"||cls=="paneClass";
                case "hwp":return cls.StartsWith("Hwp",StringComparison.OrdinalIgnoreCase);
                case "calc":return cls.Length>0&&cls!="#32770";
                default:return false;
            }
        }
        // A hosted Calculator can receive keyboard focus in a different
        // process from its top-level ApplicationFrameWindow.
        internal static bool InputOwner(Entry window,IntPtr active,IntPtr focus,int pid,int flags)
        {
            if(focus==IntPtr.Zero || pid==0 || (flags&0x1E)!=0)return false;
            if(window.App=="calc" && window.ChildHandle!=IntPtr.Zero)
                return (active==window.Handle || active==window.ChildHandle) &&
                    focus==window.ChildHandle && pid==window.ChildPid;
            return active==window.Handle && pid==window.Pid;
        }
        static IntPtr Focus(Entry window,bool wait=false)
        {
            int pid;
            bool calc=window.App=="calc";
            // The foreground handle can switch before the child receives focus.
            // Wait only for that transition. Never resend a key or change targets.
            int tries=calc&&wait?21:1;
            for(int i=0;i<tries;i++){
                if(i>0)Thread.Sleep(12);
                if(GetForegroundWindow()!=window.Handle || IsIconic(window.Handle))break;
                var info=new GuiInfo{size=Marshal.SizeOf(typeof(GuiInfo))};
                if(!GetGUIThreadInfo(0,ref info) || info.focus==IntPtr.Zero)continue;
                if((info.flags&0x1E)!=0 || GetAncestor(info.focus,2)!=window.Handle ||
                   GetWindowThreadProcessId(info.focus,out pid)==0)break;
                if(!InputOwner(window,info.active,info.focus,pid,info.flags))continue;
                if(!Editing(window.App,ClassOf(info.focus)) ||
                   (window.App=="note"&&(GetWindowLong(info.focus,-16)&0x20)!=0))break;
                return info.focus;
            }
            throw new InvalidOperationException(calc?"PC에서 계산기 메뉴를 닫고 숫자 버튼을 선택한 뒤 다시 시도하세요.":
                "PC에서 문서의 입력 위치를 먼저 선택하세요.");
        }
        static void Send(Entry window,int[] codes)
        {
            // Negative values are literal UTF-16 units, never key names or shortcuts.
            var batch=new Input[codes.Length*2];
            for(int i=0;i<codes.Length;i++){
                int code=codes[i];
                Input stroke=code<0?new Input{type=1,scan=(ushort)-code,flags=4}:
                    new Input{type=1,key=(ushort)code,flags=(code>=0x25&&code<=0x28||code==0x6F)?1u:0u};
                batch[2*i]=stroke;
                stroke.flags|=2;
                batch[2*i+1]=stroke;
            }
            Activate(window);
            var focus=Focus(window,true);
            foreach(int vk in new[]{0x10,0x11,0x12,0x5B,0x5C})
                if(GetAsyncKeyState(vk)<0)throw new InvalidOperationException("보조키를 놓고 다시 시도하세요.");
            Verify(window);
            if(Focus(window)!=focus||IsIconic(window.Handle)||GetForegroundWindow()!=window.Handle)
                throw new InvalidOperationException("입력 대상이 변경되었습니다.");
            if(SendInput((uint)batch.Length,batch,Marshal.SizeOf(typeof(Input)))!=batch.Length)
                throw new InvalidOperationException("입력이 완료되지 않았습니다. PC에서 확인하세요.");
        }
        [StructLayout(LayoutKind.Sequential)]
        struct Rect{internal int left,top,right,bottom;}
        [StructLayout(LayoutKind.Sequential)]
        struct GuiInfo{
            internal int size,flags;
            internal IntPtr active,focus,capture,menu,move,caret;
            internal Rect cursor;
        }
        [StructLayout(LayoutKind.Explicit,Size=40)]
        struct Input{
            [FieldOffset(0)]internal uint type;
            [FieldOffset(8)]internal ushort key;
            [FieldOffset(10)]internal ushort scan;
            [FieldOffset(12)]internal uint flags;
        }
        delegate bool Callback(IntPtr hwnd,IntPtr data);
        [DllImport("user32.dll")]static extern bool EnumWindows(Callback callback,IntPtr data);
        [DllImport("user32.dll")]static extern bool EnumChildWindows(IntPtr parent,Callback callback,IntPtr data);
        [DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr hwnd);
        [DllImport("user32.dll")]static extern bool IsWindowEnabled(IntPtr hwnd);
        [DllImport("user32.dll")]static extern IntPtr GetWindow(IntPtr hwnd,uint cmd);
        [DllImport("user32.dll")]static extern int GetWindowLong(IntPtr hwnd,int index);
        [DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr hwnd,out int pid);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetWindowText(IntPtr hwnd,StringBuilder text,int length);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetClassName(IntPtr hwnd,StringBuilder text,int length);
        [DllImport("dwmapi.dll")]static extern int DwmGetWindowAttribute(IntPtr hwnd,int attribute,out int value,int size);
        [DllImport("user32.dll")]static extern bool ShowWindowAsync(IntPtr hwnd,int state);
        [DllImport("user32.dll")]static extern bool IsIconic(IntPtr hwnd);
        [DllImport("user32.dll")]static extern bool IsZoomed(IntPtr hwnd);
        [DllImport("user32.dll")]static extern bool GetWindowRect(IntPtr hwnd,out Rect rect);
        [DllImport("user32.dll")]static extern bool SetWindowPos(IntPtr hwnd,IntPtr after,int x,int y,int w,int h,uint flags);
        [DllImport("user32.dll")]static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")]static extern IntPtr GetAncestor(IntPtr hwnd,uint flag);
        [DllImport("user32.dll")]static extern bool GetGUIThreadInfo(uint id,ref GuiInfo info);
        [DllImport("user32.dll")]static extern short GetAsyncKeyState(int key);
        [DllImport("user32.dll")]static extern uint SendInput(uint count,[In] Input[] input,int size);
    }
}
