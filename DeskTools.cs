using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using System.Web.Script.Serialization;

namespace MyDesk
{
    // Only the local dashboard can register text, create sets or change sharing.
    // The paired client sends opaque references to items already shared on this PC.
    internal sealed class DeskTools
    {
        internal sealed class Step { public string app {get;set;} public string position {get;set;} }
        internal class Item
        {
            public string id {get;set;}
            public string name {get;set;}
            public bool share {get;set;}
            public string text {get;set;}
            public List<Step> steps {get;set;}
        }
        internal sealed class Args : Item
        {
            public string phrase {get;set;}
            public string key {get;set;}
            public string action {get;set;}
            public bool enabled {get;set;}
        }
        internal sealed class Profile
        {
            public bool enabled {get;set;}
            public List<Item> phrases=new List<Item>();
            public List<Item> sets=new List<Item>();
        }
        internal sealed class Result
        {
            public bool ok;
            public string error;
            public object data;
        }

        static readonly Dictionary<string,string> Builtins=new Dictionary<string,string> {
            {"hwp","한글"},{"excel","Excel"},{"ppt","PowerPoint"},{"note","메모장"},
            {"explorer","탐색기"},{"calc","계산기"},{"browser","브라우저"},{"obsidian","Obsidian"},
            {"codex","Codex"},{"claude","Claude"},{"antigravity","Antigravity"},{"chatgpt","ChatGPT"}
        };
        const string FileName="desk-tools.json";
        readonly string home;
        readonly bool wireless;
        readonly AiOverview overview=new AiOverview();
        readonly object sync=new object();
        int epoch;
        internal DeskTools(string folder,bool remote){home=folder; wireless=remote;}
        internal int Generation {get{return Volatile.Read(ref epoch);}}
        internal void Cancel(){Interlocked.Increment(ref epoch);}
        static string NewId(){return Guid.NewGuid().ToString("N");}
        internal static string Expand(string template,DateTime day)
        {
            return template.Replace("{날짜}",day.ToString("yyyy. M. d.",CultureInfo.InvariantCulture))
                .Replace("{요일}",day.ToString("dddd",CultureInfo.GetCultureInfo("ko-KR")));
        }
        static Profile Default()
        {
            return new Profile {
                phrases=new List<Item>{
                    new Item{id=NewId(),name="오늘 날짜",text="{날짜} ({요일})"},
                    new Item{id=NewId(),name="공문 기호",text="□ ○ ❍ ※ ⇒"},
                    new Item{id=NewId(),name="회신 요청",text="확인 후 회신해 주시기 바랍니다."}
                },
                sets=new List<Item>{
                    new Item{id=NewId(),name="문서와 예산",steps=new List<Step>{
                        new Step{app="hwp",position="left"},new Step{app="excel",position="right"}}},
                    new Item{id=NewId(),name="자료 정리",steps=new List<Step>{
                        new Step{app="explorer",position=""},new Step{app="note",position=""}}}
                }
            };
        }
        Profile initial;
        Profile Load()
        {
            var file=Path.Combine(home,FileName);
            if(!File.Exists(file)){
                if(initial==null)initial=Default();
                // Work on a copy, including on the first edit if writing fails.
                var json=new JavaScriptSerializer();
                return json.Deserialize<Profile>(json.Serialize(initial));
            }
            if(new FileInfo(file).Length>524288)throw new InvalidDataException();
            var p=new JavaScriptSerializer().Deserialize<Profile>(File.ReadAllText(file));
            if(p==null||p.phrases==null||p.sets==null||p.phrases.Count>100||p.sets.Count>50)
                throw new InvalidDataException();
            return p;
        }
        static void Require(bool condition,string error)
        {
            if(!condition)throw new InvalidOperationException(error);
        }
        static bool Valid(string s,int limit)
        {
            return !String.IsNullOrWhiteSpace(s)&&s.Length<=limit&&!s.Any(Char.IsControl);
        }
        PersonalActions.Entry[] Local(bool shared)
        {
            return PersonalActions.SetEntries(home,shared);
        }
        static bool Available(Step step,PersonalActions.Entry[] entries)
        {
            if(step==null||String.IsNullOrEmpty(step.app))return false;
            if(Builtins.ContainsKey(step.app))
                return new[]{"","left","right","maximize"}.Contains(step.position);
            return step.position==""&&entries.Any(e=>e.Id==step.app);
        }
        object Catalog(Profile p)
        {
            if(wireless&&!p.enabled)return new {enabled=false};
            var local=Local(wireless);
            var apps=Builtins.Select(pair=>new {id=pair.Key,label=pair.Value})
                .Concat(local.Select(e=>new {id=e.Id,label=e.Label})).ToArray();
            return new {p.enabled,apps,phrases=p.phrases.Where(x=>!wireless||x.share).ToArray(),
                sets=p.sets.Where(x=>!wireless||x.share&&x.steps.All(s=>Available(s,local))).ToArray()};
        }
        void Edit(Profile p,string op,Args a)
        {
            Require(!wireless,"PC에서만 설정할 수 있습니다.");
            if(op=="enable")p.enabled=a.enabled;
            else {
                bool phrase=op=="savePhrase"||op=="deletePhrase";
                bool delete=op=="deletePhrase"||op=="deleteSet";
                Require(phrase||op=="saveSet"||op=="deleteSet","지원하지 않는 동작입니다.");
                var list=phrase?p.phrases:p.sets;
                var i=list.FindIndex(v=>v.id==a.id);
                if(delete||!String.IsNullOrEmpty(a.id))Require(i>=0,"목록이 바뀌었습니다. 새로고침하세요.");
                if(delete)list.RemoveAt(i);
                else {
                    Require(Valid(a.name,24),"이름은 1~24자로 입력하세요.");
                    var item=new Item{id=i<0?NewId():a.id,name=a.name.Trim(),share=a.share};
                    if(phrase){
                        Require(Valid(a.text,500),"문구는 한 줄에 1~500자로 입력하세요.");
                        item.text=a.text;
                    }else{
                        var entries=Local(a.share);
                        Require(a.steps!=null&&a.steps.Count>=2&&a.steps.Count<=5&&
                            a.steps.All(s=>Available(s,entries)),"동작 2~5개와 내 버튼의 QR 공유 여부를 확인하세요.");
                        item.steps=a.steps;
                    }
                    Require(i>=0||list.Count<(phrase?100:50),"저장 가능한 항목 수를 초과했습니다.");
                    if(i>=0)list[i]=item;else list.Add(item);
                }
            }
            DeviceLayouts.WriteSmall(home,FileName,new JavaScriptSerializer().Serialize(p));
        }
        object RunSet(Profile p,string id,int generation,Dictionary<string,string> paths)
        {
            var set=p.sets.SingleOrDefault(x=>x.id==id&&(!wireless||x.share));
            var entries=Local(wireless);
            Require(set!=null&&set.steps.Count>=2&&set.steps.Count<=5&&set.steps.All(s=>Available(s,entries)),
                "업무 세트의 등록과 공유 상태를 확인하세요.");
            var controls=new Controls();
            var timer=System.Diagnostics.Stopwatch.StartNew();
            int stepNo=0;
            foreach(var s in set.steps){
                stepNo++;
                try{
                    Require(generation==Generation&&timer.ElapsedMilliseconds<6000,"연결이 바뀌었거나 시간이 초과됐습니다.");
                    if(wireless){
                        var latest=Load();
                        Require(latest.enabled&&latest.sets.Any(v=>v.id==id&&v.share&&v.steps!=null&&
                            v.steps.Select(x=>x.app+"|"+x.position).SequenceEqual(set.steps.Select(x=>x.app+"|"+x.position))),
                            "공유 설정이 바뀌었습니다.");
                    }
                    if(Builtins.ContainsKey(s.app)){
                        string path=null;
                        if(!wireless&&paths!=null&&paths.TryGetValue(s.app,out path))
                            Require(Controls.LocalExe(path)&&File.Exists(path),"등록한 실행 경로를 확인하세요.");
                        controls.Launch(s.app,path);
                    }
                    else PersonalActions.Run(home,s.app,wireless,controls);
                    if(s.position!=""){
                        string token=null;
                        for(int attempt=0;attempt<30&&generation==Generation&&timer.ElapsedMilliseconds<6000;attempt++){
                            Thread.Sleep(100);
                            token=DeskWindows.FindUnique(s.app,wireless);
                            if(token!=null)break;
                        }
                        Require(generation==Generation&&token!=null,"창이 하나만 열렸는지 확인하세요.");
                        DeskWindows.Arrange(token,s.position,wireless);
                    }
                }catch(Exception){
                    throw new InvalidOperationException(stepNo+"번째 실행 또는 배치에서 멈췄습니다. PC에서 열린 창과 등록 상태를 확인하세요.");
                }
            }
            return new {message=stepNo+"개 동작을 요청했습니다."};
        }
        internal Result Call(string op,object raw)
        {
            return Call(op,raw,Generation,null);
        }
        internal Result Call(string op,object raw,int generation,Dictionary<string,string> paths)
        {
            try {
                var a=new JavaScriptSerializer().ConvertToType<Args>(raw);
                if(a==null)throw new InvalidDataException();
                Profile p;
                lock(sync){
                    Require(Generation==generation,"연결이 바뀌었습니다.");
                    p=Load();
                    if(op=="catalog")return new Result{ok=true,data=Catalog(p)};
                    Require(!wireless||p.enabled,"PC에서 QR 업무 도구를 허용하세요.");
                    if(op=="enable"||op=="savePhrase"||op=="deletePhrase"||op=="saveSet"||op=="deleteSet"){
                        Edit(p,op,a);
                        return new Result{ok=true,data=Catalog(p)};
                    }
                }
                object data=null;
                switch(op){
                    case "ai": data=overview.Read();break;
                    case "windows": data=DeskWindows.List(wireless);break;
                    case "window": DeskWindows.Arrange(a.id,a.action,wireless);break;
                    case "number": DeskWindows.Number(a.id,a.key,wireless);break;
                    case "insert":
                        var phrase=p.phrases.SingleOrDefault(v=>v.id==a.phrase&&(!wireless||v.share));
                        Require(phrase!=null&&Valid(phrase.text,500),"문구 등록 상태를 확인하세요.");
                        DeskWindows.Insert(a.id,Expand(phrase.text,DateTime.Now),wireless);
                        break;
                    case "run": data=RunSet(p,a.id,generation,paths);break;
                    default: throw new InvalidOperationException("지원하지 않는 동작입니다.");
                }
                return new Result{ok=true,data=data};
            }catch(InvalidOperationException ex){return new Result{error=ex.Message};}
            catch(Exception){return new Result{error="PC의 업무 도구 설정과 대상 앱을 확인하세요."};}
        }
    }
}
