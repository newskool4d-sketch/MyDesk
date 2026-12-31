using System;
using System.Runtime.InteropServices;
using System.Text;

namespace MyDesk
{
    internal static class DisplayTopology
    {
        const uint ActivePaths=2, IndirectWired=16;
        const uint Extend=0x4, Apply=0x80;
        const string Driver="spacedesk Graphics Adapter";

        // DISPLAYCONFIG_PATH_INFO, without QDC_VIRTUAL_MODE_AWARE. GDI screen
        // numbers cannot distinguish two targets sharing one desktop source.
        [StructLayout(LayoutKind.Explicit,Size=72)]
        internal struct DisplayPath
        {
            [FieldOffset(0)] internal long sourceAdapter;
            [FieldOffset(8)] internal uint sourceId;
            [FieldOffset(12)] internal uint sourceIndex;
            [FieldOffset(20)] internal long adapter;
            [FieldOffset(28)] internal uint id;
            [FieldOffset(36)] internal uint technology;
            [FieldOffset(40)] internal uint rotation;
            [FieldOffset(60)] internal int available;
            [FieldOffset(68)] internal uint flags;
        }

        [StructLayout(LayoutKind.Sequential,Pack=4)]
        struct Header
        {
            internal uint type,size;
            internal long adapter;
            internal uint id;
        }

        [StructLayout(LayoutKind.Sequential,Pack=4,CharSet=CharSet.Unicode)]
        struct SourceName
        {
            internal Header header;
            [MarshalAs(UnmanagedType.ByValTStr,SizeConst=32)] internal string name;
        }

        [StructLayout(LayoutKind.Sequential,Pack=4,CharSet=CharSet.Unicode)]
        struct TargetName
        {
            internal Header header;
            internal uint flags,technology,edid,connector;
            [MarshalAs(UnmanagedType.ByValTStr,SizeConst=64)] internal string friendly;
            [MarshalAs(UnmanagedType.ByValTStr,SizeConst=128)] internal string path;
        }

        [StructLayout(LayoutKind.Sequential,Pack=4,CharSet=CharSet.Unicode)]
        struct AdapterName
        {
            internal Header header;
            [MarshalAs(UnmanagedType.ByValTStr,SizeConst=128)] internal string path;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct PropertyKey
        {
            internal Guid format;
            internal uint id;
        }

