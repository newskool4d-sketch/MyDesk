using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Item = MyDesk.Controls.WorkWindow;

namespace MyDesk
{
    // Top-level owned form required for DWM. Only this view holds window titles.
    internal sealed class WorkBoard : Form
    {
        sealed class HomeKey : System.Windows.Forms.Button
        {
            readonly WorkBoard board;
            internal HomeKey(WorkBoard board) {
                this.board=board;
                AccessibleName="MyDesk로 돌아가기";
                BackColor=board.mist;
                ForeColor=board.ink;
                FlatStyle=FlatStyle.Flat;
                Click+=delegate {board.Close();};
            }
            protected override void OnPaint(PaintEventArgs e)
            {
                var g=e.Graphics;
                g.SmoothingMode=SmoothingMode.AntiAlias;
                var area=Rectangle.Inflate(board.Canvas(g,ClientSize),-1,-1);
                board.Box(g,area,Focused && ShowFocusCues?board.soft:board.card,13,true);
                board.Line(g,Text,area,14,board.ink,true,true);
            }
        }
        // Owned by this form so simultaneous work boards never share mutable theme state.
        readonly Color ink,muted,rule,blue,soft,mist,card,onBlue,control,green,warm,error,quietDot,track,model;
        readonly Color frameBackground,frameText,frameCaption,markTile;
        static readonly Color brandBlue=Color.FromArgb(49,94,235);
        readonly HomeKey home;
        readonly string app, label;
        readonly Func<List<Item>> list;
        readonly Func<string> launch;
        readonly Func<IntPtr,int,string,TaskSnapshot> scan;
        readonly LivePreview preview=new LivePreview();
        readonly int turn;
        readonly Timer refresh=new Timer {Interval=1700};
        readonly List<KeyValuePair<Rectangle,Action>> hits=new List<KeyValuePair<Rectangle,Action>>();
        readonly Dictionary<IntPtr,TaskSnapshot> snapshots=new Dictionary<IntPtr,TaskSnapshot>();
        List<Item> windows=new List<Item>();
        List<TaskRow> recent;
        Item selected;
        DateTime lastScan;
        bool zoom, reading, querying, closed;
        int offset;
        string message="", historyNote="", quotaStamp="";
        DateTime quotaCheck;
        static readonly System.Threading.SemaphoreSlim scanSlots=new System.Threading.SemaphoreSlim(2);
        internal bool PreviewActive { get; private set; }
        internal WorkBoard(string app,Func<List<Item>> list,Func<string> launch,
            Func<IntPtr,int,string,TaskSnapshot> scan, bool dark = false, int turn = 0)
        {
            this.turn=turn==1 || turn==-1?turn:0;
            mist=dark?Color.FromArgb(11,16,26):Color.FromArgb(241,244,248);
            card=dark?Color.FromArgb(24,34,50):Color.White;
            ink=dark?Color.FromArgb(240,245,255):Color.FromArgb(22,35,56);
            muted=dark?Color.FromArgb(175,191,213):Color.FromArgb(83,101,127);
            rule=dark?Color.FromArgb(49,65,87):Color.FromArgb(221,229,240);
            blue=dark?Color.FromArgb(145,181,255):brandBlue;
            onBlue=dark?Color.FromArgb(12,27,52):Color.White;
            soft=dark?Color.FromArgb(38,65,106):Color.FromArgb(232,239,255);
            control=dark?Color.FromArgb(38,53,76):mist;
            green=dark?Color.FromArgb(104,225,190):Color.FromArgb(8,124,92);
            warm=dark?Color.FromArgb(255,194,116):Color.FromArgb(163,88,12);
            error=dark?Color.FromArgb(255,151,145):Color.FromArgb(188,58,54);
            quietDot=dark?Color.FromArgb(128,149,175):Color.FromArgb(169,181,201);
            track=dark?rule:mist;
            model=dark?Color.FromArgb(106,216,188):Color.FromArgb(20,163,128);
            // Native orientation uses a DWM thumbnail. A rotated board draws
            // the preview and its frame into the same logical canvas.
            frameBackground=dark?Color.FromArgb(19,29,45):ink;
            frameText=dark?ink:Color.White;
            frameCaption=dark?muted:Color.FromArgb(201,215,236);
            markTile=dark?control:Color.White;
            this.app=app;this.list=list;this.launch=launch;this.scan=scan;
            label=app=="codex"?"Codex":app=="claude"?"Claude":"Antigravity";
            Text="MyDesk · "+label;
            ShowInTaskbar=false; FormBorderStyle=FormBorderStyle.None;
            BackColor=mist;
            ForeColor=ink;
            DoubleBuffered=true; StartPosition=FormStartPosition.Manual;
            AutoScaleMode=AutoScaleMode.None;
            home=new HomeKey(this);
            Controls.Add(home);
            if(app=="antigravity")refresh.Interval=1150;
            refresh.Tick+=delegate { UpdateBoard(); };
            Shown+=delegate {
                UpdateBoard();
                if(app=="antigravity" && selected==null) ReadModels();
                refresh.Start();
            };
            KeyPreview=true;
            KeyDown+=delegate(object s,KeyEventArgs e) {
                if(e.KeyCode==Keys.Escape) {e.Handled=true;GoBack();}
                if(e.KeyCode==Keys.Left) SelectNext(-1);
                if(e.KeyCode==Keys.Right) SelectNext(1);
            };
        }

