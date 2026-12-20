// Compile only with DesktopSession.cs, using test-local notification names.
using System;
using System.Windows.Forms;
namespace MyDesk
{
    internal static class DisplayTopology
    {
        internal static bool IsSpacedeskClone(){throw new Exception("No USB present");}
        internal static bool TryExtend(){throw new Exception("Unexpected switch");}
    }
    internal static class IpadDisplay
    {
        internal static bool UsbEnabled(){return false;}
        internal static string UsbKind(){throw new Exception("No driver");}
        internal static Screen FindFor(string kind){return null;}
    }
    internal class ConnectionState
    {
        internal string Active {get{return null;}}
        internal void Reset(){}
        internal void Pause(string kind){}
        internal void Resume(){}
        internal bool Paused(string kind){return false;}
        internal static string Key(string kind,string name){return null;}
        internal bool Update(string name){return false;}
    }
    internal class Dashboard : Form
    {
        internal Dashboard(bool verify) {Opacity=0;ShowInTaskbar=false;}
        internal bool OnAutoScreen {get{return false;}}
        internal event Action AutoDisplayLost {add{} remove{}}
        internal event Action ManualPlacement {add{} remove{}}
        internal void SetUsbTarget(Screen screen,string kind){}
        internal void FitAutoScreen(Screen screen){throw new Exception("Unexpected display");}
        internal void RefreshLayout(){}
        internal void OpenOnIos(Screen target,string kind){throw new Exception("Unexpected display");}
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
