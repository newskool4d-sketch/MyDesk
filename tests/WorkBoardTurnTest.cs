using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using MyDesk;

// Run with --mock-window for a hidden, synthetic source. Never enumerate
// applications, launch apps, collect actual task data or write screenshots.
internal class WorkBoardTurnTest
{
    [DllImport("user32.dll",SetLastError=true)]
    static extern bool SetWindowPos(IntPtr hwnd,IntPtr after,int x,int y,int width,int height,uint flags);
    static int checks;
    static void Check(bool ok,string what)
    {
        if(!ok)throw new Exception(what);
        checks++;
    }
    const BindingFlags Private=BindingFlags.NonPublic|BindingFlags.Instance;
    sealed class FixtureSource:Form
    {
        static void PaintColors(Graphics g)
        {
            g.Clear(Color.Magenta);
            g.FillRectangle(Brushes.Lime,0,0,240,270);
        }
        protected override void OnPaint(PaintEventArgs e){PaintColors(e.Graphics);}
        protected override void WndProc(ref Message m)
        {
            // An off-screen Form can be clipped by the window manager. Supply
            // deterministic content for the synthetic window's WM_PRINT.
            if((m.Msg==0x317 || m.Msg==0x318) && m.WParam!=IntPtr.Zero){
                using(var g=Graphics.FromHdc(m.WParam))PaintColors(g);
                return;
            }
            base.WndProc(ref m);
        }
    }
    static object Read(WorkBoard board,string name)
    {
        return typeof(WorkBoard).GetField(name,Private).GetValue(board);
    }
    static void Tap(WorkBoard board,Rectangle r)
    {
        var e=new MouseEventArgs(MouseButtons.Left,1,r.X+r.Width/2,r.Y+r.Height/2,0);
        typeof(WorkBoard).GetMethod("OnMouseUp",Private).Invoke(board,new object[]{e});
    }
    static void Fixture(Size stream,int turn)
    {
        using(var source=new FixtureSource{FormBorderStyle=FormBorderStyle.None,ShowInTaskbar=false,
            StartPosition=FormStartPosition.Manual,Bounds=new Rectangle(-11000,-11000,480,270)}){
            source.Show();
            source.Refresh();
            var item=new Controls.WorkWindow{Handle=source.Handle,ProcessId=Process.GetCurrentProcess().Id,Title="테스트"};
            var rows=new List<TaskRow>();
            for(int i=0;i<18;i++)rows.Add(new TaskRow{Title="Task "+i,Status="진행 중"});
            using(var b=new WorkBoard("codex",()=>new List<Controls.WorkWindow>{item},
                ()=>{throw new Exception("Unexpected launch");},(h,p,a)=>new TaskSnapshot{Status="진행 중",Rows=rows},true,turn))
            using(var canvas=new Bitmap(stream.Width,stream.Height)){
                // A child surface can exceed SM_CXMAXTRACK/SM_CYMAXTRACK on
                // a single-monitor test PC. Keep ordinary sizes top-level.
                if(stream.Width>SystemInformation.MaxWindowTrackSize.Width ||
                   stream.Height>SystemInformation.MaxWindowTrackSize.Height){
                    b.TopLevel=false;
                    source.Controls.Add(b);
                }
                b.Bounds=new Rectangle(new Point(-9000,-9000),stream);
                b.Show();
                // The test PC may have a smaller virtual desktop than the simulated
                // display. Resize only this borderless test surface, outside the desktop.
                if(b.ClientSize!=stream)
                    Check(SetWindowPos(b.Handle,IntPtr.Zero,-9000,-9000,stream.Width,stream.Height,0x14),"size fixture");
                Check(b.ClientSize==stream,"exact fixture dimensions "+stream+" "+b.ClientSize);
                var timer=Stopwatch.StartNew();
                var hits=(List<KeyValuePair<Rectangle,Action>>)Read(b,"hits");
                do {
                    Application.DoEvents();
                    b.DrawToBitmap(canvas,b.ClientRectangle);
                    if(b.PreviewActive&&hits.Count>=6)break;
                    Thread.Sleep(25);
                } while(timer.ElapsedMilliseconds<4200);
                Check(b.PreviewActive && hits.Count>=6,"synthetic preview and paging controls");
                Check(b.AccessibleName.Contains(stream.Height+"×"+stream.Width),"logical aspect "+stream+" "+b.ClientSize);
                Check(b.ClientRectangle.Contains(b.Controls[0].Bounds),"home visible");
                Check(b.Controls[0].Width<b.Controls[0].Height,"rotated home");
                foreach(var hit in hits)Check(b.ClientRectangle.Contains(hit.Key),"hit target in canvas");
                var image=hits[1].Key;
                int x=image.X+image.Width/2, y=image.Y+image.Height/2;
                int d=Math.Min(image.Height,image.Width)/5;
                var left=canvas.GetPixel(x,y-turn*d);
                var right=canvas.GetPixel(x,y+turn*d);
                Check(left.G>180&&left.R<40&&right.R>180&&right.B>180,"oriented preview pixels "+stream+" turn="+turn+" "+image+" "+left+" "+right);
                Tap(b,hits[hits.Count-1].Key);
                Check((int)Read(b,"offset")>0,"next page");
                Tap(b,hits[hits.Count-2].Key);
                Check((int)Read(b,"offset")==0,"previous page");
                Tap(b,image);
                Check((bool)Read(b,"zoom"),"preview zoom");
                b.GoBack();
                Check(!(bool)Read(b,"zoom"),"back from zoom");
                item.Minimized=true;
                b.DrawToBitmap(canvas,b.ClientRectangle);
                Check(!b.PreviewActive,"minimized window cleared");
                ((Button)b.Controls[0]).PerformClick();
                Check(b.IsDisposed,"close via rotated home");
            }
        }
    }
    [STAThread] static int Main(string[] args)
    {
        foreach(var s in new[]{new Size(2436,1125),new Size(1125,2436),new Size(667,375),new Size(375,667)}) {
            var r=new Rectangle(15,23,112,44);
            var logical=new Size(s.Height,s.Width);
            Check(WorkBoard.Physical(r,s,0)==r,"identity");
            foreach(int t in new[]{1,-1}){
                var actual=WorkBoard.Physical(r,s,t);
                Check(WorkBoard.Physical(actual,logical,-t)==r,"round trip");
                Check(WorkBoard.Physical(new Rectangle(Point.Empty,logical),s,t)==new Rectangle(Point.Empty,s),"no crop");
            }
        }
        Console.WriteLine("PASS {0} geometry checks",checks);
        if(Array.IndexOf(args,"--mock-window")>=0){
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
            Application.EnableVisualStyles();
            foreach(var s in new[]{new Size(926,428),new Size(428,926),new Size(2436,1125),new Size(1125,2436)})
                foreach(int t in new[]{1,-1})Fixture(s,t);
            Console.WriteLine("PASS {0} geometry and synthetic window checks",checks);
        }
        return 0;
    }
}