        void UpdateBoard()
        {
            if(closed) return;
            var fresh=list();
            // Keep numbering stable when foreground order changes.
            windows=windows.Select(old=>fresh.FirstOrDefault(n=>n.Handle==old.Handle && n.ProcessId==old.ProcessId))
                .Where(n=>n!=null).ToList();
            foreach(var stale in snapshots.Keys.Where(k=>!windows.Any(w=>w.Handle==k)).ToList()) snapshots.Remove(stale);
            windows.AddRange(fresh.Where(n=>!windows.Contains(n)));
            var active=selected==null ? null : windows.FirstOrDefault(w=>w.Handle==selected.Handle && w.ProcessId==selected.ProcessId);
            if(active==null && selected!=null) {
                preview.Dispose(); zoom=false; offset=0;lastScan=DateTime.MinValue;
            }
            selected=active??windows.FirstOrDefault();
            if(turn!=0)preview.RefreshFrame(selected,Invalidate);
            if(app=="antigravity" && recent!=null && (DateTime.UtcNow-quotaCheck).TotalSeconds>=3)
                ReadModels();
            if(zoom && (selected==null || selected.Minimized))zoom=false;
            if(selected!=null && selected.Minimized) snapshots.Remove(selected.Handle);
            if(selected!=null && !selected.Minimized && (DateTime.UtcNow-lastScan).TotalSeconds>=(app=="antigravity"?1:4))
                Scan(selected);
            Invalidate();
        }

        async void Scan(Item item)
        {
            if(reading || !scanSlots.Wait(0)) return;
            reading=true;lastScan=DateTime.UtcNow;
            try {
                var job=Task.Run(()=> {
                    try {return scan(item.Handle,item.ProcessId,app);}
                    catch(Exception) {return new TaskSnapshot();}
                    finally {scanSlots.Release();}
                });
                var timeout=Task.Delay(5500);
                var finished=await Task.WhenAny(job,timeout);
                if(closed || !windows.Any(w=>w.Handle==item.Handle && w.ProcessId==item.ProcessId)) return;
                var result=finished==job ? job.Result : new TaskSnapshot();
                // Electron may expose only a frame on the first pass. Retry once
                // before replacing the list when the renderer is still loading.
                if(result.Rows.Count==0 && result.Status=="상태 미확인" && finished==job && !closed) {
                    await Task.Delay(550);
                    if(closed || !windows.Any(w=>w.Handle==item.Handle && w.ProcessId==item.ProcessId))return;
                    if(scanSlots.Wait(0)) {
                        var retry=Task.Run(()=>{try{return scan(item.Handle,item.ProcessId,app);}
                            catch(Exception){return new TaskSnapshot();} finally{scanSlots.Release();}});
                        if(await Task.WhenAny(retry,Task.Delay(4500))==retry)result=retry.Result;
                    }
                }
                if(!closed && windows.Any(w=>w.Handle==item.Handle && w.ProcessId==item.ProcessId && !w.Minimized)) {
                    if(app=="antigravity") {
                        TaskSnapshot last;
                        snapshots.TryGetValue(item.Handle,out last);
                        AntigravityView.Track(result,last,DateTime.UtcNow);
                        if(selected!=null && selected.Handle==item.Handle && recent==null &&
                            (last==null || last.Route!=result.Route || (last.Status!=result.Status && result.Status=="진행 중")))offset=0;
                    }
                    snapshots[item.Handle]=result;
                }
            } finally {
                reading=false;
                if(!closed) Invalidate();
            }
        }

