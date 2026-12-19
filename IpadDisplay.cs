using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Win32;

namespace MyDesk
{
    // Screen numbers and coordinates change as Windows rebuilds the display topology.
    internal static class IpadDisplay
    {
        [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
        struct DisplayDevice
        {
            internal int size;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] internal string name;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] internal string description;
            internal int flags;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] internal string id;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] internal string key;
        }

        [DllImport("user32.dll", CharSet=CharSet.Unicode)]
        static extern bool EnumDisplayDevices(string device, int index, ref DisplayDevice info, int flags);

        [DllImport("cfgmgr32.dll", CharSet=CharSet.Unicode)]
        static extern int CM_Get_Device_ID_List_Size(out int length, string filter, int flags);

        [DllImport("cfgmgr32.dll", CharSet=CharSet.Unicode)]
        static extern int CM_Get_Device_ID_List(string filter, [Out] char[] list, int length, int flags);

        internal static bool IsIpad(string id)
        {
            // This iPad Pro's USB data interface. Never save the serial suffix.
            return id.StartsWith(@"USB\VID_05AC&PID_12AB&MI_00\", StringComparison.OrdinalIgnoreCase);
        }

        internal static bool UsbPresent()
        {
            const int presentUsb = 0x100 | 0x01; // PRESENT | FILTER_ENUMERATOR
            int length;
            if(CM_Get_Device_ID_List_Size(out length, "USB", presentUsb)!=0 || length<2) return false;
            var data=new char[length];
            if(CM_Get_Device_ID_List("USB", data, length, presentUsb)!=0) return false;
            return new string(data).Split('\0').Any(IsIpad);
        }

        internal static bool UsbEnabled()
        {
            using(var key=Registry.LocalMachine.OpenSubKey(@"SOFTWARE\datronicsoft\spacedesk\Service"))
                return key!=null && Object.Equals(key.GetValue("IosUsbControlEnabled"),1);
        }

        static IEnumerable<string> Adapters()
        {
            var info=new DisplayDevice();
            info.size=Marshal.SizeOf(info);
            for(int i=0;EnumDisplayDevices(null,i,ref info,0);i++) {
                if((info.flags&1)==0) continue;
                if(String.Equals(info.description,"spacedesk Graphics Adapter",StringComparison.OrdinalIgnoreCase))
                    yield return info.name;
            }
        }

        internal static string SelectTarget(string[] adapters, string[] secondary, bool enabled, bool present)
        {
            return enabled && present && adapters.Length==1 && secondary.Contains(adapters[0])
                ? adapters[0] : null;
        }

        internal static Screen Find()
        {
            if(SystemInformation.MonitorCount<2) return null;
            var names=Adapters().ToArray();
            if(names.Length!=1) return null;
            var screens=Screen.AllScreens.Where(s=>!s.Primary).ToArray();
            var target=SelectTarget(names,screens.Select(s=>s.DeviceName).ToArray(),UsbEnabled(),UsbPresent());
            return screens.FirstOrDefault(s=>s.DeviceName==target);
        }
    }

    // Require two consecutive, matching observations. A manual close or move
    // cannot trigger a new launch until the iPad disconnects and returns.
    internal sealed class ConnectionState
    {
        string previous;
        internal string Active { get; private set; }
        internal bool Update(string candidate)
        {
            bool changed=candidate==previous && candidate!=Active;
            previous=candidate;
            if(changed) Active=candidate;
            return changed;
        }
    }
}
