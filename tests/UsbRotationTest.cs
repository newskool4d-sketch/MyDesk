// Compile with the desktop sources and /main:MyDesk.UsbRotationTest.
// Stand in for WinForms Screen so the test never changes real display settings.
using System;
using System.Drawing;
using System.Windows.Forms;

namespace MyDesk
{
    internal sealed class Screen
    {
        internal string DeviceName;
        internal bool Primary;
        internal Rectangle Bounds;
        internal Rectangle WorkingArea { get {return Bounds;} }
        internal static readonly Screen PrimaryScreen=new Screen {
            DeviceName="desktop", Primary=true, Bounds=new Rectangle(0,0,1920,1080)
        };
        internal static readonly Screen Phone=new Screen {DeviceName="usb"};
        internal static Screen Current=Phone;
        internal static Screen FromControl(Control control){return Current;}
        internal static Screen FromHandle(IntPtr handle){return Current;}
        internal static Screen[] AllScreens {get{return new[]{PrimaryScreen,Phone};}}
    }

    internal static class UsbRotationTest
    {
        [STAThread] static void Main()
        {
            Application.EnableVisualStyles();
            using(var window=new Dashboard(true)) {
                var phone=Screen.Phone;
                phone.Bounds=new Rectangle(-5000,-5000,926,428);
                window.OpenOnIos(phone,"iphone");
                foreach(var size in new[]{new Size(428,926),new Size(926,428),new Size(375,667),new Size(667,375)}) {
                    // Same display ID, missed notification, then a late size clamp.
                    phone.Bounds=new Rectangle(phone.Bounds.Location,size);
                    window.RefreshLayout();
                    CheckFit(window);
                    window.Size=new Size(330,300);
                    window.RefreshLayout();
                    CheckFit(window);
                }
                Screen.Current=Screen.PrimaryScreen;
                var previous=window.Bounds;
                window.RefreshLayout();
                if(window.OnAutoScreen || window.Bounds!=previous)throw new Exception("Manual move was undone");
                Screen.Current=phone;
                window.MoveScreen(phone,false);
                previous=window.Bounds;
                window.RefreshLayout();
                if(window.Bounds!=previous)throw new Exception("Windowed mode was resized");
                window.Hide();
                window.Close();
            }
            Console.WriteLine("PASS USB rotation, late resize, manual move and windowed mode");
        }

        static void CheckFit(Dashboard window)
        {
            if(!window.OnAutoScreen || window.Bounds!=Screen.Phone.Bounds ||
               window.Controls[0].Bounds!=window.ClientRectangle)
                throw new Exception("Expected "+Screen.Phone.Bounds+" but got "+window.Bounds);
        }
    }
}
