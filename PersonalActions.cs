using System;
using System.IO;
using System.Text.RegularExpressions;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace MyDesk
{
    // Only this native PC dialog can register a target. A paired device gets a label and an opaque ID.
    internal static class PersonalActions
    {
        internal sealed class Entry
        {
            public string Id,Label,Kind,Target,Profile;
            public bool Shared;
        }
        const string FileName="buttons.json";
        static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
        static List<Entry> Load(string home)
        {
            string path=Path.Combine(home,FileName);
            if(!File.Exists(path))return new List<Entry>();
            if(new FileInfo(path).Length>262144)throw new InvalidDataException();
            var list=Json.Deserialize<List<Entry>>(File.ReadAllText(path));
            if(list==null||list.Count>64||list.Any(e=>e==null||!Regex.IsMatch(e.Id??"",@"\Alocal:[a-f0-9]{32}\z")||
                String.IsNullOrWhiteSpace(e.Label)||e.Label.Length>24||!new[]{"exe","site","folder","key"}.Contains(e.Kind))
                ||list.Select(e=>e.Id).Distinct().Count()!=list.Count)throw new InvalidDataException();
            return list;
        }
        internal static object[] Catalog(string home,bool wireless)
        {
            try{return Load(home).Where(e=>!wireless||e.Shared).Select(e=>(object)new {id=e.Id,label=e.Label,kind=e.Kind}).ToArray();}
            catch{return new object[0];}
        }
        internal static Entry[] SetEntries(string home,bool wireless)
        {
            return Load(home).Where(e=>e.Kind!="key"&&(!wireless||e.Shared)).ToArray();
        }
        internal static bool Valid(Entry e)
        {
            string s=e.Target;
            if(String.IsNullOrWhiteSpace(s)||s.Length>1024||s.Any(Char.IsControl))return false;
            if(e.Kind=="exe")return Controls.LocalExe(s);
            if(e.Kind=="folder"){
                return Regex.IsMatch(s,@"\A[A-Za-z]:\\")&&s.IndexOf(':',2)<0&&s.IndexOf('"')<0&&
                    Path.GetFullPath(s)==s&&new DriveInfo(s.Substring(0,3)).DriveType==DriveType.Fixed&&Directory.Exists(s);
            }
            if(e.Kind=="site"){
                Uri uri;
                return Uri.TryCreate(s,UriKind.Absolute,out uri)&&uri.IsWellFormedOriginalString()&&
                    uri.Scheme==Uri.UriSchemeHttps&&uri.UserInfo==""&&uri.Host.Length>0;
            }
            return e.Kind=="key"&&new[]{"hwp","excel","ppt"}.Contains(e.Profile)&&Regex.IsMatch(s,@"\ACtrl\+(Shift\+)?[A-Z0-9]\z");
        }
        internal static void Run(string home,string id,bool wireless,Controls controller)
        {
            var e=Load(home).SingleOrDefault(item=>item.Id==id&&(!wireless||item.Shared));
            if(e==null||!Valid(e))throw new InvalidOperationException("PC에서 내 버튼 등록과 공유 설정을 확인하세요.");
            if(e.Kind=="key"){controller.PersonalKey(e.Profile,e.Target);return;}
            string target=e.Kind=="site"?new Uri(e.Target).AbsoluteUri:e.Target;
            var info=new ProcessStartInfo(target){UseShellExecute=e.Kind!="exe"};
            if(e.Kind=="exe")info.WorkingDirectory=Path.GetDirectoryName(target);
            using(Process.Start(info)){}
        }
        static bool Save(string home,List<Entry> list)
        {
            try{DeviceLayouts.WriteSmall(home,FileName,Json.Serialize(list));return true;}
            catch{MessageBox.Show("등록 내용을 저장할 수 없습니다.","MyDesk");return false;}
        }
        internal static void Manage(string home)
        {
            List<Entry> entries;
            try{entries=Load(home);}
            catch{MessageBox.Show("buttons.json을 읽을 수 없어 기존 파일을 보존했습니다.","MyDesk");return;}
            using(var f=new Form {Text="MyDesk · 내 버튼 관리",ClientSize=new Size(510,498),
                FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,StartPosition=FormStartPosition.CenterScreen,
                Font=new Font("맑은 고딕",10),AutoScaleMode=AutoScaleMode.Dpi}){
                var list=new ListBox {HorizontalScrollbar=true};
                var label=new TextBox {MaxLength=24};
                var type=new ComboBox {DropDownStyle=ComboBoxStyle.DropDownList};
                type.Items.AddRange(new object[]{"프로그램","폴더","웹사이트","한글 단축키","Excel 단축키","PowerPoint 단축키"});
                var target=new TextBox {MaxLength=1024};
                var pick=new Button {Text="찾아보기"};
                var hint=new Label();
                var share=new CheckBox {Text="등록한 모든 무선 기기에서 이 버튼 실행 허용"};
                var add=new Button {Text="등록"};
                var remove=new Button {Text="등록 해제"};
                var done=new Button {Text="닫기",DialogResult=DialogResult.OK};
                Action<Control,int,int,int,int> place=(control,x,y,w,h)=>{control.SetBounds(x,y,w,h);f.Controls.Add(control);};
                place(new Label {Text="등록한 버튼"},18,14,300,26);
                place(list,18,41,474,130);place(remove,377,175,115,34);
                place(new Label {Text="종류"},18,215,165,22);place(new Label {Text="버튼 이름"},202,215,260,22);
                place(type,18,240,173,32);place(label,202,240,290,32);
                place(target,18,284,360,31);place(pick,386,280,106,35);
                place(hint,18,323,476,50);place(share,18,376,480,30);
                place(add,274,439,105,39);place(done,387,439,105,39);
                Action refresh=()=>{
                    list.Items.Clear();
                    foreach(var item in entries)list.Items.Add((item.Shared?"[무선 + PC] ":"[PC] ")+item.Label+"   ·   "+item.Target);
                    remove.Enabled=false;add.Enabled=entries.Count<64;
                };
                list.SelectedIndexChanged+=delegate{remove.Enabled=list.SelectedIndex>=0;};
                remove.Click+=delegate{
                    int n=list.SelectedIndex;
                    if(n<0||MessageBox.Show(f,entries[n].Label+" 버튼의 등록을 해제할까요? 원본은 유지됩니다.",
                        "MyDesk",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
                    var next=entries.ToList();next.RemoveAt(n);
                    if(Save(home,next)){entries=next;refresh();}
                };
                type.SelectedIndexChanged+=delegate{
                    int n=type.SelectedIndex;pick.Enabled=n<2;target.ReadOnly=n<2;target.Text="";
                    hint.Text=n<2?"고정 드라이브의 신뢰하는 프로그램이나 폴더만 선택하세요.":n==2?
                        "https://로 시작하는 주소를 입력하세요. 로그인 키가 들어간 주소는 피하세요.":
                        "Ctrl+S 또는 Ctrl+Shift+L처럼 입력하세요. 선택된 대상 앱의 편집 창에만 전달되며 문서가 변경될 수 있습니다.";
                };
                pick.Click+=delegate{
                    if(type.SelectedIndex==0){
                        using(var d=new OpenFileDialog {Filter="프로그램 (*.exe)|*.exe",CheckFileExists=true,RestoreDirectory=true}){
                            if(d.ShowDialog(f)==DialogResult.OK)target.Text=d.FileName;
                        }
                    }else using(var d=new FolderBrowserDialog {ShowNewFolderButton=false}){
                        if(d.ShowDialog(f)==DialogResult.OK)target.Text=d.SelectedPath;
                    }
                    if(label.Text==""&&target.Text!=""){
                        string basename=type.SelectedIndex==0?Path.GetFileNameWithoutExtension(target.Text):Path.GetFileName(target.Text);
                        label.Text=basename.Substring(0,Math.Min(24,basename.Length));
                    }
                };
                add.Click+=delegate{
                    int n=type.SelectedIndex;
                    var e=new Entry {Id="local:"+Guid.NewGuid().ToString("N"),Label=label.Text.Trim(),
                        Kind=new[]{"exe","folder","site","key","key","key"}[n],Shared=share.Checked,
                        Target=target.Text.Trim(),Profile=n<3?null:new[]{"hwp","excel","ppt"}[n-3]};
                    if(n>=3)e.Target=Regex.Replace(e.Target.ToUpperInvariant().Replace(" ",""),"^CTRL\\+","Ctrl+").Replace("SHIFT+","Shift+");
                    bool valid=false;
                    try{valid=Valid(e);}catch{}
                    if(!valid||e.Label.Length==0||e.Label.Length>24){
                        MessageBox.Show(f,"버튼 이름과 대상 형식을 확인하세요.","MyDesk");return;
                    }
                    var next=entries.Concat(new[]{e}).ToList();
                    if(Save(home,next)){entries=next;refresh();target.Clear();label.Clear();share.Checked=false;}
                };
                type.SelectedIndex=0;refresh();f.CancelButton=done;f.ShowDialog();
            }
        }
    }
}