        [DllImport("user32.dll")]
        static extern int GetDisplayConfigBufferSizes(uint flags,out uint paths,out uint modes);
        [DllImport("user32.dll")]
        static extern int QueryDisplayConfig(uint flags,ref uint paths,[Out] DisplayPath[] entries,
            ref uint modes,[Out] byte[] modeData,IntPtr topology);
        [DllImport("user32.dll")]
        static extern int DisplayConfigGetDeviceInfo(ref TargetName name);
        [DllImport("user32.dll")]
        static extern int DisplayConfigGetDeviceInfo(ref AdapterName name);
        [DllImport("user32.dll")]
        static extern int DisplayConfigGetDeviceInfo(ref SourceName name);
        [DllImport("user32.dll",EntryPoint="SetDisplayConfig")]
        static extern int ConfigurePaths(uint pathCount,[In] DisplayPath[] paths,
            uint modeCount,[In] byte[] modes,uint flags);
        [DllImport("user32.dll")]
        static extern int SetDisplayConfig(uint paths,IntPtr pathData,uint modes,IntPtr modeData,uint flags);
        [DllImport("cfgmgr32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
        static extern int CM_Get_Device_Interface_PropertyW(string path,ref PropertyKey key,out uint type,
            [Out] byte[] buffer,ref uint bytes,uint flags);
        [DllImport("cfgmgr32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
        static extern int CM_Locate_DevNodeW(out uint node,string id,uint flags);
        [DllImport("cfgmgr32.dll",ExactSpelling=true)]
        static extern int CM_Get_Parent(out uint parent,uint node,uint flags);
        [DllImport("cfgmgr32.dll",ExactSpelling=true)]
        static extern int CM_Get_DevNode_PropertyW(uint node,ref PropertyKey key,out uint type,
            [Out] byte[] buffer,ref uint bytes,uint flags);

        // Follow the active target's PnP interface. Ignore any inactive
        // spacedesk adapters and the monitor's user-facing name.
        static string DeviceDescription(string path,bool monitor)
        {
            if(String.IsNullOrWhiteSpace(path)) return null;
            const uint text=0x12; // DEVPROP_TYPE_STRING
            var instance=new PropertyKey{format=new Guid("78c34fc8-104a-4aca-9ea4-524d52996e57"),id=256};
            var desc=new PropertyKey{format=new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"),id=2};
            byte[] data=new byte[1024];
            uint type,node,bytes=(uint)data.Length;
            if(CM_Get_Device_Interface_PropertyW(path,ref instance,out type,data,ref bytes,0)!=0 ||
                type!=text || bytes<2 || bytes>data.Length || bytes%2!=0) return null;
            string id=Encoding.Unicode.GetString(data,0,(int)bytes).TrimEnd('\0');
            if(String.IsNullOrWhiteSpace(id) || CM_Locate_DevNodeW(out node,id,0)!=0) return null;
            if(monitor) {
                uint parent;
                if(CM_Get_Parent(out parent,node,0)!=0) return null;
                node=parent;
            }
            bytes=(uint)data.Length;
            if(CM_Get_DevNode_PropertyW(node,ref desc,out type,data,ref bytes,0)!=0 ||
                type!=text || bytes<2 || bytes>data.Length || bytes%2!=0) return null;
            return Encoding.Unicode.GetString(data,0,(int)bytes).TrimEnd('\0');
        }

        static string DriverFor(DisplayPath path)
        {
            var target=new TargetName{header=new Header{type=2,size=(uint)Marshal.SizeOf(typeof(TargetName)),
                adapter=path.adapter,id=path.id}};
            if(DisplayConfigGetDeviceInfo(ref target)==0) {
                string parent=DeviceDescription(target.path,true);
                if(!String.IsNullOrEmpty(parent)) return parent;
            }
            var adapter=new AdapterName{header=new Header{type=4,size=(uint)Marshal.SizeOf(typeof(AdapterName)),
                adapter=path.adapter}};
            return DisplayConfigGetDeviceInfo(ref adapter)==0 ? DeviceDescription(adapter.path,false) : null;
        }

        internal static bool IsClone(DisplayPath[] paths,Func<DisplayPath,string> driverFor)
        {
            if(paths==null || paths.Length!=2) return false;
            var viewer=paths[0].technology==IndirectWired ? paths[0] : paths[1];
            var panel=paths[0].technology==IndirectWired ? paths[1] : paths[0];
            if(viewer.technology!=IndirectWired || panel.available==0 || viewer.available==0 ||
                (viewer.flags&1)==0 || (panel.flags&1)==0 ||
                panel.sourceAdapter!=viewer.sourceAdapter || panel.sourceId!=viewer.sourceId ||
                (panel.adapter==viewer.adapter && panel.id==viewer.id)) return false;
            // Built-in display, LVDS, embedded DisplayPort or embedded UDI.
            if(panel.technology!=0x80000000 && panel.technology!=6 &&
               panel.technology!=11 && panel.technology!=13) return false;
            return String.Equals(driverFor(viewer),Driver,StringComparison.OrdinalIgnoreCase);
        }

        static bool Active(out DisplayPath[] paths,out byte[] modeData)
        {
            paths=null;
            modeData=null;
            uint count,modes;
            if(GetDisplayConfigBufferSizes(ActivePaths,out count,out modes)!=0 ||
                count<2 || count>256 || modes==0 || modes>512) return false;
            paths=new DisplayPath[count];
            // The buffer sizes are upper bounds. Use only the returned path count.
            modeData=new byte[modes*64]; // sizeof(DISPLAYCONFIG_MODE_INFO)
            if(QueryDisplayConfig(ActivePaths,ref count,paths,ref modes,modeData,IntPtr.Zero)!=0 ||
                count<2 || modes==0) return false;
            Array.Resize(ref paths,(int)count);
            Array.Resize(ref modeData,(int)modes*64);
            return true;
        }

        internal static bool IsSpacedeskClone()
        {
            DisplayPath[] paths;
            byte[] modes;
            return Active(out paths,out modes) && IsClone(paths,DriverFor);
        }

        static string Source(DisplayPath path)
        {
            var name=new SourceName{header=new Header{type=1,size=(uint)Marshal.SizeOf(typeof(SourceName)),
                adapter=path.sourceAdapter,id=path.sourceId}};
            return DisplayConfigGetDeviceInfo(ref name)==0?name.name:null;
        }

        // Keep all other paths and timings unchanged. Never rotate a cloned source.
        internal static bool RotateSource(DisplayPath[] paths,byte[] modes,int index,int width,int height)
        {
            if(index<0 || index>=paths.Length || width<=0 || height<=0 || width==height)return false;
            var p=paths[index];
            if(p.rotation<1 || p.rotation>4 || p.sourceIndex>=modes.Length/64 ||
                (p.flags&1)==0 || p.available==0)return false;
            for(int i=0;i<paths.Length;i++)
                if(i!=index && paths[i].sourceAdapter==p.sourceAdapter && paths[i].sourceId==p.sourceId)return false;
            int offset=(int)p.sourceIndex*64;
            if(BitConverter.ToUInt32(modes,offset)!=1 || BitConverter.ToUInt32(modes,offset+4)!=p.sourceId ||
                BitConverter.ToInt64(modes,offset+8)!=p.sourceAdapter ||
                BitConverter.ToInt32(modes,offset+16)!=width || BitConverter.ToInt32(modes,offset+20)!=height)return false;
            BitConverter.GetBytes(height).CopyTo(modes,offset+16);
            BitConverter.GetBytes(width).CopyTo(modes,offset+20);
            paths[index].rotation=((p.rotation-1)^1)+1;
            return true;
        }

        internal static int RotateDisplay(string name,int width,int height,Func<bool> stillCurrent,bool testOnly)
        {
            const uint Supplied=0x20,Validate=0x40;
            DisplayPath[] paths;
            byte[] modes;
            if(String.IsNullOrEmpty(name) || !Active(out paths,out modes))return -1;
            int index=Array.FindIndex(paths,p=>String.Equals(Source(p),name,StringComparison.OrdinalIgnoreCase));
            if(!RotateSource(paths,modes,index,width,height))return -2;
            uint count=(uint)paths.Length,modeCount=(uint)modes.Length/64;
            int code=ConfigurePaths(count,paths,modeCount,modes,Supplied|Validate);
            if(testOnly || code!=0)return code;
            if(!stillCurrent())return -3;
            return ConfigurePaths(count,paths,modeCount,modes,Supplied|Apply);
        }

        // The caller owns USB checks, consent and retries. After a successful
        // request the caller must still wait for a real extended screen.
        internal static bool TryExtend()
        {
            return IsSpacedeskClone() &&
                SetDisplayConfig(0,IntPtr.Zero,0,IntPtr.Zero,Extend|Apply)==0;
        }
    }
}
