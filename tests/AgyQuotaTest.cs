using System;
using System.Linq;
using System.Web.Script.Serialization;
using Map = System.Collections.Generic.Dictionary<string,object>;
using MyDesk;

internal static class AgyQuotaTest
{
    const long Now = 1704067200; // 2024-01-01 00:00:00 UTC
    static int count;
    static void Check(bool ok, string name)
    {
        if (!ok) throw new Exception(name);
        count++;
    }

    static Map Parse(params object[] buckets)
    {
        var groups = new object[] { null, new Map(), new Map {{"buckets",buckets}} };
        var data = new Map {{"groups",groups}};
        var command = new Map {{"data",data}};
        return AgyQuota.Parse(new Map {{"command",command}}, Now);
    }

    static Map Item(object ratio, string key = "gemini-5h")
    {
        return new Map {{"id",key},{"remaining_fraction",ratio}};
    }

    static Map Field(string key, object value)
    {
        Map item = Item(0.5);
        item[key] = value;
        return item;
    }

    static void Main()
    {
        string raw = @"{""command"":{""data"":{""groups"":[
            {""buckets"":[
                {""id"":""gemini-weekly"",""window"":""weekly"",""remaining_fraction"":0.9595,""reset_time"":""2024-01-02T00:00:00Z""},
                {""id"":""gemini-5h"",""window"":""5h"",""remaining_fraction"":0,""reset_in_seconds"":180}]},
            {""buckets"":[
                {""id"":""3p-weekly"",""window"":""7d"",""remaining_fraction"":0.25,""reset_time"":""2024-01-01T10:00:00.125+09:00""},
                {""id"":""3p-5h"",""window"":""rolling"",""remaining_fraction"":1,""reset_time"":null}]}]
        }},""response"":""ignored""}";
        var input = new JavaScriptSerializer().DeserializeObject(raw) as Map;
        var value = AgyQuota.Parse(input, Now);
        Check(value != null && (long)value["updated"] == Now && (string)value["reason"] == "" &&
              (string)value["source"] == "Antigravity CLI" && value.Count == 4, "measurement");
        var rows = ((Map[])value["quotas"]).ToDictionary(x => x["group"] + "/" + x["period"]);
        Check(rows.Count == 4 && rows.Values.All(r => r.Count == 4), "four independent periods");
        Check((decimal)rows["gemini/weekly"]["remaining"] == 95.95m &&
            (long)rows["gemini/weekly"]["reset"] == Now + 86400, "absolute reset");
        Check((decimal)rows["gemini/rolling"]["remaining"] == 0m &&
            (long)rows["gemini/rolling"]["reset"] == Now + 180, "real zero");
        Check((decimal)rows["claude-gpt/weekly"]["remaining"] == 25m &&
            (long)rows["claude-gpt/weekly"]["reset"] == Now + 3600, "offset");
        Check((decimal)rows["claude-gpt/rolling"]["remaining"] == 100m &&
            rows["claude-gpt/rolling"]["reset"] == null, "missing reset");
        input["success"] = false;
        Check(AgyQuota.Parse(input, Now) == null, "failed command");
        Check(AgyQuota.Parse(null, Now) == null && Parse() == null && AgyQuota.Parse(new Map(), Now) == null, "no groups");
        foreach (var v in new object[]{null, false, "1", -0.1m, 1.1, double.NaN, double.PositiveInfinity, long.MaxValue})
            Check(Parse(Item(v)) == null, "invalid fraction");
        foreach (var v in new object[]{0, -1, 0.3, 800000, "300", false})
            Check(Parse(Field("reset_in_seconds", v)) == null, "invalid delay");
        foreach (var v in new object[]{"invalid", "2024-01-01T00:00:00Z", "2024-01-01T01:00:00", 500})
            Check(Parse(Field("reset_time", v)) == null, "invalid timestamp");
        Check(Parse(Field("disabled",true),Field("enabled",false),Field("disabled","false")) == null, "disabled");
        Check(Parse(Field("disabled",false), Field("enabled",true)) != null, "enabled");
        Check(Parse(Field("window","weekly"),Field("window",false),Item(1,"unknown-weekly")) == null, "window and group");
        var low = Item(0.2m,"3p-5h");
        low["reset_in_seconds"] = 60;
        var partial = Parse(null, 12, Item(1,"3p-5h"), low, Item(0.3m,"claude-gpt-5h"), Item(0.4m,"gemini-new-5h"));
        var row = ((Map[])partial["quotas"]).Single();
        Check((decimal)row["remaining"] == 20m && (long)row["reset"] == Now + 60, "min valid duplicate and matching reset");
        Console.WriteLine("PASS {0} synthetic Antigravity CLI parse checks", count);
    }
}
