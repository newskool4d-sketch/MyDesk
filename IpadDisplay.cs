using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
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

        [StructLayout(LayoutKind.Sequential)]
        struct PropertyKey
        {
            internal Guid format;
            internal uint id;
        }

        [DllImport("cfgmgr32.dll", CharSet=CharSet.Unicode)]
        static extern int CM_Locate_DevNode(out uint node, string instance, uint flags);

        [DllImport("cfgmgr32.dll", ExactSpelling=true)]
        static extern int CM_Get_Parent(out uint parent, uint node, uint flags);

        [DllImport("cfgmgr32.dll", ExactSpelling=true)]
        static extern int CM_Get_DevNode_PropertyW(uint node, ref PropertyKey key, out uint type,
            [Out] byte[] buffer, ref uint bytes, uint flags);

        // Resolve the composite USB device, not a user-editable friendly name.
        static string UsbProduct(string instance)
        {
            uint node,parent,type;
            if(CM_Locate_DevNode(out node,instance,0)!=0 || CM_Get_Parent(out parent,node,0)!=0)
                return null;
            // DEVPKEY_Device_BusReportedDeviceDesc (devpkey.h), DEVPROP_TYPE_STRING.
            var key=new PropertyKey { format=new Guid("540b947e-8b40-45bc-a8a2-6a0b894cbda2"), id=4 };
            var data=new byte[256];
            uint bytes=(uint)data.Length;
            if(CM_Get_DevNode_PropertyW(parent,ref key,out type,data,ref bytes,0)!=0 ||
                type!=0x12 || bytes<2 || bytes>data.Length || bytes%2!=0) return null;
            return Encoding.Unicode.GetString(data,0,(int)bytes).TrimEnd('\0').Trim();
        }

        internal static bool IsIpad(string id)
        {
            // This iPad Pro's USB data interface. Never save the serial suffix.
            return id.StartsWith(@"USB\VID_05AC&PID_12AB&MI_00\", StringComparison.OrdinalIgnoreCase);
        }

        internal static string Kind(string id, Func<string,string> product)
        {
            if(String.IsNullOrEmpty(id)) return null;
            if(IsIpad(id)) return "ipad";
            const RegexOptions options=RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;
            if(!Regex.IsMatch(id,@"\AUSB\\VID_05AC&PID_[0-9A-F]{4}&MI_00\\[^\\]+\z",options))return null;
            var name=(product(id)??"").Trim();
            if(Regex.IsMatch(name,@"\A(?:Apple )?iPhone(?: 13 Pro Max)?\z",options))return "iphone";
            if(Regex.IsMatch(name,@"\A(?:Apple )?iPad(?: Pro)?\z",options))return "ipad";
            return null;
        }

        internal static bool IsIosInterface(string id, Func<string,string> product)
        {
            return Kind(id,product)!=null;
        }

        internal static string SingleKind(IEnumerable<string> ids, Func<string,string> product)
        {
            string found=null;
            foreach(string id in ids) {
                string kind=Kind(id,product);
                if(kind==null)continue;
                if(found!=null)return null;
                found=kind;
            }
            return found;
        }

        internal static bool HasSingleDevice(IEnumerable<string> ids, Func<string,string> product)
        {
            return SingleKind(ids,product)!=null;
        }

        internal static bool UsbPresent() { return UsbKind()!=null; }

        internal static string UsbKind()
        {
            const int presentUsb = 0x100 | 0x01; // PRESENT | FILTER_ENUMERATOR
            int length;
            if(CM_Get_Device_ID_List_Size(out length, "USB", presentUsb)!=0 || length<2) return null;
            var data=new char[length];
            if(CM_Get_Device_ID_List("USB", data, length, presentUsb)!=0) return null;
            return SingleKind(new string(data).Split('\0'),UsbProduct);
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
            return FindFor(UsbEnabled()?UsbKind():null);
        }

        internal static Screen FindFor(string kind)
        {
            if(kind==null || SystemInformation.MonitorCount<2)return null;
            var names=Adapters().ToArray();
            if(names.Length!=1)return null;
            var screens=Screen.AllScreens.Where(s=>!s.Primary).ToArray();
            var target=SelectTarget(names,screens.Select(s=>s.DeviceName).ToArray(),true,true);
            return screens.FirstOrDefault(s=>s.DeviceName==target);
        }
    }

    // Require two consecutive, matching observations. A manual close or move
    // cannot trigger a new launch until the device disconnects and returns.
    internal sealed class ConnectionState
    {
        string previous,pausedFor,other;
        bool sawOther;

        // Manual choices belong to the USB attachment, even when Windows changes its display ID.
        internal void Pause(string kind) { if(kind!=null){pausedFor=kind;sawOther=false;} }
        internal void Resume() { pausedFor=null;sawOther=false;Reset(); }
        internal bool Paused(string kind)
        {
            if(pausedFor==null)return false;
            if(kind==pausedFor){sawOther=false;return true;}
            if(sawOther && kind==other){pausedFor=null;sawOther=false;return false;}
            other=kind;
            sawOther=true;
            return true;
        }
        internal string Active { get; private set; }
        internal static string Key(string kind,string screen)
        {
            return kind==null || screen==null ? null : kind+"|"+screen;
        }
        internal void Reset(){previous=null;Active=null;}
        internal bool Update(string candidate)
        {
            bool changed=candidate==previous && candidate!=Active;
            previous=candidate;
            if(changed) Active=candidate;
            return changed;
        }
    }
}
