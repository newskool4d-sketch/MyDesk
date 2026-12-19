using System;
using System.Drawing;
using System.Runtime.InteropServices;

namespace MyDesk
{
    // DWM composes directly into the board. MyDesk never receives pixel buffers.
    internal sealed class LivePreview : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        struct Rect { public int left,top,right,bottom; }
        [StructLayout(LayoutKind.Sequential)]
        struct Properties {
            public uint flags;
            public Rect destination,source;
            public byte opacity;
            public int visible,clientOnly;
        }
        [DllImport("dwmapi.dll")] static extern int DwmRegisterThumbnail(IntPtr dst,IntPtr src,out IntPtr thumb);
        [DllImport("dwmapi.dll")] static extern int DwmUpdateThumbnailProperties(IntPtr thumb,ref Properties props);
        [DllImport("dwmapi.dll")] static extern int DwmQueryThumbnailSourceSize(IntPtr thumb,out Size size);
        [DllImport("dwmapi.dll")] static extern int DwmUnregisterThumbnail(IntPtr thumb);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out int pid);
        IntPtr token,source;
        int sourcePid;
        Rectangle placed;
        internal static Rectangle Fit(Rectangle area,Size size)
        {
            if(area.Width<=0 || area.Height<=0 || size.Width<=0 || size.Height<=0) return Rectangle.Empty;
            double ratio=Math.Min((double)area.Width/size.Width,(double)area.Height/size.Height);
            int w=(int)Math.Round(size.Width*ratio),h=(int)Math.Round(size.Height*ratio);
            return new Rectangle(area.Left+(area.Width-w)/2,area.Top+(area.Height-h)/2,w,h);
        }
        internal bool Show(IntPtr destination, Controls.WorkWindow item,Rectangle area)
        {
            int pid;
            if(item==null || item.Minimized || GetWindowThreadProcessId(item.Handle,out pid)==0 || pid!=item.ProcessId) {
                Dispose(); return false;
            }
            if(item.Handle!=source || pid!=sourcePid) {
                Dispose();
                if(DwmRegisterThumbnail(destination,item.Handle,out token)!=0) return false;
                source=item.Handle;
                sourcePid=pid;
            }
            Size size;
            if(DwmQueryThumbnailSourceSize(token,out size)!=0) { Dispose();return false; }
            var box=Fit(area,size);
            if(box.IsEmpty) { Dispose();return false; }
            if(box==placed) return true;
            var props=new Properties {
                flags=1|4|8,visible=1,opacity=255,
                destination=new Rect{left=box.Left,top=box.Top,right=box.Right,bottom=box.Bottom}
            };
            if(DwmUpdateThumbnailProperties(token,ref props)!=0) { Dispose();return false; }
            placed=box;
            return true;
        }
        public void Dispose()
        {
            if(token!=IntPtr.Zero) DwmUnregisterThumbnail(token);
            token=source=IntPtr.Zero;
            placed=Rectangle.Empty;
        }
    }
}
