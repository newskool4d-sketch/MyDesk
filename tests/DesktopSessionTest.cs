// Compile with DesktopSession.cs and CloneGuard.cs using test-local notification names.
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
        internal static readonly UsbAssociation Association=new UsbAssociation();
        internal static bool UsbEnabled(){return false;}
        internal static string UsbKind(){return null;}
        internal static Screen Candidate(out bool ambiguous){ambiguous=false;return null;}
    }
    // This fixture exercises desktop-only disposal. The real association
    // state machine has its own cases in IpadDisplayTest.
    internal class UsbAssociation
    {
        internal bool Stable {get{return false;}}
        internal int Version {get{return 0;}}
        internal bool NeedsConfirmation {get{return false;}}
        internal bool MayExtend {get{return false;}}
        internal void Reset(){}
        internal bool Allows(string kind,string screen){return false;}
        internal void Observe(string kind,string screen,bool ambiguous,bool clone,bool manualOnly){}
        internal bool Confirm(int version,string kind,string screen){throw new Exception("No driver");}
    }
    internal static class DeviceLayouts
    {
        internal static string ReadSmall(string home,string key){return "";}
        internal static void WriteSmall(string home,string key,string value){throw new Exception("No writes");}
    }
    internal static class PersonalActions
    {
        internal static void Manage(string home){throw new Exception("No management dialog");}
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
        internal event Action UsbRequested {add{} remove{}}
        internal void OfferUsb(Screen target,string kind,bool enabled){}
        internal void SetUsbTarget(Screen screen,string kind){}
        internal void FitAutoScreen(Screen screen){throw new Exception("Unexpected display");}
        internal void RefreshLayout(){}
        internal void Config(){}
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
