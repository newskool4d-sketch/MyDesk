using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;

namespace MyDesk
{
    // DWM composes the ordinary board directly. Only a rotated USB board needs
    // an in-memory window image, because DWM thumbnails are axis-aligned.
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
        [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd,out Rect box);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
        [DllImport("user32.dll")] static extern bool GetWindowDisplayAffinity(IntPtr hwnd,out uint affinity);
        [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr hwnd,IntPtr dc,uint flags);
        IntPtr token,source;
        int sourcePid;
        Rectangle placed;
        Bitmap frame;
        int generation;
        DateTime rendered;
        static readonly SemaphoreSlim renderSlots=new SemaphoreSlim(2);
        internal bool Loading {get; private set;}

        static bool Allowed(IntPtr hwnd,int expected)
        {
            int pid;
            uint affinity;
            return hwnd!=IntPtr.Zero && expected>0 && GetWindowThreadProcessId(hwnd,out pid)!=0 &&
                pid==expected && IsWindowVisible(hwnd) && !IsIconic(hwnd) &&
                (!GetWindowDisplayAffinity(hwnd,out affinity) || affinity==0);
        }
        static bool HasContent(Bitmap image)
        {
            // A compositor may report success with a completely black surface.
            // Treat that as unavailable rather than showing a stale preview.
            for(int y=1;y<8;y++)for(int x=1;x<8;x++)
                if((image.GetPixel(image.Width*x/8,image.Height*y/8).ToArgb()&0xffffff)!=0)return true;
            return false;
        }
        // Ask only the selected work window to paint. No desktop pixel reads,
        // files, wireless messages or fallback to another window.
        static Bitmap RenderWindow(IntPtr hwnd,int pid)
        {
            Rect bounds;
            if(!Allowed(hwnd,pid) || !GetWindowRect(hwnd,out bounds))return null;
            int w=bounds.right-bounds.left,h=bounds.bottom-bounds.top;
            if(w<=0 || h<=0 || w>8192 || h>8192 || (long)w*h>12000000)return null;
            Bitmap buffer=null;
            try {
                buffer=new Bitmap(w,h,System.Drawing.Imaging.PixelFormat.Format32bppRgb);
                const uint RenderFullContent=2;
                foreach(uint flags in new uint[]{RenderFullContent,0}) {
                    if(!Allowed(hwnd,pid))return null;
                    using(var surface=Graphics.FromImage(buffer)) {
                        var dc=surface.GetHdc();
                        try {
                            if(!PrintWindow(hwnd,dc,flags))return null;
                        } finally {surface.ReleaseHdc(dc);}
                    }
                    if(!Allowed(hwnd,pid))return null;
                    if(!HasContent(buffer))continue;
                    var result=buffer;
                    buffer=null;
                    return result;
                }
                return null;
            } finally {if(buffer!=null)buffer.Dispose();}
        }
        internal async void RefreshFrame(Controls.WorkWindow item,Action redraw)
        {
            if(item==null || item.Minimized || !Allowed(item.Handle,item.ProcessId)){
                Dispose();return;
            }
            if(item.Handle!=source || item.ProcessId!=sourcePid) {
                Dispose();source=item.Handle;sourcePid=item.ProcessId;
            }
            // PrintWindow can block on another process. Do not block the UI
            // or accumulate requests against an unresponsive application.
            if(Loading || !renderSlots.Wait(0))return;
            int request=generation,pid=sourcePid;
            IntPtr hwnd=source;
            Loading=true;
            Bitmap result=null;
            try {
                result=await Task.Run(()=>RenderWindow(hwnd,pid));
            } catch(ArgumentException) {} catch(ExternalException) {} catch(OutOfMemoryException) {}
            finally {renderSlots.Release();}
            if(request!=generation) {
                if(result!=null)result.Dispose();
                return;
            }
            Loading=false;
            if(frame!=null)frame.Dispose();
            frame=result;
            rendered=DateTime.UtcNow;
            redraw();
        }
        internal bool DrawFrame(Graphics g,Controls.WorkWindow item,Rectangle area)
        {
            if(item==null || item.Minimized || item.Handle!=source || item.ProcessId!=sourcePid || !Allowed(source,sourcePid)){
                Dispose();return false;
            }
            if(frame==null || (DateTime.UtcNow-rendered).TotalSeconds>5)return false;
            var box=Fit(area,frame.Size);
            if(box.Width<1 || box.Height<1)return false;
            g.DrawImage(frame,box);
            return true;
        }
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
            generation++;
            Loading=false;
            if(frame!=null){frame.Dispose();frame=null;}
            if(token!=IntPtr.Zero) DwmUnregisterThumbnail(token);
            token=source=IntPtr.Zero;
            placed=Rectangle.Empty;
        }
    }
}
