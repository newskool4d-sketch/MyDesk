using System;
using System.Collections.Generic;
using System.IO;
using System.Web.Script.Serialization;
using MyDesk;

// Exercise the same serializer and the isolated on-disk profile. No OS input.
class DeskToolsTest
{
    static int n;
    static readonly JavaScriptSerializer json=new JavaScriptSerializer();
    static void Check(bool ok,string what){if(!ok)throw new Exception(what);n++;}
    static DeskTools.Result Call(DeskTools d,string op,object args)
    {
        return d.Call(op,json.DeserializeObject(json.Serialize(args)));
    }
    static DeskTools.Profile Catalog(DeskTools d)
    {
        var r=Call(d,"catalog",new {});
        Check(r.ok,"catalog "+r.error);
        return json.Deserialize<DeskTools.Profile>(json.Serialize(r.data));
    }
    public static void Main()
    {
        string home=Path.Combine(Path.GetTempPath(),"MyDesk-tools-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(home);
        try{
            var local=new DeskTools(home,false);
            var qr=new DeskTools(home,true);
            var profile=Catalog(local);
            int previous=local.Generation;
            local.Cancel();
            Check(!local.Call("enable",new Dictionary<string,object>{{"enabled",true}},previous,null).ok,"reject after disconnect");
            Check(!profile.enabled&&profile.phrases.Count>=2&&profile.sets.Count>=1,"local defaults");
            Check(!File.Exists(Path.Combine(home,"desk-tools.json")),"no passive writes");
            Check(!Catalog(qr).enabled,"off by default");
            Check(!Call(qr,"enable",new {enabled=true}).ok,"no remote setting");
            Check(!Call(qr,"windows",new {}).ok,"off");
            var id=profile.phrases[0].id;
            Check(Call(local,"savePhrase",new {id,name="날짜",text="{날짜} {요일}",share=true}).ok,"save phrase");
            Check(DeskTools.Expand("{날짜} {요일}",new DateTime(2026,12,31))=="2026. 12. 31. 목요일","Korean dates");
            Check(!Call(local,"savePhrase",new {id="",name="bad",text="a\nb"}).ok,"one line");
            var valid=new[]{new {app="excel",position="left"},new {app="note",position="right"}};
            Check(Call(local,"saveSet",new {id="",name="작업",steps=valid,share=true}).ok,"save set");
            Check(!Call(local,"saveSet",new {id="",name="오류",steps=new[]{new {app="note",position=""}}}).ok,"one step");
            Check(!Call(local,"saveSet",new {id="",name="오류",steps=new[]{new {app="note",position=""},new {app="invalid",position=""}}}).ok,"unknown action");
            Check(Call(local,"enable",new {enabled=true}).ok,"enable");
            var shared=Catalog(qr);
            Check(shared.phrases.Count==1&&shared.phrases[0].id==id&&shared.sets.Count==1,"only shared");
            Check(!Call(qr,"savePhrase",new {id,name="a",text="b"}).ok,"no remote edits");
            Check(!Call(qr,"deleteSet",new {id=shared.sets[0].id}).ok,"no remote delete");
            Check(!Call(qr,"insert",new {id="",phrase=profile.phrases[1].id}).ok,"no private phrase");
            Check(!Call(qr,"run",new {id=profile.sets[0].id}).ok,"no private set");
            Check(Catalog(new DeskTools(home,false)).phrases[0].id==id,"restart");
            Check(Call(local,"deleteSet",new {id=shared.sets[0].id}).ok,"delete set");
            Check(Call(local,"deletePhrase",new {id}).ok,"delete phrase");
            Check(Catalog(qr).phrases.Count==0&&Catalog(qr).sets.Count==0,"unshare");
            Check(Call(local,"enable",new {enabled=false}).ok&&!Catalog(qr).enabled,"turn off");
            Console.WriteLine("PASS {0} tool profile checks",n);
        }finally{
            var file=Path.Combine(home,"desk-tools.json");
            if(File.Exists(file))File.Delete(file);
            Directory.Delete(home);
        }
    }
}