        void ReadModels()
        {
            quotaCheck=DateTime.UtcNow;
            historyNote="최근 24시간 이내의 유효한 모델 한도가 없습니다.";
            try {recent=Limits.ModelLimits(out quotaStamp).Select(pair=>new TaskRow{Title=pair.Key,Status=pair.Value}).ToList();}
            catch(Exception) { recent=new List<TaskRow>();historyNote="모델 한도 파일을 확인하세요."; }
            Invalidate();
        }

        async void History()
        {
            if(querying) return;
            offset=0;
            if(recent!=null) {recent=null;Invalidate();return;}
            if(app=="antigravity") { ReadModels();return; }
            querying=true;historyNote="최근 대화를 확인하고 있습니다.";
            recent=new List<TaskRow>();Invalidate();
            try {
                var rows=await Task.Run(()=>CodexThreads.Read());
                if(closed) return;
                recent=rows;historyNote="제목이 있는 최근 대화가 없습니다.";
            } catch(Exception) {historyNote="최근 대화를 읽지 못했습니다. Codex 앱과 CLI를 확인하세요.";}
            finally {querying=false; if(!closed) Invalidate();}
        }

        void SelectNext(int delta)
        {
            if(windows.Count<2) return;
            selected=windows[(windows.IndexOf(selected)+delta+windows.Count)%windows.Count];
            if(turn!=0)preview.RefreshFrame(selected,Invalidate);
            offset=0;message="";zoom=false;
            lastScan=DateTime.MinValue;
            if(recent==null) Scan(selected);
            Invalidate();
        }

        void OpenOnPc()
        {
            try {
                if(selected==null) message=launch();
                else {
                    var item=list().FirstOrDefault(w=>w.Handle==selected.Handle && w.ProcessId==selected.ProcessId);
                    if(item==null) {message="창이 닫혔습니다.";UpdateBoard();return;}
                    MyDesk.Controls.ShowWorkWindow(item);
                    message="";
                }
            } catch(InvalidOperationException ex) {message=ex.Message;}
            catch(Exception) {message="앱 실행 경로를 확인하세요.";}
            Invalidate();
        }

