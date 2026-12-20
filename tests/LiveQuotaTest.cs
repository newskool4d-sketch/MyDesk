using System;
using MyDesk;
using Map = System.Collections.Generic.Dictionary<string,object>;

class LiveQuotaTest
{
    static int count;
    static void Check(bool ok,string test) {
        if(!ok)throw new Exception(test);
        count++;
    }
    static Map Window(string id,int left,string scope) {
        return new Map {{"id",id},{"remainingPercent",left},{"modelGroupId",scope},{"resetsAt",150000}};
    }
    static void Main()
    {
        const long t=100000;
        var c=new Map {{"providerId","claude"},{"connectionState","connected"},{"lastSyncedAt",t},
            {"windows",new[]{Window("rolling",0,null),Window("weekly",61,null),Window("weekly",11,"other")}}};
        var response=LiveQuota.ParseClaude(c,t,t);
        Check((decimal)response["shortLeft"]==0m && (decimal)response["weekLeft"]==61m,"real zero and scoped quota");
        Check(LiveQuota.ParseClaude(c,t+120,t+120)==null,"not a fresh snapshot");
        c["liveFailure"]="failure";
        Check(LiveQuota.ParseClaude(c,t,t)==null,"failure");
        c["liveFailure"]=null;
        c["connectionState"]="stale";
        Check(LiveQuota.ParseClaude(c,t,t)==null,"stale");
        c["connectionState"]="connected";
        c["windows"]=new[]{Window("weekly",110,null),Window("weekly",18,"other")};
        Check(LiveQuota.ParseClaude(c,t,t)==null,"out of range");
        c["windows"]=new[]{Window("weekly",45,null)};
        Check(LiveQuota.ParseClaude(c,t,t)["shortLeft"]==null,"weekly only");
        var fresh=Window("rolling",100,null);
        fresh["resetsAt"]=null;
        c["windows"]=new[]{fresh,Window("weekly",45,null)};
        var noReset=LiveQuota.ParseClaude(c,t,t);
        Check((decimal)noReset["shortLeft"]==100m && noReset["shortReset"]==null && (decimal)noReset["weekLeft"]==45m,"5h with no reset timestamp");
        fresh["resetsAt"]=t-1;
        Check(LiveQuota.ParseClaude(c,t,t)["shortLeft"]==null,"expired 5h is not an empty window");
        Check(!LiveQuota.SupportsUsage("1.5.21") && LiveQuota.SupportsUsage("1.5.22") &&
            LiveQuota.SupportsUsage("v1.6.1\n") && !LiveQuota.SupportsUsage("unknown"),"CLI guard");
        foreach(string name in new[]{"antigravity","claude","codex"}) {
            var feed=new QuotaFeed(name);
            int seconds=name=="claude"?120:60;
            Check(feed.WaitSeconds(t,false)==0,name+" cold start");
            feed.Begin(t);
            var value=new Map {{"updated",t+1},{"shortLeft",0},{"quotas",new[]{Window("weekly",43,null)}}};
            Check(feed.Accept(value,t+1,false),name+" valid");
            Check(!feed.Accept(value,t+15,true),name+" duplicate");
            Check(feed.WaitSeconds(t+2,false)==seconds-1,name+" period");
            Check(feed.WaitSeconds(t+2,true)==seconds/2-1,name+" manual");
            Check(feed.WaitSeconds(t+1+seconds,false)==0,name+" automatic repeat");
            feed.Begin(t+seconds+1);
            feed.Fail(t+seconds+2);
            Check(feed.WaitSeconds(t+seconds+3,true)==seconds-1,name+" throttle on failure");
            feed.Fail(t+seconds+3);
            Check(feed.WaitSeconds(t+seconds+4,false)==seconds*2-1,name+" exponential wait");
            for(int i=0;i<12;i++)feed.Fail(t+seconds+4);
            Check(feed.WaitSeconds(t+seconds+4,false)==1800,name+" cap");
            value["updated"]=t+seconds+5;
            Check(feed.Accept(value,t+seconds+5,true)&&feed.WaitSeconds(t+seconds+5,false)==seconds,name+" recovered");
            value["updated"]=t;
            Check(!feed.Accept(value,t+seconds+5,true),name+" no rewind");
        }
        Console.WriteLine("PASS "+count+" live quota parsing, deadlines and retry checks");
    }
}
