using System;
using System.Drawing;
using System.Web.Script.Serialization;
using MyDesk;

// Pure fixtures only. No window enumeration or real input dispatch.
internal static class DeskWindowsTest
{
    static int checks;
    static void Check(bool ok,string name)
    {
        if(!ok)throw new Exception(name);
        checks++;
    }
    static void Denied(Action action,string name)
    {
        try{action();}catch(InvalidOperationException){checks++;return;}
        throw new Exception(name);
    }
    static DeskWindows.Entry Sheet(int pid,long start)
    {
        return new DeskWindows.Entry{Handle=new IntPtr(123),Pid=pid,Start=start,App="excel",Class="XLMAIN"};
    }
    public static void Main()
    {
        var now=DateTime.UtcNow;
        var usb=new DeskWindows.Inventory();
        var qr=new DeskWindows.Inventory();
        var a=Sheet(55,11);
        var id=usb.Issue(a,now);
        var remote=qr.Issue(a,now);
        Check(id.Length==32&&id!=remote,"scope isolation");
        Check(usb.Issue(Sheet(55,11),now)==id,"stable inventory");
        Check(usb.Resolve(id,now).Target.Matches(a),"same window");
        Check(!a.Matches(Sheet(56,11))&&!a.Matches(Sheet(55,12)),"reused handle or PID");
        var frame=Sheet(55,11);frame.ChildPid=73;frame.ChildStart=17;
        Check(!a.Matches(frame),"frame child process changed");
        Denied(()=>qr.Resolve(id,now),"USB token on QR");
        Denied(()=>usb.Resolve(id,now.AddMinutes(10)),"expired");
        usb.Prune(new[]{Sheet(56,11)},now);
        Denied(()=>usb.Resolve(id,now),"closed window");
        Denied(()=>DeskWindows.Arrange("123","maximize",false),"arbitrary HWND");
        Denied(()=>DeskWindows.Insert("123","a",true),"no input without target");
        Denied(()=>DeskWindows.Number("123","1",true),"no keypad without target");
        const string secret="비공개 문서";
        string caption=DeskWindows.Caption("excel",secret,true,2);
        var row=new DeskWindows.Item{id=remote,app="excel",label=caption};
        var json=new JavaScriptSerializer().Serialize(row);
        Check(caption=="Excel 2"&&!json.Contains(secret)&&json.Contains(remote),"redacted wireless metadata");
        Check(DeskWindows.Caption("excel",secret,false,1).Contains(secret),"USB metadata");
        string shortened=DeskWindows.Caption("note",new string('A',95)+"😀",false,1);
        Check(!char.IsSurrogate(shortened[shortened.Length-1]),"title truncation");
        Check(DeskWindows.Identify("EXCEL","XLMAIN",secret,null)=="excel","spreadsheet");
        Check(DeskWindows.Identify("Hwp","HwpFrame",secret,null)=="hwp","hangul");
        Check(DeskWindows.Identify("POWERPNT","PPTFrameClass",secret,null)=="ppt","presentation");
        Check(DeskWindows.Identify("notepad","Notepad",secret,null)=="note","notepad");
        Check(DeskWindows.Identify("CalculatorApp","Windows.UI.Core.CoreWindow","계산기",null)=="calc","calculator");
        Check(DeskWindows.Identify("explorer","CabinetWClass","폴더",null)=="explorer","folder");
        Check(DeskWindows.Identify("explorer","Shell_TrayWnd","작업 표시줄",null)==null,"taskbar");
        Check(DeskWindows.Identify("cmd","ConsoleWindowClass","명령어",null)==null,"console");
        Check(DeskWindows.Identify("chrome","Chrome_WidgetWin_1","로그인",null)==null,"authentication");
        Check(DeskWindows.Identify("excel","#32770","편집",null)==null,"modal");
        Check(DeskWindows.Identify("powerpnt","screenClass","전체 화면",null)==null,"slide show");
        foreach(var app in new[]{"excel","note","ppt","hwp"})
            Check(DeskWindows.SafeText(app,"한글 · 12 ✔ 😀"),"unicode "+app);
        foreach(var text in new[]{null,"","   ","\n","\r","\t","hello\u0000","a\u2028b","\ud800",new string('a',2049)})
            Check(!DeskWindows.SafeText("hwp",text),"control or invalid input");
        foreach(var text in new[]{"=1+2"," +1"," -2","@A1"})
            Check(!DeskWindows.SafeText("excel",text),"formula prefix");
        foreach(var app in new[]{"browser","explorer","calc","codex","unknown"})
            Check(!DeskWindows.SafeText(app,"내용"),"not editable "+app);
        Check(DeskWindows.Editing("excel","EXCEL7")&&!DeskWindows.Editing("excel","Edit"),"Excel sheet focus");
        Check(DeskWindows.Editing("note","RichEditD2DPT")&&!DeskWindows.Editing("note","Toolbar"),"Notepad focus");
        var hosted=new DeskWindows.Entry{Handle=new IntPtr(100),Pid=11,App="calc",Class="ApplicationFrameWindow",
            ChildPid=18,ChildStart=9,ChildHandle=new IntPtr(101)};
        var otherCore=new DeskWindows.Entry{Handle=hosted.Handle,Pid=11,App="calc",Class="ApplicationFrameWindow",
            ChildPid=18,ChildStart=9,ChildHandle=new IntPtr(102)};
        Check(!hosted.Matches(otherCore),"different UWP child in same process");
        Check(DeskWindows.InputOwner(hosted,hosted.Handle,hosted.ChildHandle,18,0),"frame with focused calculator child");
        Check(DeskWindows.InputOwner(hosted,hosted.ChildHandle,hosted.ChildHandle,18,0),"calculator child owns input");
        Check(!DeskWindows.InputOwner(hosted,hosted.Handle,otherCore.ChildHandle,18,0),"unrelated child in same process");
        Check(!DeskWindows.InputOwner(hosted,hosted.Handle,hosted.ChildHandle,17,0),"different child process");
        Check(!DeskWindows.InputOwner(hosted,hosted.Handle,hosted.ChildHandle,18,4),"menu active");
        Check(!DeskWindows.InputOwner(hosted,IntPtr.Zero,IntPtr.Zero,18,0),"null focus");
        Check(!DeskWindows.InputOwner(hosted,otherCore.ChildHandle,hosted.ChildHandle,18,0),"unrelated active window");
        Check(!DeskWindows.InputOwner(a,hosted.ChildHandle,new IntPtr(89),a.Pid,0),"document window must be active");
        Check(DeskWindows.InputOwner(a,a.Handle,new IntPtr(89),a.Pid,1),"normal document focus with caret");
        foreach(var key in "0 1 2 3 4 5 6 7 8 9 00 000 dot plus minus mul div back enter tab left right up down percent".Split(' ')){
            var codes=DeskWindows.KeyCodes(key);
            Check(codes.Length==(key=="000"?3:key=="00"?2:1),"key count "+key);
        }
        foreach(var key in new[]{null,"","12","^a","ctrl","space","0000","enter\n","delete"})
            Denied(()=>DeskWindows.KeyCodes(key),"rejected key");
        var area=new Rectangle(-1365,30,1365,768);
        var left=DeskWindows.Place("left",area,Size.Empty);
        var right=DeskWindows.Place("right",area,Size.Empty);
        Check(left.Right==right.Left&&Rectangle.Union(left,right)==area,"odd width, negative monitor");
        Check(DeskWindows.Place("nextMonitor",area,new Size(2200,950))==area,"fit monitor");
        Check(DeskWindows.Place("nextMonitor",area,new Size(501,500))==new Rectangle(-933,164,501,500),"center");
        Denied(()=>DeskWindows.Place("arbitrary",area,Size.Empty),"unknown placement");
        Console.WriteLine("PASS "+checks+" DeskWindows checks (no real window or input actions)");
    }
}
