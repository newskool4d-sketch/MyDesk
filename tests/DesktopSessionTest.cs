// Compile only with DesktopSession.cs, using test-local notification names.
using System;
using System.Windows.Forms;
namespace MyDesk
{
    internal static class IpadDisplay { internal static Screen Find(){return null;} }
    internal class ConnectionState { internal bool Update(string name){return false;} }
    internal class Dashboard : Form
    {
        internal Dashboard(bool verify) {Opacity=0;ShowInTaskbar=false;}
        internal bool OnAutoScreen {get{return false;}}
        internal void OpenOnIpad(Screen target){throw new Exception("Unexpected display");}
        internal void MoveScreen(Screen screen,bool full){throw new Exception("Unexpected move");}
        internal void RestoreWindow(){Show();BeginInvoke((Action)Close);}
    }
    internal class DesktopSessionTest
    {
        [STAThread] static int Main()
        {
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
            try {
                int result=DesktopSession.Run(false);
                Console.WriteLine("PASS desktop close and disposal");
                return result;
            } catch(Exception e) {Console.WriteLine(e.GetType().Name+" "+e.StackTrace);return 1;}
        }
    }
}
