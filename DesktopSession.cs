using System;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Windows.Forms;
using Timer = System.Windows.Forms.Timer;

namespace MyDesk
{
    // One tray icon and at most one dashboard per interactive Windows session.
    // The sign-in mode does not create WebView2 or start sampling PC metrics
    // until a dashboard is actually needed.
    internal sealed class DesktopSession : ApplicationContext
    {
        readonly ConnectionState connection=new ConnectionState();
        readonly UsbAssociation association=IpadDisplay.Association;
        readonly CloneGuard clones=new CloneGuard();
        readonly string home=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"MyDesk");
        readonly ToolStripMenuItem extend;
        Screen activeScreen;
        string activeKind;
        int settle;
        readonly Timer timer=new Timer { Interval=1000 };
        readonly NotifyIcon tray;
        readonly EventWaitHandle open, standby;
        Dashboard dashboard;
        bool ending, disposed,confirming;
        int notified=-1;
        Screen pendingScreen;
        string pendingKind;

        internal static int Run(bool waitForIpad)
        {
            bool first;
            using(var waiting=new EventWaitHandle(false,EventResetMode.ManualReset,@"Local\MyDesk.Standby.v1"))
            using(var show=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\MyDesk.Open.v1",out first)) {
                if(waitForIpad) waiting.Set();
                if(!first) {
                    if(!waitForIpad) show.Set();
                    return 0;
                }
                using(var session=new DesktopSession(show,waiting,waitForIpad))
                    Application.Run(session);
            }
            return 0;
        }

