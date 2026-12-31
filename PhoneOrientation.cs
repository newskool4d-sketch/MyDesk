using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace MyDesk
{
    // Use the live pixel dimensions. A viewer connected in portrait can report
    // that as its native (zero degree) mode.
    internal static class PhoneOrientation
    {
        const uint Current=0xffffffff, Test=2;
        const uint Orientation=0x80, Width=0x80000, Height=0x100000;

        // DEVMODEW display union. Retain the rest of the mode returned by Windows.
        [StructLayout(LayoutKind.Explicit,Size=220)]
        internal struct Mode
        {
            [FieldOffset(68)] internal ushort size;
            [FieldOffset(70)] internal ushort extra;
            [FieldOffset(72)] internal uint fields;
            [FieldOffset(84)] internal uint rotation;
            [FieldOffset(172)] internal int width;
            [FieldOffset(176)] internal int height;
        }

        [DllImport("user32.dll",CharSet=CharSet.Unicode)]
        static extern bool EnumDisplaySettings(string name,uint index,ref Mode mode);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)]
        static extern int ChangeDisplaySettingsEx(string name,ref Mode mode,IntPtr hwnd,uint flags,IntPtr param);

        internal static string Direction(int width,int height)
        {
            if(width<=0 || height<=0 || width==height)return null;
            return width>height?"landscape":"portrait";
        }

        internal static bool Prepare(ref Mode mode,string requested)
        {
            string before=Direction(mode.width,mode.height);
            if(before==null || mode.rotation>3 || (requested!="portrait" && requested!="landscape") ||
                requested==before)return false;
            int width=mode.width;
            mode.width=mode.height;
            mode.height=width;
            // The opposite button must restore the original angle even for flipped displays.
            mode.rotation^=1;
            mode.fields=Orientation|Width|Height;
            mode.extra=0;
            return true;
        }

        internal static bool Read(string name,out Mode mode)
        {
            mode=new Mode{size=(ushort)Marshal.SizeOf(typeof(Mode))};
            return !String.IsNullOrEmpty(name) && EnumDisplaySettings(name,Current,ref mode);
        }

        internal static Screen Target(string name)
        {
            if(String.IsNullOrEmpty(name) || IpadDisplay.UsbKind()!="iphone")return null;
            var phone=IpadDisplay.FindFor("iphone");
            return phone!=null && !phone.Primary && phone.DeviceName==name?phone:null;
        }

        internal static int TestMode(string name,Mode mode)
        {
            return ChangeDisplaySettingsEx(name,ref mode,IntPtr.Zero,Test,IntPtr.Zero);
        }

        // Never accept a display identifier from the page. Recheck after the
        // driver test in case the phone was unplugged or the display was reused.
        internal static bool Request(string name,string requested)
        {
            Mode mode;
            var link=IpadDisplay.Association;
            if(!link.Allows("iphone",name) || !link.Stable || Target(name)==null || !Read(name,out mode))return false;
            int version=link.Version;
            if(Direction(mode.width,mode.height)==requested && requested!=null)return true;
            Mode next=mode;
            if(!Prepare(ref next,requested))return false;
            Func<bool> unchanged=delegate {
                Mode latest;
                return link.Version==version && link.Allows("iphone",name) && IpadDisplay.UsbEnabled() &&
                    Target(name)!=null && Read(name,out latest) && latest.rotation==mode.rotation &&
                    latest.width==mode.width && latest.height==mode.height;
            };
            // Some indirect displays reject GDI rotation even though their active
            // display path supports it. Validate the exact alternate path first.
            if(TestMode(name,next)!=0)
                return DisplayTopology.RotateDisplay(name,mode.width,mode.height,unchanged,false)==0;
            if(!unchanged())return false;
            // Apply only to this display, without saving a system preference.
            return ChangeDisplaySettingsEx(name,ref next,IntPtr.Zero,0,IntPtr.Zero)==0;
        }
    }
}
