using System;
using System.Drawing;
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
        readonly Timer timer=new Timer { Interval=1000 };
        readonly NotifyIcon tray;
        readonly EventWaitHandle open, standby;
        Dashboard dashboard;
        bool ending, disposed;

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

        DesktopSession(EventWaitHandle open, EventWaitHandle standby, bool waitForIpad)
        {
            this.open=open;
            this.standby=standby;
            var menu=new ContextMenuStrip();
            menu.Items.Add("MyDesk 열기",null,delegate { Open(false); });
            menu.Items.Add("기본 모니터로 가져오기",null,delegate { Open(true); });
            menu.Items.Add("종료 (USB 대기 포함)",null,delegate { ExitThread(); });
            tray=new NotifyIcon {Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath),
                Text="MyDesk · iPhone·iPad USB 연결 대기",ContextMenuStrip=menu,Visible=true};
            tray.DoubleClick+=delegate { Open(false); };
            timer.Tick+=delegate { CheckConnection(); };
            CheckConnection();
            if(!waitForIpad) Open(false);
            timer.Start();
        }

        Dashboard Window()
        {
            if(dashboard==null) {
                dashboard=new Dashboard(false);
                tray.Text="MyDesk";
                dashboard.FormClosed+=delegate {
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
            if(primary) window.MoveScreen(Screen.PrimaryScreen,false);
            window.RestoreWindow();
        }

        void CheckConnection()
        {
            if(ending) return;
            if(open.WaitOne(0)) Open(false);
            Screen target;
            try { target=IpadDisplay.Find(); }
            catch(System.Security.SecurityException) { return; }
            catch(UnauthorizedAccessException) { return; }
            catch(System.IO.IOException) { return; }
            if(!connection.Update(target==null ? null : target.DeviceName)) return;
            if(target!=null) {
                Window().OpenOnIpad(target);
            } else if(dashboard!=null && dashboard.OnAutoScreen) {
                dashboard.Hide();
                dashboard.MoveScreen(Screen.PrimaryScreen,false);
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