        internal void GoBack(){if(zoom) Toggle();else Close();}
        void Toggle(){zoom=!zoom;Invalidate();}
        // Match dashboard.css: +1 is clockwise in the original USB stream.
        // DWM, child windows and mouse events all use physical coordinates.
        internal static Rectangle Physical(Rectangle box,Size size,int turn)
        {
            if(turn==1)return new Rectangle(size.Width-box.Bottom,box.Left,box.Height,box.Width);
            if(turn==-1)return new Rectangle(box.Top,size.Height-box.Right,box.Height,box.Width);
            return box;
        }
        Rectangle Canvas(Graphics g,Size size)
        {
            if(turn==0)return new Rectangle(Point.Empty,size);
            g.TranslateTransform(turn==1?size.Width:0,turn==-1?size.Height:0);
            g.RotateTransform(turn*90);
            return new Rectangle(0,0,size.Height,size.Width);
        }
        void Hit(Rectangle box,Action action)
        {
            hits.Add(new KeyValuePair<Rectangle,Action>(Physical(box,ClientSize,turn),action));
        }
        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if(e.Button==MouseButtons.Left)
                foreach(var item in hits) if(item.Key.Contains(e.Location)){item.Value();break;}
        }
        float scale;
        int U(int x){return (int)Math.Round(x*scale);}
        string spoken;
        static GraphicsPath Shape(Rectangle r,int radius)
        {
            var path=new GraphicsPath();
            int d=Math.Min(radius*2,Math.Min(r.Width,r.Height));
            if(d<2){path.AddRectangle(r);return path;}
            path.AddArc(r.X,r.Y,d,d,180,90);path.AddArc(r.Right-d,r.Y,d,d,270,90);
            path.AddArc(r.Right-d,r.Bottom-d,d,d,0,90);path.AddArc(r.X,r.Bottom-d,d,d,90,90);
            path.CloseFigure();return path;
        }
        void Box(Graphics g,Rectangle r,Color color,int radius,bool edge=false)
        {
            if(r.Width<=0||r.Height<=0)return;
            using(var path=Shape(r,U(radius)))
            using(var brush=new SolidBrush(color)) {
                g.FillPath(brush,path);
                if(edge)using(var pen=new Pen(rule,Math.Max(1f,scale*.8f)))g.DrawPath(pen,path);
            }
        }
        void Line(Graphics g,string text,Rectangle r,int pixels,Color color,bool bold=false,bool center=false,bool wrap=false)
        {
            if(r.Width<=0 || r.Height<=0)return;
            using(var font=new Font("맑은 고딕",Math.Max(1,U(pixels)),bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel)){
                if(turn==0) {
                    var flags=wrap?TextFormatFlags.WordBreak:TextFormatFlags.EndEllipsis|TextFormatFlags.SingleLine|
                        TextFormatFlags.VerticalCenter|(center?TextFormatFlags.HorizontalCenter:TextFormatFlags.Left);
                    TextRenderer.DrawText(g,text??"",font,r,color,TextFormatFlags.NoPrefix|flags);
                } else {
                    // GDI TextRenderer ignores a rotated Graphics transform.
                    using(var brush=new SolidBrush(color))
                    using(var fmt=new StringFormat()){
                        fmt.Alignment=center?StringAlignment.Center:StringAlignment.Near;
                        fmt.LineAlignment=wrap?StringAlignment.Near:StringAlignment.Center;
                        if(!wrap)fmt.FormatFlags=StringFormatFlags.NoWrap;
                        fmt.Trimming=StringTrimming.EllipsisCharacter;
                        g.DrawString(text??"",font,brush,r,fmt);
                    }
                }
            }
        }
        void Button(Graphics g,Rectangle r,string name,Action action,bool primary=false)
        {
            Box(g,r,primary?blue:card,13,!primary);
            Line(g,name,r,14,primary?onBlue:ink,true,true);
            Hit(r,action);
        }
        void Chevron(Graphics g,Rectangle r,bool next,Action action)
        {
            Box(g,r,control,12);
            int x=r.X+r.Width/2,y=r.Y+r.Height/2,dx=U(3)*(next?1:-1);
            using(var pen=new Pen(ink,Math.Max(1.6f,scale*2))){
                pen.StartCap=pen.EndCap=LineCap.Round;
                g.DrawLines(pen,new[]{new Point(x-dx,y-U(6)),new Point(x+dx,y),new Point(x-dx,y+U(6))});
            }
            Hit(r,action);
        }
        void Mark(Graphics g,int x,int y,int side)
        {
            var save=g.Save();
            g.TranslateTransform(x,y);g.ScaleTransform(side/40f,side/40f);
            if(app=="claude"){
                using(var p=new Pen(Color.FromArgb(217,105,65),3.7f)){
                    p.StartCap=p.EndCap=LineCap.Round;
                    g.TranslateTransform(20,20);
                    for(int i=0;i<14;i++){g.DrawLine(p,0,1,0,i%3==0?18:16);g.RotateTransform(360/14f);}
                }
            }else if(app=="codex"){
                using(var path=Shape(new Rectangle(1,1,38,38),10))
                using(var b=new SolidBrush(brandBlue))g.FillPath(b,path);
                using(var p=new Pen(Color.White,3.1f)){
                    p.StartCap=p.EndCap=LineCap.Round;
                    g.DrawLines(p,new[]{new Point(10,12),new Point(17,20),new Point(10,27)});
                    g.DrawLine(p,20,27,29,27);
                }
            }else{
                using(var brush=new LinearGradientBrush(new Rectangle(0,0,40,40),Color.Blue,Color.Red,0f)){
                    brush.InterpolationColors=new ColorBlend{Colors=new[]{brandBlue,Color.DodgerBlue,Color.FromArgb(6,165,119),Color.Orange,Color.Tomato},Positions=new[]{0f,.30f,.5f,.67f,1f}};
                    using(var p=new Pen(brush,5.4f)){
                        p.StartCap=p.EndCap=LineCap.Round;
                        g.DrawBeziers(p,new[]{new Point(3,31),new Point(12,29),new Point(11,7),new Point(20,7),new Point(29,7),new Point(28,29),new Point(37,31)});
                    }
                }
            }
            g.Restore(save);
        }
        Color Tone(string status)
        {
            if(status.StartsWith("진행 중"))return green;
            if(status.Contains("대기"))return warm;
            if(status.StartsWith("오류"))return error;
            if(status.StartsWith("완료") || status=="응답 종료")return blue;
            return muted;
        }
        void Badge(Graphics g,Rectangle r,string status)
        {
            var color=Tone(status);
            Box(g,r,Color.FromArgb(23,color),12);
            Line(g,status,r,12,color,true,true);
        }
        void DrawPreview(Graphics g,Rectangle r,Item win,TaskSnapshot snap)
        {
            Box(g,r,frameBackground,22);
            int m=U(17), top=r.Y+U(11), btn=U(44);
            string heading=win==null?"작업창":(win.Ide?"Antigravity IDE":"창 "+(windows.IndexOf(win)+1))+"   ·   "+win.Title;
            int tools=windows.Count>1?U(100):0;
            Line(g,heading,new Rectangle(r.X+m,top,r.Width-2*m-tools,btn),15,frameText,true);
            if(windows.Count>1) {
                Chevron(g,new Rectangle(r.Right-m-2*btn-U(6),top,btn,btn),false,()=>SelectNext(-1));
                Chevron(g,new Rectangle(r.Right-m-btn,top,btn,btn),true,()=>SelectNext(1));
            }
            var image=new Rectangle(r.Left+U(10),r.Top+U(61),r.Width-U(20),r.Height-U(113));
            PreviewActive=turn==0?preview.Show(Handle,win,image):preview.DrawFrame(g,win,image);
            if(PreviewActive) Hit(image,Toggle);
            else {
                int mid=r.Top+r.Height/2;
                Box(g,new Rectangle(r.Left+r.Width/2-U(30),mid-U(55),U(60),U(60)),markTile,18);
                Mark(g,r.Left+r.Width/2-U(19),mid-U(44),U(38));
                string main=win==null?"열린 작업창이 없습니다":win.Minimized?"이 창은 최소화되어 있습니다":
                    preview.Loading?"미리보기를 불러오는 중입니다":"미리보기를 열 수 없습니다";
                Line(g,main,new Rectangle(r.Left,mid+U(10),r.Width,U(36)),17,frameText,true,true);
            }
            int y=r.Bottom-U(48);
            var dot=PreviewActive?Color.FromArgb(95,225,177):Color.FromArgb(151,166,191);
            Box(g,new Rectangle(r.X+m,y+U(19),U(8),U(8)),dot,4);
            string caption=PreviewActive?(turn==0?"실시간 미리보기":"미리보기 · 주기적 갱신"):win==null?"앱 실행 후 자동 연결":
                preview.Loading?"확인 중":turn!=0&&!win.Minimized?"기본 방향에서 다시 확인하세요":"PC에서 창을 열어 주세요";
            if(PreviewActive && snap!=null && snap.Status=="진행 중" && snap.Since!=default(DateTime)) {
                var span=DateTime.UtcNow-snap.Since;
                caption+="    ·    진행 중  "+((int)Math.Max(0,span.TotalMinutes)).ToString("00")+":"+Math.Max(0,span.Seconds).ToString("00");
            }
            Box(g,new Rectangle(r.X+m-U(4),y+U(15),U(16),U(16)),Color.FromArgb(35,dot),8);
            Line(g,caption,new Rectangle(r.Left+m+U(15),y,r.Width-U(145),U(44)),12,frameCaption);
            if(PreviewActive){
                var area=new Rectangle(r.Right-U(115),y,U(102),U(44));
                Line(g,zoom?"목록 보기":"확대 보기",area,13,frameText,true,true);
                Hit(area,Toggle);
            }
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            hits.Clear();
            if(closed)return;
            var g=e.Graphics;
            g.SmoothingMode=SmoothingMode.AntiAlias;
            var areaSize=Canvas(g,ClientSize);
            int w=areaSize.Width,h=areaSize.Height;
            if(w<240 || h<240)return;
            bool landscape=turn!=0?w>h:w>=736 && (h<=490 || (w>=h*1.9 && w<=h*2.32));
            bool narrow=!landscape && (w<.96*h || w<680);
            bool portrait=narrow && h>=w*1.85;
            scale=landscape?Math.Min(w/926f,h/428f):
                Math.Max(turn!=0?0f:.77f,Math.Min(w/(narrow?428f:1194f),h/(narrow?926f:834f)));
            int m=U(landscape?50:narrow?13:24),gap=U(landscape?12:16),btn=U(48);
            int b=U(narrow?86:128),y=U(landscape?6:portrait?47:narrow?16:24);
            var homeBounds=Physical(new Rectangle(m,y,b,btn),ClientSize,turn);
            if(home.Bounds!=homeBounds)home.Bounds=homeBounds;
            string back=narrow?"‹  홈":"‹  MyDesk";
            if(home.Text!=back) home.Text=back;
            int side=U(narrow?28:38);
            int logo=narrow?m+b+U(10):m+b+U(26);
            Mark(g,logo,y+(btn-side)/2,side);
            int x=logo+side+U(9);
            Line(g,label,new Rectangle(x,y,w-m-b-x-U(6),btn),narrow?15:24,ink,true);
            var win=selected;
            TaskSnapshot snap=null;
            if(win!=null && !win.Minimized) snapshots.TryGetValue(win.Handle,out snap);
            string state=win==null?"창 없음":win.Minimized?"최소화":snap==null?"확인 중":snap.Status;
            if(!narrow) Badge(g,new Rectangle(w-m-b-U(118),y+U(7),U(102),U(34)),state);
            Button(g,new Rectangle(w-m-b,y,b,btn),win==null?"앱 실행":"PC에서 열기",OpenOnPc,true);
            y+=btn+U(landscape?8:narrow?16:24);
            int bottom=h-(portrait?U(34):landscape?U(24):m)-(message.Length>0?U(36):0);
            int split=narrow?y+(int)((bottom-y)*.436):w-m-Math.Min(U(386),(int)(w*.364));
            var frame=new Rectangle(m,y,(zoom||narrow?w-m:split-gap)-m,(zoom||!narrow?bottom:split)-y);
            DrawPreview(g,frame,win,snap);
            if(!zoom) {
                var area=narrow?new Rectangle(m,split+gap,w-m*2,bottom-split-gap):new Rectangle(split,y,w-m-split,bottom-y);
                DrawTasks(g,area,snap,state);
            }
            if(message.Length>0)Line(g,message,new Rectangle(m,bottom,w-m*2,h-bottom),14,warm,true,true);
            var summary=label+" · "+(PreviewActive?"미리보기 연결":"미리보기 대기")+" · 창 "+windows.Count+"개 · "+
                state+" · 목록 "+(snap==null?0:snap.Rows.Count)+"개 · 상태 확인 "+
                (snap==null?0:snap.Rows.Count(t=>t.Status!="상태 미확인"))+"개 · "+
                (app=="antigravity" && snap!=null ? (snap.Rows.Count(t=>t.Current)==1?"선택 대화 "+snap.Rows.First(t=>t.Current).Status+" · ":"현재 창 · "):"")+
                (zoom?"확대":recent!=null?"추가 정보":"창별 작업")+" · "+w+"×"+h+" · "+Screen.FromControl(this).DeviceName;
            if(spoken!=summary){spoken=summary;AccessibleName=summary;Text="MyDesk · "+summary;}
        }
        internal static List<TaskRow> WithLiveStatus(List<TaskRow> history,List<TaskRow> live)
        {
            // Only supplement missing metadata. Keep the date, never persist the override.
            var result=new List<TaskRow>();
            foreach(var entry in history) {
                var row=entry;
                if(entry.Status.StartsWith("상태 미확인") && !String.IsNullOrWhiteSpace(entry.Title) &&
                   history.Count(t=>t.Title==entry.Title)==1 && live.Count(t=>t.Title==entry.Title)==1) {
                    var match=live.First(t=>t.Title==entry.Title);
                    if(match.Status!="상태 미확인")row=new TaskRow{Title=entry.Title,
                        Status=match.Status+entry.Status.Substring("상태 미확인".Length),Current=match.Current};
                }
                result.Add(row);
            }
            return result;
        }
        void DrawTasks(Graphics g,Rectangle r,TaskSnapshot snap,string status)
        {
            Box(g,r,card,22,true);
            int m=U(18),x=r.Left+m,y=r.Top+m,width=r.Width-m*2,bh=U(44);
            bool models=recent!=null && app=="antigravity";
            string heading=recent==null?"창별 작업":models?"모델별 잔여량":"최근 대화";
            Line(g,heading,new Rectangle(x,y,width-U(112),bh),18,ink,true);
            if(app!="claude")Button(g,new Rectangle(r.Right-m-U(107),y,U(107),bh),recent==null?(app=="codex"?"최근 대화":"모델 잔여량"):"창별 목록",History);
            else Badge(g,new Rectangle(r.Right-m-U(93),y+U(8),U(93),U(28)),status);
            y+=bh+U(9);
            var rows=recent??(snap==null?new List<TaskRow>():snap.Rows);
            if(recent!=null && !models && snap!=null)rows=WithLiveStatus(recent,snap.Rows);
            int active=rows.Count(t=>t.Status.StartsWith("진행 중")),waiting=rows.Count(t=>t.Status.Contains("대기"));
            int unknown=rows.Count(t=>t.Status=="상태 미확인");
            string sub=models?quotaStamp:recent!=null?"최근 갱신순   ·   최대 20개":rows.Count>0?
                (unknown==rows.Count?"대화 "+rows.Count+"개   ·   앱에 진행 표시 없음":
                 "총 "+rows.Count+"개   ·   진행 중 "+active+"   ·   대기 "+waiting+(unknown==0?"":"   ·   미확인 "+unknown)):"현재 창   ·   "+status;
            if(!models && recent==null && snap!=null && app=="antigravity" && status!="상태 미확인")
                sub="현재 창  ·  "+status+"     /     대화 "+rows.Count+"개";
            Line(g,sub,new Rectangle(x,y,width,U(28)),13,muted);
            y+=U(40);
            Box(g,new Rectangle(x,y,width,Math.Max(1,U(1))),rule,0);
            y+=U(6);
            if(rows.Count==0) {
                var info=recent!=null?historyNote:selected==null?"앱을 열면 이곳에 작업이 표시됩니다.":selected.Minimized?
                    "PC에서 창을 복원하면 목록을 다시 읽습니다.":snap==null?"작업 목록을 확인하고 있습니다.":
                    "앱에 표시된 대화 목록을 찾지 못했습니다. PC에서 사이드바를 열어 주세요.";
                Line(g,info,new Rectangle(x+U(4),y+U(16),width-U(8),Math.Max(1,r.Bottom-y-m-U(16))),14,muted,false,false,true);
                return;
            }
            int room=r.Bottom-y-m;
            int step=U(models?81:71);
            if(room<U(135))step=U(53);
            int page=Math.Max(1,room/step);
            bool pages=rows.Count>page;
            if(pages)page=Math.Max(1,(room-bh-U(8))/step);
            if(offset>=rows.Count)offset=0;
            if(!pages)offset=0;
            for(int i=offset;i<Math.Min(rows.Count,offset+page);i++) {
                var row=rows[i];
                string state=row.Status??"상태 미확인";
                int indent=U(4);
                if(models) {
                    Line(g,row.Title,new Rectangle(x+indent,y+U(5),width-indent,U(25)),14,ink,true);
                    Line(g,state,new Rectangle(x+indent,y+U(30),width-indent,U(22)),13,muted);
                    double left;
                    if(Double.TryParse(state.Split('%')[0],out left)) {
                        var bar=new Rectangle(x+indent,y+step-U(16),width-2*indent,U(5));
                        Box(g,bar,track,3);
                        bar.Width=(int)Math.Round(bar.Width*Math.Min(100,Math.Max(0,left))/100);
                        Box(g,bar,row.Title.StartsWith("Gemini")?blue:model,3);
                    }
                } else {
                    var bits=state.Split(new[]{"   ·   "},StringSplitOptions.None);
                    var tone=Tone(bits[0]);
                    if(row.Current || tone!=muted) {
                        var tint=tone==muted?blue:tone;
                        Box(g,new Rectangle(x,y+U(5),width,step-U(10)),Color.FromArgb(19,tint),13);
                        if(tone!=muted)Box(g,new Rectangle(x+U(6),y+step/2-U(9),U(18),U(18)),Color.FromArgb(23,tint),9);
                    }
                    Box(g,new Rectangle(x+U(11),y+step/2-U(4),U(8),U(8)),tone==muted?quietDot:tone,5);
                    int tx=x+U(29);
                    bool compact=bits[0]=="상태 미확인" && !row.Current && bits.Length==1;
                    Line(g,row.Title,new Rectangle(tx,y+step/2-U(compact?13:23),width-U(36),U(25)),14,ink,!compact);
                    if(!compact)Line(g,bits[0],new Rectangle(tx,y+step/2+U(1),U(110),U(22)),12,tone,true);
                    if(bits.Length>1)Line(g,bits[1],new Rectangle(tx+U(110),y+step/2+U(1),width-U(142),U(22)),12,muted);
                    else if(row.Current)Line(g,"현재 대화",new Rectangle(tx+U(90),y+step/2+U(1),width-U(122),U(22)),12,muted);
                }
                y+=step;
                if(i+1<rows.Count)Box(g,new Rectangle(x,y,width,Math.Max(1,U(1))),rule,0);
            }
            if(pages) {
                int py=r.Bottom-m-bh;
                Chevron(g,new Rectangle(x,py,bh,bh),false,()=>{offset=Math.Max(0,offset-page);Invalidate();});
                Line(g,(offset+1)+" – "+Math.Min(rows.Count,offset+page)+"  /  "+rows.Count,new Rectangle(x+bh,py,width-2*bh,bh),13,muted,true,true);
                Chevron(g,new Rectangle(x+width-bh,py,bh,bh),true,()=>{if(offset+page<rows.Count)offset+=page;Invalidate();});
            }
        }
        protected override void Dispose(bool disposing)
        {
            if(disposing && !closed) {
                closed=true; refresh.Dispose();preview.Dispose();snapshots.Clear();windows.Clear();recent=null;
            }
            base.Dispose(disposing);
        }
    }
}
