using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Timer = System.Windows.Forms.Timer;

[assembly: AssemblyTitle("MyDesk")]
[assembly: AssemblyProduct("MyDesk")]
[assembly: AssemblyVersion("0.4.1.0")]
[assembly: AssemblyFileVersion("0.4.1.0")]

namespace MyDesk
{
    internal static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            if(args.Length==1 && args[0]=="--wireless-bridge")return WirelessBridge.Run();
            if(args.Length==1 && args[0]=="--wireless")return DesktopSession.OpenWireless();
            bool verify = args.Length == 1 && args[0] == "--verify";
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try
            {
                if(!verify) return DesktopSession.Run(args.Length==1 && (args[0]=="--wait-ipad" || args[0]=="--wait-ios"));
                using (var window = new Dashboard(true)) {
                    Application.Run(window);
                    return window.Verified ? 0 : 1;
                }
            }
            catch(Exception ex)
            {
                if (!verify) MessageBox.Show("MyDesk를 시작할 수 없습니다. 압축을 모두 풀고 WebView2 설치 상태를 확인해 주세요.\n"+ex.GetType().Name, "MyDesk");
                return 1;
            }
        }
    }

    internal sealed class Dashboard : Form
    {
        readonly bool verify;
        readonly string home;
        readonly WebView2 web = new WebView2();
        readonly Metrics meters = new Metrics();
        readonly Controls controller = new Controls();
        readonly JavaScriptSerializer json = new JavaScriptSerializer();
        readonly Timer poll = new Timer { Interval = 2000 };
        readonly Timer watch = new Timer { Interval = 250 };
        readonly Timer timeout = new Timer { Interval = 35000 };
        readonly HashSet<string> busy = new HashSet<string>();
        readonly string[] bindable = {"hwp","excel","ppt","codex","antigravity","claude","obsidian","chatgpt","browser","note","calendar"};
        WorkBoard board;
        Dictionary<string,string> bindings = new Dictionary<string,string>();
        string fullScreenName;
        readonly DeviceLayouts layouts;
        string usbKind,usbScreen;
        internal event Action AutoDisplayLost;
        internal event Action ManualPlacement;
        void ManualMove(Screen screen,bool expand)
        {
            if(ManualPlacement!=null)ManualPlacement();
            MoveScreen(screen,expand);
        }
        internal bool OnAutoScreen { get; private set; }
        string profile = "";
        bool ready, sampling, full, detailed, stopped, badConfig;
        bool audioBusy, dark;
        string stage="startup";

        Rectangle restore;
        FormWindowState oldState;
        readonly Dictionary<string,QuotaFeed> quotaFeeds = new Dictionary<string,QuotaFeed> {
            {"codex",new QuotaFeed("codex")},{"antigravity",new QuotaFeed("antigravity")},{"claude",new QuotaFeed("claude")}
        };
        internal bool Verified { get; private set; }

        internal Dashboard(bool verify)
        {
            this.verify = verify;
            home = verify ? Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "..", "..", "test-output", "native")
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MyDesk");
            home = Path.GetFullPath(home);
            Directory.CreateDirectory(home);
            Text = "MyDesk";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            Size = new Size(1194, 834);
            MinimumSize = new Size(338, 495);
            StartPosition = FormStartPosition.CenterScreen;
            AutoScaleMode = AutoScaleMode.None;
            dark=!verify && ReadDark(home);
            layouts=new DeviceLayouts(home,dark);
            BackColor = CanvasColor(dark);
            web.DefaultBackgroundColor = BackColor;
            web.Dock = DockStyle.Fill;
            base.Controls.Add(web);
            if (verify) {
                ShowInTaskbar = false;
                StartPosition = FormStartPosition.Manual;
                Location = new Point(-24000,-24000);
                Opacity = 0;
                timeout.Tick += delegate { Report("TIMEOUT "+stage); Close(); };
                timeout.Start();
            } else {
                LoadBindings();
                Microsoft.Win32.SystemEvents.DisplaySettingsChanged += DisplayChanged;
            }
            Shown += OnShown;
            poll.Tick += delegate {
                if(!Visible || WindowState==FormWindowState.Minimized) return;
                Sample();
                if(!verify && ready)PollLimits();
            };
            watch.Tick += delegate {
                if(!ready || stopped || !Visible || WindowState==FormWindowState.Minimized) return;
                try {
                    controller.Observe();
                    if(profile != controller.Profile) {
                        profile = controller.Profile;
                        Send(new { type="foreground", profile });
                    }
                } catch { profile=""; }
            };
        }

        internal void SetUsbTarget(Screen target,string kind)
        {
            usbScreen=target==null?null:target.DeviceName;
            usbKind=target==null?null:kind;
        }

        internal void OpenOnIos(Screen target,string kind)
        {
            if(target==null || target.Primary)return;
            SetUsbTarget(target,kind);
            StartPosition=FormStartPosition.Manual;
            MoveScreen(target,true);
            OnAutoScreen=true;
            RestoreWindow();
            // A handle created on first Show can be clamped by Windows to the work area.
            FitAutoScreen(target);
        }

        internal void FitAutoScreen(Screen target)
        {
            if(!OnAutoScreen || !Visible || !full || target.Primary ||
                target.DeviceName!=fullScreenName || WindowState==FormWindowState.Minimized)return;
            if(WindowState!=FormWindowState.Normal)WindowState=FormWindowState.Normal;
            if(FormBorderStyle!=FormBorderStyle.None)FormBorderStyle=FormBorderStyle.None;
            if(Bounds!=target.Bounds)Bounds=target.Bounds;
        }

        internal void RefreshLayout()
        {
            if(stopped || !Visible || WindowState==FormWindowState.Minimized)return;
            var here=Screen.FromControl(this).DeviceName;
            if(full && fullScreenName!=here && Screen.AllScreens.Any(s=>s.DeviceName==fullScreenName)) {
                // Windows can move a borderless window to another monitor without an app command.
                if(ManualPlacement!=null)ManualPlacement();
                OnAutoScreen=false;
                fullScreenName=here;
                Config();
            } else if(SelectLayout())Config();
        }

        internal void RestoreWindow()
        {
            Show();
            if(WindowState==FormWindowState.Minimized) WindowState=FormWindowState.Normal;
            Activate();
            Sample();
            if(ready && !verify)PollLimits();
        }

        void Work(string id)
        {
            if(!MyDesk.Controls.IsWorkApp(id) || board!=null) return;
            string file;
            bindings.TryGetValue(id,out file);
            if(file!=null && !MyDesk.Controls.LocalExe(file)) { Notify("설정에서 실행 파일을 다시 선택하세요.");return; }
            var view=new WorkBoard(id,()=>MyDesk.Controls.WorkWindows(id,file),()=>controller.Launch(id,file),VisibleTasks.Read,dark);
            view.Bounds=RectangleToScreen(ClientRectangle);
            board=view;
            view.FormClosed+=delegate { board=null; };
            try { view.Show(this); }
            catch { board=null;view.Dispose();throw; }
        }

        protected override void OnVisibleChanged(EventArgs e)
        {
            base.OnVisibleChanged(e);
            if(!Visible && board!=null) board.Close();
        }

        protected override void OnLocationChanged(EventArgs e)
        {
            base.OnLocationChanged(e);
            if(board!=null && !board.IsDisposed)board.Bounds=RectangleToScreen(ClientRectangle);
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if(board!=null && !board.IsDisposed) {
                if(WindowState==FormWindowState.Minimized)board.Close();
                else board.Bounds=RectangleToScreen(ClientRectangle);
            }
        }

        void DisplayChanged(object sender, EventArgs e)
        {
            if (stopped || !IsHandleCreated) return;
            try { BeginInvoke((Action)delegate {
                if (stopped) return;
                if (board!=null) board.Close();
                var screens=Screen.AllScreens;
                var target=screens.FirstOrDefault(s=>s.DeviceName==fullScreenName);
                if (full && (target==null || (OnAutoScreen && target.Primary))) {
                    // Windows may already have moved the borderless form onto
                    // the laptop. Do not let it cover the user's desktop.
                    if(OnAutoScreen) {
                        Hide();
                        SetUsbTarget(null,null);
                        if(AutoDisplayLost!=null)AutoDisplayLost();
                    }
                    MoveScreen(Screen.PrimaryScreen, false);
                } else if (full) Bounds=target.Bounds;
                else if (!screens.Any(s=>s.Bounds.IntersectsWith(Bounds)))
                    MoveScreen(Screen.PrimaryScreen, false);
                Config();
            }); } catch(InvalidOperationException) {}
        }

        internal void MoveScreen(Screen screen, bool expand)
        {
            OnAutoScreen=false;
            fullScreenName=expand ? screen.DeviceName : null;
            if (expand && !full) {
                oldState=WindowState;
                restore=WindowState==FormWindowState.Normal ? Bounds : RestoreBounds;
            }
            WindowState=FormWindowState.Normal;
            if(expand) {
                // The iPhone landscape display can be shorter than the desktop window minimum.
                MinimumSize=Size.Empty;
                FormBorderStyle=FormBorderStyle.None;
                Bounds=screen.Bounds;
            } else {
                FormBorderStyle=FormBorderStyle.Sizable;
                MinimumSize=new Size(338,495);
                var area=screen.WorkingArea;
                var size=new Size(Math.Min(area.Width,1194),Math.Min(area.Height,834));
                var target=new Rectangle(area.Left+(area.Width-size.Width)/2,area.Top+(area.Height-size.Height)/2,size.Width,size.Height);
                if(full && area.Contains(restore)) target=restore;
                Bounds=target;
                if(full && oldState==FormWindowState.Maximized) WindowState=oldState;
            }
            full=expand;
            Config();
        }

        void LoadBindings()
        {
            string path=Path.Combine(home,"apps.json");
            if (!File.Exists(path)) return;
            try {
                var map=json.Deserialize<Dictionary<string,string>>(File.ReadAllText(path,Encoding.UTF8));
                if (map==null) throw new InvalidDataException();
                foreach(var item in map)
                    if(bindable.Contains(item.Key) && LocalExe(item.Value)) bindings[item.Key]=item.Value;
            } catch { badConfig=true; }
        }
        static bool LocalExe(string path)
        {
            if (String.IsNullOrWhiteSpace(path) || path.Length<4 || path[1]!=':' || path[2]!='\\' ||
                !String.Equals(Path.GetExtension(path),".exe",StringComparison.OrdinalIgnoreCase)) return false;
            return new DriveInfo(Path.GetPathRoot(path)).DriveType==DriveType.Fixed && Path.GetFullPath(path)==path;
        }

        void Bind(string id, bool clear)
        {
            if(!bindable.Contains(id)) return;
            if(badConfig){ Notify("기존 apps.json을 읽지 못해 원본을 보존했습니다.");return; }
            var next=new Dictionary<string,string>(bindings);
            if(clear) next.Remove(id);
            else using(var dialog=new OpenFileDialog {
                Filter="Windows 프로그램 (*.exe)|*.exe", Title="직접 실행할 로컬 프로그램 선택",
                Multiselect=false, RestoreDirectory=true, CheckFileExists=true })
            {
                if(dialog.ShowDialog(this)!=DialogResult.OK) return;
                if(!LocalExe(dialog.FileName)) { Notify("로컬 고정 드라이브의 EXE 파일을 선택하세요."); return; }
                next[id]=dialog.FileName;
            }
            string path=Path.Combine(home,"apps.json");
            string tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
            File.WriteAllText(tmp,json.Serialize(next),new UTF8Encoding(false));
            if(File.Exists(path)) File.Replace(tmp,path,null);
            else File.Move(tmp,path);
            bindings=next;
            Config();
        }

        async void OnShown(object sender,EventArgs args)
        {
            try {
                stage="environment";
                var environment=await CoreWebView2Environment.CreateAsync(null,Path.Combine(home,"WebView"));
                if(stopped)return;
                stage="ensure";
                await web.EnsureCoreWebView2Async(environment);
                if(stopped)return;
                var core=web.CoreWebView2;
                core.Settings.AreDefaultContextMenusEnabled=false;
                core.Settings.AreDevToolsEnabled=false;
                core.Settings.AreBrowserAcceleratorKeysEnabled=false;
                core.Settings.AreHostObjectsAllowed=false;
                core.Settings.IsStatusBarEnabled=false;
                core.Settings.IsZoomControlEnabled=false;
                core.Settings.IsWebMessageEnabled=true;
                core.Settings.IsBuiltInErrorPageEnabled=false;
                core.Settings.IsPasswordAutosaveEnabled=false;
                core.Settings.IsGeneralAutofillEnabled=false;
                web.AllowExternalDrop=false;
                core.NewWindowRequested += (s,e)=>e.Handled=true;
                core.PermissionRequested += (s,e)=>e.State=CoreWebView2PermissionState.Deny;
                core.DownloadStarting += (s,e)=>e.Cancel=true;
                bool firstPage=true;
                core.NavigationStarting += (s,e)=>{
                    // Only allow the startup document supplied by this assembly.
                    e.Cancel=!firstPage || (e.Uri!="about:blank" && !e.Uri.StartsWith("data:text/html",StringComparison.OrdinalIgnoreCase));
                    firstPage=false;
                    stage=e.Cancel?"navigation blocked":"navigation started";
                };
                core.NavigationCompleted += async (s,e)=>{
                    if(ready || stopped)return;
                    stage="navigation "+e.WebErrorStatus;
                    if(verify && e.IsSuccess) {
                        try{
                            string check=await core.ExecuteScriptAsync("[location.protocol,typeof window.chrome.webview,document.querySelectorAll('.key').length]");
                            if(!ready) stage="loaded "+check;
                        }catch { stage="not loaded"; }
                    }
                };
                core.WebMessageReceived += Receive;
                string page;
                using(var reader=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("MyDesk.Dashboard"),Encoding.UTF8))
                    page=reader.ReadToEnd();
                if(dark) page=page.Replace("data-theme=\"light\"","data-theme=\"dark\"");
                core.NavigateToString(page);
            } catch(Exception ex) {
                if(verify) Report("WEBVIEW "+ex.GetType().Name+" "+ex.HResult);
                else MessageBox.Show("Microsoft Edge WebView2 런타임을 확인하세요. 시작 실패 ("+ex.GetType().Name+")","MyDesk");
                Close();
            }
        }

        void Send(object data)
        {
            if(stopped || !ready || web.CoreWebView2==null) return;
            try { web.CoreWebView2.PostWebMessageAsJson(json.Serialize(data)); }
            catch(InvalidOperationException) { ready=false; }
        }
        void Notify(string message){ Send(new { type="notice", message }); }
        static Color CanvasColor(bool night)
        {
            return night ? Color.FromArgb(11,16,26) : Color.FromArgb(238,242,248);
        }
        internal static bool ReadDark(string folder)
        {
            return DeviceLayouts.ReadSmall(folder,"theme.txt")=="dark";
        }
        internal static void WriteTheme(string folder,string value)
        {
            if(value=="dark" || value=="light")DeviceLayouts.WriteSmall(folder,"theme.txt",value);
        }

        void PaintTheme()
        {
            dark=layouts.Current.Theme=="dark";
            BackColor=CanvasColor(dark);
            web.DefaultBackgroundColor=BackColor;
        }

        bool SelectLayout()
        {
            string here=full && !Visible?fullScreenName:Screen.FromControl(this).DeviceName;
            if(!layouts.Select(usbScreen!=null && usbScreen==here?usbKind:null))return false;
            PaintTheme();
            if(board!=null)board.Close();
            return true;
        }

        void SaveLayout(Dictionary<string,object> msg)
        {
            if(SelectLayout()){Config();return;}
            try {
                if(!layouts.Save(Field(msg,"revision"),Field(msg,"id"),Field(msg,"theme"),Field(msg,"shape"))) {
                    Config();
                    return;
                }
            } catch(Exception ex) {
                if(!(ex is IOException || ex is UnauthorizedAccessException || ex is System.Security.SecurityException))throw;
                Notify("배치를 저장하지 못했습니다. 이번 실행에만 적용합니다.");
            }
            PaintTheme();
        }

        internal void Config()
        {
            SelectLayout();
            var saved=layouts.Current;
            var layout=new {device=layouts.Device,revision=layouts.Revision,mode=saved.Mode,forcePhone=saved.ForcePhone,
                size=saved.TextSize,face=saved.Face,favorites=saved.Favorites,boards=saved.Boards};
            var displays=Screen.AllScreens.Select((s,i)=>new {
                index=i, width=s.Bounds.Width,height=s.Bounds.Height,primary=s.Primary,
                current=s.DeviceName==Screen.FromControl(this).DeviceName
            }).ToArray();
            var paths=bindings.ToDictionary(k=>k.Key,k=>Path.GetFileName(k.Value));
            Send(new { type="config", full, layout, displays, paths, bindable, buttons=PersonalActions.Catalog(home,false),theme=dark?"dark":"light" });
        }

        static string Field(Dictionary<string,object> msg,string key) {
            object value;
            return msg.TryGetValue(key,out value) ? value as string ?? "" : "";
        }

        void Receive(object sender,CoreWebView2WebMessageReceivedEventArgs e)
        {
            if(stopped)return;
            if(e.Source!="about:blank") { stage="unexpected message origin"; return; }
            string step="";
            bool accepted=false;
            try {
                string input=e.WebMessageAsJson;
                if(input.Length>140000) return;
                var message=json.Deserialize<Dictionary<string,object>>(input);
                string type=Field(message,"type"), id=Field(message,"id");
                if(type!="board"&&input.Length>1024)return;
                if(type=="ready" && !ready){
                    stage="sample"; ready=true;
                    Config(); Sample();
                    if(!verify) {
                        PollLimits();poll.Start();watch.Start();
                        if(badConfig)Notify("앱 경로 설정을 읽을 수 없어 기본값을 사용합니다.");
                    }
                    return;
                }
                if(!ready || verify) return;
                if(type=="launch" || type=="personal" || type=="shortcut")step=Field(message,"step");
                int n;
                switch(type){
                    case "work": Work(id);break;
                    case "details": detailed=id=="RAM";if(detailed)Sample(); break;
                    case "launch":
                        string file; bindings.TryGetValue(id,out file);
                        if(file!=null && (!LocalExe(file)||!File.Exists(file))) {Notify("설정에서 실행 파일을 다시 선택하세요.");break;}
                        string messageText=controller.Launch(id,file);
                        accepted=true;
                        Send(new { type="launched",id,message=messageText });
                        break;
                    case "shortcut": Notify(controller.Shortcut(Field(message,"profile"),id));accepted=true;break;
                    case "media": if(Int32.TryParse(Field(message,"value"),out n)) Media(id,n);break;
                    case "check":
                    case "limits": if(quotaFeeds.ContainsKey(id))ReadLimits(id,true,type=="limits");break;
                    case "layout": SaveLayout(message);break;
                    case "board":
                        bool ok=false;
                        try{
                            ok=!SelectLayout() && layouts.SaveBoard(Field(message,"revision"),id,Field(message,"data"));
                        }catch(IOException){}catch(UnauthorizedAccessException){}catch(System.Security.SecurityException){}
                        Config();
                        Send(new {type="boardSaved",ok,request=Field(message,"request")});
                        break;
                    case "buttons": PersonalActions.Manage(home);Config();break;
                    case "personal": PersonalActions.Run(home,id,false,controller);accepted=true;break;
                    case "favorites":
                        try {
                            if(SelectLayout() || !message.ContainsKey("id") || !(message["id"] is string) ||
                                !layouts.SaveFavorites(Field(message,"revision"),id))Notify("기기가 변경됐거나 잘못된 즐겨찾기입니다.");
                            else Notify("즐겨찾기를 저장했습니다.");
                        } catch(Exception ex) {
                            if(!(ex is IOException || ex is UnauthorizedAccessException || ex is System.Security.SecurityException))throw;
                            Notify("즐겨찾기를 저장하지 못했습니다.");
                        }
                        Config();
                        break;
                    case "typography":
                        try {
                            if(SelectLayout() || !Int32.TryParse(id,out n) ||
                                !layouts.SaveText(Field(message,"revision"),n,Field(message,"face")))Config();
                        } catch(Exception ex) {
                            if(!(ex is IOException || ex is UnauthorizedAccessException || ex is System.Security.SecurityException))throw;
                            Config();Notify("글자 설정을 저장하지 못했습니다.");
                        }
                        break;
                    case "configure": Config();break;
                    case "bind": Bind(id,false);break;
                    case "unbind": Bind(id,true);break;
                    case "escape":
                        if(board!=null)board.GoBack();
                        else if(full)ManualMove(Screen.FromControl(this),false);
                        break;
                    case "fullscreen": ManualMove(Screen.FromControl(this),!full);break;
                    case "display":
                        Screen[] screens=Screen.AllScreens;
                        if(Int32.TryParse(id,out n)&&n>=0&&n<screens.Length)ManualMove(screens[n],true);
                        break;
                    case "tray":
                        if(ManualPlacement!=null)ManualPlacement();
                        OnAutoScreen=false;Hide();break;
                }
            } catch(InvalidOperationException ex){ Notify(ex.Message); }
            catch(Exception){Notify("실행하지 못했습니다. 앱 경로와 현재 창을 확인하세요.");}
            finally{if(step!="")Send(new {type="stepResult",step,ok=accepted});}
        }

        void PollLimits()
        {
            foreach(string id in quotaFeeds.Keys) ReadLimits(id,false,false);
        }

        async void ReadLimits(string id,bool requested,bool explicitButton)
        {
            if(!busy.Add(id))return;
            var feed=quotaFeeds[id];
            try {
                // A status-line update or a newer SPECTRA reading can arrive between polls.
                if(id!="codex") {
                    var local=await Task.Run(()=>(Dictionary<string,object>)Limits.Read(id));
                    if(stopped)return;
                    if(feed.Accept(local,LiveQuota.Now(),true))Send(new {type="limits",id,value=local});
                }
                long now=LiveQuota.Now();
                int wait=feed.WaitSeconds(now,requested);
                if(wait>0) {
                    if(explicitButton)Send(new {type="cooldown",id,seconds=wait});
                    return;
                }
                if(stopped || !Visible || WindowState==FormWindowState.Minimized)return;
                feed.Begin(now);
                Send(new {type="pending",id});
                var data=await Task.Run(()=>LiveQuota.Query(id));
                if(stopped)return;
                if(!feed.Accept(data,LiveQuota.Now(),false)) {
                    feed.Fail(LiveQuota.Now());
                    var reason=Limits.At(data,"reason") as string;
                    Send(new {type="limits",id,value=new {reason=String.IsNullOrEmpty(reason)?
                        "새 한도를 받지 못했습니다. 자동으로 다시 확인합니다.":reason}});
                    return;
                }
                if(id=="antigravity")Limits.RememberModels(data);
                Send(new {type="limits",id,value=data});
            } catch(Exception ex) {
                feed.Fail(LiveQuota.Now());
                Send(new {type="limits",id,value=new {reason=ex is TimeoutException?
                    "한도 조회 시간이 초과됐습니다. 자동으로 다시 확인합니다.":
                    "새 한도를 조회하지 못했습니다. 연결과 로그인 상태를 확인하세요."}});
            } finally {busy.Remove(id);}
        }

        // Serialize Core Audio changes. Coalesce slider movements rather than dropping the last value.
        readonly Queue<KeyValuePair<string,int>> audioQueue=new Queue<KeyValuePair<string,int>>();
        int? newVolume;
        async void Media(string id,int value)
        {
            if(id=="volume")newVolume=value;
            else if(audioQueue.Count<12) audioQueue.Enqueue(new KeyValuePair<string,int>(id,value));
            if(audioBusy) return;
            audioBusy=true;
            try{
                while(!stopped && (audioQueue.Count>0 || newVolume.HasValue)){
                    if(audioQueue.Count>0){
                        var pair=audioQueue.Dequeue();id=pair.Key;value=pair.Value;
                    } else {id="volume";value=newVolume.Value;newVolume=null;}
                    try { await Task.Run(()=>Audio.Apply(id,value)); }
                    catch {Notify("오디오 장치 또는 미디어 앱을 확인하세요.");}
                }
            }finally{audioBusy=false;}
            Sample();
        }

        async void Sample()
        {
            if(sampling || !ready || stopped)return;
            sampling=true;
            try{
                bool detail=detailed;
                var data=await Task.Run(delegate {
                    Dictionary<string,object> fields;
                    try { fields=meters.Read(detail); }catch {fields=new Dictionary<string,object>();}
                    object sound=null;
                    try{sound=Audio.Read();}catch{}
                    return new { type="sample", fields, sound };
                });
                if(stopped) return;
                Send(data);
                if(verify) await VerifyWindow();
            }catch(Exception ex){
                if(verify){Report("SAMPLE "+ex.GetType().Name);Close();}
                else Notify("PC 상태를 읽지 못했습니다.");
            }finally{
                sampling=false;
                if(stopped) meters.Dispose();
            }
        }

        void Report(string s)
        {
            File.WriteAllText(Path.Combine(home,"result.txt"),s,new UTF8Encoding(false));
        }

        // In verification mode the native command bridge ignores every action except page readiness.
        async Task VerifyWindow()
        {
            await Task.Delay(400);
            string result=await web.CoreWebView2.ExecuteScriptAsync(@"(()=>{
                const keys=()=>document.querySelectorAll('.key').length;
                const mode=()=>document.querySelector('[data-mode][aria-pressed=true]').dataset.mode;
                const state=[mode(),keys()];
                if(!document.querySelector('[data-detail=RAM]').innerText.includes('%'))return 'no RAM';
                document.querySelector('[data-theme-switch]').click();
                if(document.documentElement.dataset.theme!=='dark')return 'no dark theme';
                for(const key of ['B','C','A']){
                    document.querySelector('[data-mode='+key+']').click();
                    state.push(mode(),keys());
                }
                if(document.documentElement.dataset.theme!=='dark')return 'theme lost';
                document.querySelector('[data-theme-switch]').click();
                if(document.documentElement.dataset.theme!=='light')return 'no light theme';
                document.querySelector('[data-detail=RAM]').click();
                if(!document.querySelector('dialog').open)return 'no detail';
                document.querySelector('dialog').close();
                return state.join('-');
            })()");
            Verified=result=="\"A-12-B-18-C-6-A-12\"";
            Report((Verified?"PASS ":"FAIL ")+result);
            Close();
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            stopped=true;
            if(!verify)Microsoft.Win32.SystemEvents.DisplaySettingsChanged-=DisplayChanged;
            timeout.Dispose();watch.Dispose();poll.Dispose();
            if(!sampling)meters.Dispose();
            base.OnFormClosed(e);
        }
    }
}
