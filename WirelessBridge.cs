using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;

namespace MyDesk
{
    // Local child process only. No listener, paths, window titles or general key injection.
    internal static class WirelessBridge
    {
        static readonly string[] Apps={"codex","claude","antigravity","chatgpt","obsidian","explorer",
            "calc","note","taskmgr","browser","hwp","excel","ppt","calendar","settings","clock"};
        static readonly string[] Media={"volume","mute","prev","play","next"};
        static readonly string[] Names={"codex","claude","antigravity","antigravity ide","chatgpt","obsidian",
            "hwp","excel","powerpnt","notepad","calculatorapp","calculator","taskmgr"};
        static readonly string[] Providers={"codex","claude","antigravity"};
        static readonly string Home=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"MyDesk");

        static object Dispatch(string[] command,Metrics meters,Controls controller)
        {
            string id=command[0];
            if(command.Length==1 && id=="sample"){
                var stats=meters.Read(false);
                stats["running"]=((string[])stats["running"]).Select(n=>n.ToLowerInvariant()).Where(Names.Contains).ToArray();
                object sound=null;
                try{sound=Audio.Read();}catch{}
                return new {stats,sound,buttons=PersonalActions.Catalog(Home,true)};
            }
            if(command.Length==1 && id.StartsWith("local:",StringComparison.Ordinal)){
                PersonalActions.Run(Home,id,true,controller);
                return new {ok=true};
            }
            if(command.Length==1 && Apps.Contains(id)){
                controller.Launch(id,null);
                return new {ok=true};
            }
            if(Media.Contains(id)){
                int value=0;
                if(id=="volume"?(command.Length!=2 || !Int32.TryParse(command[1],out value) || value<0 || value>100):command.Length!=1)
                    return new {ok=false};
                Audio.Apply(id,value);
                return new {ok=true};
            }
            if(command.Length==2 && id=="usage" && Providers.Contains(command[1])){
                string provider=command[1];
                if(provider!="codex"){
                    var local=(Dictionary<string,object>)Limits.Read(provider);
                    var stamp=Limits.Unix(Limits.At(local,"updated"));
                    if(stamp.HasValue && LiveQuota.Now()-stamp.Value<60)return local;
                    try{
                        var fresh=LiveQuota.Query(provider);
                        if(Limits.At(fresh,"updated")!=null)return fresh;
                    }catch{}
                    return local;
                }
                return LiveQuota.Query(provider);
            }
            return new {ok=false};
        }

        internal static int Run()
        {
            var json=new JavaScriptSerializer();
            var controls=new Controls();
            var tools=new DeskTools(Home,true);
            using(var meters=new Metrics())
            using(var input=new StreamReader(Console.OpenStandardInput(),new UTF8Encoding(false)))
            using(var output=new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false)) {AutoFlush=true}){
                string line;
                while((line=input.ReadLine())!=null){
                    string result;
                    try{
                        if(line.StartsWith("tools ",StringComparison.Ordinal)&&line.Length<=256){
                            var req=json.Deserialize<Dictionary<string,object>>(line.Substring(6));
                            result=json.Serialize(tools.Call((string)req["op"],req["args"]));
                        }else result=json.Serialize(line.Length<=64?Dispatch(line.Split(' '),meters,controls):new {ok=false});
                    }catch{result="{\"ok\":false}";}
                    output.WriteLine(result);
                }
            }
            return 0;
        }
    }
}