        internal static int OpenWireless()
        {
            string dir=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"wireless");
            string runtime=Path.Combine(dir,"runtime","node.exe");
            try {
                if(!File.Exists(runtime) || !File.Exists(Path.Combine(dir,"main.cjs")))
                    throw new FileNotFoundException();
                var info=new System.Diagnostics.ProcessStartInfo(runtime,"main.cjs") {
                    UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=dir
                };
                info.EnvironmentVariables.Remove("NODE_OPTIONS");
                info.EnvironmentVariables.Remove("NODE_PATH");
                using(System.Diagnostics.Process.Start(info)){}
                return 0;
            }catch(Exception){
                MessageBox.Show("무선 연결 도구를 열 수 없습니다. MyDesk 0.5.4 전체 패키지의 wireless 폴더를 확인하세요.","MyDesk");
                return 1;
            }
        }

        DesktopSession(EventWaitHandle open, EventWaitHandle standby, bool waitForIpad)
        {
            this.open=open;
            this.standby=standby;
            var menu=new ContextMenuStrip();
            menu.Items.Add("MyDesk 열기",null,delegate { Open(false); });
            menu.Items.Add("무선 연결 관리…",null,delegate { OpenWireless(); });
            menu.Items.Add("내 버튼 관리…",null,delegate {
                PersonalActions.Manage(home);
                if(dashboard!=null)dashboard.Config();
            });
            menu.Items.Add("USB 화면에 다시 열기",null,delegate { ReopenUsb(); });
            extend=new ToolStripMenuItem("USB 복제 화면 자동 확장") {
                Checked=DeviceLayouts.ReadSmall(home,"usb-extend.txt")=="on"
            };
            extend.Click+=delegate { ChangeExtension(); };
            menu.Items.Add(extend);
            menu.Items.Add("기본 모니터로 가져오기",null,delegate { Open(true); });
            menu.Items.Add("종료 (USB 대기 포함)",null,delegate { ExitThread(); });
            tray=new NotifyIcon {Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath),
                Text="MyDesk · iPhone·iPad USB 연결 대기",ContextMenuStrip=menu,Visible=true};
            tray.DoubleClick+=delegate { Open(false); };
            tray.BalloonTipClicked+=delegate {
                if(association.NeedsConfirmation && notified==association.Version)ReopenUsb();
            };
            timer.Tick+=delegate { CheckConnection(); };
            CheckConnection();
            if(!waitForIpad) Open(false);
            timer.Start();
        }

        Dashboard Window()
        {
            if(dashboard==null) {
                dashboard=new Dashboard(false);
                dashboard.UsbRequested+=ReopenUsb;
                dashboard.SetUsbTarget(activeScreen,activeKind);
                dashboard.AutoDisplayLost+=delegate { connection.Reset();activeScreen=null;activeKind=null; };
                dashboard.ManualPlacement+=delegate { connection.Pause(activeKind); };
                tray.Text="MyDesk";
                dashboard.FormClosed+=delegate {
                    connection.Pause(activeKind);
                    dashboard=null;
                    if(ending) return;
                    if(!standby.WaitOne(0)) ExitThread();
                    else tray.Text="MyDesk · iPhone·iPad USB 연결 대기";
                };
            }
            return dashboard;
        }

        void Open(bool primary)
        {
            var window=Window();
            if(primary) {
                connection.Pause(activeKind);
                window.MoveScreen(Screen.PrimaryScreen,false);
            }
            window.RestoreWindow();
        }

        void ChangeExtension()
        {
            bool enable=!extend.Checked;
            if(enable && MessageBox.Show("USB 기기 한 대와 spacedesk 복제 화면을 확인하면 Windows를 확장 모드로 바꿉니다. 화면이 잠시 깜빡일 수 있습니다. 켜시겠습니까?",
                "MyDesk",MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes)return;
            try {
                DeviceLayouts.WriteSmall(home,"usb-extend.txt",enable?"on":"off");
                extend.Checked=enable;
                clones.Reset();
            } catch(Exception ex) {
                if(!(ex is IOException || ex is UnauthorizedAccessException || ex is System.Security.SecurityException))throw;
                tray.ShowBalloonTip(5000,"MyDesk","자동 확장 설정을 저장하지 못했습니다.",ToolTipIcon.Warning);
            }
        }

        void ReopenUsb()
        {
            if(ending || confirming)return;
            CheckConnection();
            if(association.NeedsConfirmation) {
                var target=pendingScreen;
                string kind=pendingKind;
                int version=association.Version;
                if(target==null || !association.Stable)return;
                confirming=true;
                try {
                    string device=kind=="iphone"?"아이폰":"아이패드";
                    string message="이 화면을 사용하는 기기를 자동으로 확인할 수 없습니다.\n\n"+
                        target.DeviceName+"  ·  "+target.Bounds.Width+" × "+target.Bounds.Height+
                        "\n\nUSB로 연결한 "+device+"의 화면이 맞습니까?\n확인하면 이번 연결에서 MyDesk를 전체화면으로 엽니다.";
                    if(MessageBox.Show(message,"MyDesk · USB 화면 확인",MessageBoxButtons.YesNo,
                        MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
                    // The dialog runs a nested message loop. The user may have
                    // replaced the cable, viewer or display while it was open.
                    if(ending)return;
                    CheckConnection();
                    if(!association.Confirm(version,kind,target.DeviceName)) {
                        tray.ShowBalloonTip(5000,"MyDesk","연결 상태가 바뀌었습니다. USB 화면을 다시 확인하세요.",ToolTipIcon.Warning);
                        return;
                    }
                } finally {confirming=false;}
            } else if(pendingScreen==null || pendingKind==null) {
                tray.ShowBalloonTip(5000,"MyDesk · USB 연결 대기",
                    "USB 기기와 spacedesk 확장 화면이 각각 한 대인지 확인하세요.",ToolTipIcon.Info);
            }
            connection.Resume();
            CheckConnection();
        }

        void CheckConnection()
        {
            if(ending)return;
            if(open.WaitOne(0))Open(false);
            Screen target;
            string kind;
            bool paused;
            try {
                bool enabled=IpadDisplay.UsbEnabled(),ambiguous=false;
                kind=IpadDisplay.UsbKind();
                target=IpadDisplay.Candidate(out ambiguous);
                bool clone=enabled && target==null && DisplayTopology.IsSpacedeskClone();
                association.Observe(kind,target==null?null:target.DeviceName,ambiguous&&!clone,clone,!enabled);
                pendingScreen=target;
                pendingKind=kind;
                if(dashboard!=null)dashboard.OfferUsb(association.Stable&&kind!=null?target:null,kind,enabled);
                paused=connection.Paused(kind);
                if(clones.Observe(kind,target!=null,()=>clone) && !paused) {
                    bool requested=enabled && association.MayExtend && extend.Checked && IpadDisplay.UsbEnabled() &&
                        IpadDisplay.UsbKind()==kind && DisplayTopology.TryExtend();
                    if(!requested)tray.ShowBalloonTip(6000,"MyDesk",
                        "화면이 복제 중입니다. Win + P에서 확장을 선택하세요.",ToolTipIcon.Info);
                    // Wait for the real secondary screen, even after a successful request.
                }
            } catch(Exception ex) {
                if(!(ex is System.Security.SecurityException || ex is UnauthorizedAccessException ||
                    ex is IOException || ex is EntryPointNotFoundException))throw;
                association.Reset();
                pendingScreen=target=null;
                pendingKind=kind=null;
                paused=true;
                if(dashboard!=null)dashboard.OfferUsb(null,null,false);
            }
            if(target!=null && !association.Allows(kind,target.DeviceName))target=null;
            string key=ConnectionState.Key(kind,target==null?null:target.DeviceName);
            if(connection.Update(key)) {
                activeScreen=target;
                activeKind=target==null?null:kind;
                settle=0;
                if(target!=null) {
                    if(!paused) {
                        Window().OpenOnIos(target,kind);
                        settle=4;
                    } else if(dashboard!=null)dashboard.SetUsbTarget(target,kind);
                    tray.Text=kind=="iphone"?"MyDesk · iPhone":"MyDesk · iPad";
                } else {
                    tray.Text="MyDesk · iPhone·iPad USB 연결 대기";
                    if(dashboard!=null) {
                        dashboard.SetUsbTarget(null,null);
                        if(dashboard.OnAutoScreen) {
                            dashboard.Hide();
                            dashboard.MoveScreen(Screen.PrimaryScreen,false);
                        }
                    }
                }
            }
            // A rotation can resize the same display without reconnecting it.
            // Refit before RefreshLayout can mistake a transient move for a manual one.
            if(target!=null && key==connection.Active && activeScreen!=null && activeScreen.Bounds!=target.Bounds) {
                activeScreen=target;
                settle=4;
            }
            if(dashboard!=null && key==connection.Active) {
                if(settle>0 && target!=null) {
                    settle--;
                    dashboard.FitAutoScreen(target);
                }
                dashboard.RefreshLayout();
            }
            if(association.NeedsConfirmation && association.Stable && notified!=association.Version &&
                !paused && !confirming) {
                notified=association.Version;
                tray.Text="MyDesk · USB 화면 확인 필요";
                tray.ShowBalloonTip(8000,"MyDesk · USB 화면 확인 필요",
                    "이 알림을 누르거나 MyDesk 메뉴에서 ‘USB 화면에 다시 열기’를 선택해 연결한 화면을 확인하세요.",ToolTipIcon.Info);
            } else if(!association.NeedsConfirmation && notified!=-1) {
                notified=-1;
                if(target==null)tray.Text="MyDesk · iPhone·iPad USB 연결 대기";
            }
        }

        protected override void ExitThreadCore()
        {
            ending=true;
            timer.Stop();
            if(dashboard!=null) dashboard.Close();
            base.ExitThreadCore();
        }

        protected override void Dispose(bool disposing)
        {
            if(disposing && !disposed) {
                disposed=true;
                ending=true;
                timer.Dispose();
                if(dashboard!=null) dashboard.Dispose();
                tray.Visible=false;
                var menu=tray.ContextMenuStrip;
                var icon=tray.Icon;
                tray.Dispose();
                if(menu!=null)menu.Dispose();
                if(icon!=null)icon.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
