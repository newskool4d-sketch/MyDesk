using System;
using System.Diagnostics;
using System.IO;
using System.Web.Script.Serialization;
using Map = System.Collections.Generic.Dictionary<string, object>;

namespace MyDesk
{
    internal static class LimitsTest
    {
        static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
        static int checks;
        static void Check(bool value, string name)
        {
            if (!value) throw new Exception("FAIL " + name);
            checks++;
        }
        static Map Snapshot(long captured, params object[] quotas)
        {
            return Json.DeserializeObject(Json.Serialize(new {captured_at=captured,quotas})) as Map;
        }
        static void Antigravity(long now)
        {
            var zero=new {group="gemini",period="rolling",remaining=0,resets_at=now+30};
            var full=new {group="claude-gpt",period="weekly",remaining=100};
            var desktop=Snapshot(now-2,zero,full);
            var cli=Snapshot(now-1,new {group="gemini",period="weekly",remaining=31.25m,resets_at=(long?)null,other="NOT_FOR_UI"});
            var result=Limits.ParseAntigravity(desktop,cli,now);
            var values=(Map[])result["quotas"];
            Check((long)result["updated"]==now-1 && (string)result["source"]=="SPECTRA CLI" && (string)result["reason"]=="","latest snapshot");
            Check(values.Length==1 && (decimal)values[0]["remaining"]==31.25m && values[0]["reset"]==null,"single capture, explicit null reset");
            Check(result.Count==4 && values[0].Count==4 && !Json.Serialize(result).Contains("NOT_FOR_UI"),"Antigravity field allowlist");
            var invalid=Snapshot(now,
                new {group="gemini",period="rolling",remaining=33,resets_at=now},
                new {group="gemini",period="weekly",remaining=7,resets_at=0},
                new {group="gemini",period="weekly",remaining=7,resets_at="bad"},
                new {group="gemini",period="weekly",remaining="12"},
                new {group="gemini",period="weekly",remaining=-1},
                new {group="claude-gpt",period="weekly",remaining=101},
                new {group="claude-gpt",period="rolling"},
                new {group="other",period="weekly",remaining=9},
                new {group="gemini",period="unknown",remaining=9});
            result=Limits.ParseAntigravity(desktop,invalid,now);
            Check((long)result["updated"]==now-2 && (string)result["source"]=="SPECTRA","new invalid capture cannot mask valid data");
            string stamp;
            var rows=Limits.FormatModelLimits(result,out stamp);
            Check(rows.Count==2 && stamp.StartsWith("SPECTRA  ·") && rows["Gemini · 단기"].StartsWith("0% 남음") &&
                rows["Claude / GPT · 주간"]=="100% 남음","window board zero and missing reset");
            result=Limits.ParseAntigravity(Snapshot(now,full,zero,zero),Snapshot(now,full),now);
            Check(((Map[])result["quotas"]).Length==2 && (string)result["source"]=="SPECTRA","deduplicate bucket and favor desktop on tie");
            result=Limits.ParseAntigravity(Snapshot(now-86401,full),Snapshot(now+1,zero),now);
            Check(((Map[])result["quotas"]).Length==0 && result["updated"]==null && !String.IsNullOrEmpty((string)result["reason"]),"stale or future snapshot");
            Check(Limits.FormatModelLimits(result,out stamp).Count==0 && stamp=="모델별 잔여량","empty board");
            Check(Limits.ParseAntigravity(null,null,now)["updated"]==null,"no snapshots");
            Check(Limits.ParseAntigravity(Snapshot(now-86400,full),null,now)["updated"]!=null,"24 hour boundary");
            result=Limits.ParseAntigravity(desktop,null,now+30);
            Check(((Map[])result["quotas"]).Length==1 && (string)((Map[])result["quotas"])[0]["period"]=="weekly","expire each period independently");
            var badNumber=new Map {{"group","gemini"},{"period","weekly"},{"remaining",double.PositiveInfinity}};
            var damaged=new Map {{"captured_at",now},{"quotas",new Map[]{badNumber}}};
            Check(Limits.ParseAntigravity(damaged,null,now)["updated"]==null,"nonfinite value");
        }
        public static void Main(string[] args)
        {
            long now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            Antigravity(now);
            var primary = new { usedPercent = 22, windowDurationMins = 15, resetsAt = now + 900 };
            var week = new { usedPercent = 100, windowDurationMins = 10080, resetsAt = now + 110000 };
            var data = new {
                rateLimits = new { limitId = "other", primary = week },
                rateLimitsByLimitId = new { codex = new { primary, secondary = week } }
            };
            string init = Json.Serialize(new { id = 1, result = new { userAgent = "test" } });
            string messages = String.Join("\n", init, Json.Serialize(new { method = "test-notify" }),
                Json.Serialize(new { id = 2, result = data }));
            StringWriter requests = new StringWriter();
            Map result = (Map)Limits.Exchange(new StringReader(messages), requests, Stopwatch.StartNew());
            Check((decimal)result["shortLeft"] == 78m && (int)result["shortMinutes"] == 15, "primary");
            Check((decimal)result["weekLeft"] == 0m && (long)result["weekReset"] == week.resetsAt, "zero left");
            string[] sent = requests.ToString().Trim().Split('\n');
            Check(sent.Length == 3, "request count");
            string[] methods = { "initialize", "initialized", "account/rateLimits/read" };
            for (int i = 0; i < sent.Length; i++)
                Check((string)Json.Deserialize<Map>(sent[i])["method"] == methods[i], "method " + i);
            var old = new { rateLimits = new { primary = week } };
            result = (Map)Limits.ParseCodex(Json.Deserialize<Map>(Json.Serialize(old)), now);
            Check(result["shortLeft"] == null && (decimal)result["weekLeft"] == 0, "weekly primary");
            result = (Map)Limits.ParseCodex(Json.Deserialize<Map>(Json.Serialize(data)), now + 900);
            Check(result["shortLeft"] == null && result["weekLeft"] != null, "one expired");
            result = (Map)Limits.ParseCodex(new Map(), now);
            Check(result["shortLeft"] == null && result["weekLeft"] == null, "no data");
            var mixed = new {
                rateLimitsByLimitId = new { codex = new { primary } },
                rateLimits = new { limitId="codex", primary = new { usedPercent=30, windowDurationMins=15, resetsAt=now+900 }, secondary=week }
            };
            result = (Map)Limits.ParseCodex(Json.Deserialize<Map>(Json.Serialize(mixed)), now);
            Check((decimal)result["shortLeft"] == 78m && (decimal)result["weekLeft"] == 0m, "merge same product, prefer named bucket");
            var weekly = new {
                rateLimitsByLimitId = new { codex = new { primary=week } },
                rateLimits = new { limitId="other", primary }
            };
            result = (Map)Limits.ParseCodex(Json.Deserialize<Map>(Json.Serialize(weekly)), now);
            Check(result["shortLeft"] == null && (decimal)result["weekLeft"]==0m && (long)result["updated"]==now, "weekly-only no unrelated bucket");
            result = (Map)Limits.ParseCodex(Json.Deserialize<Map>(Json.Serialize(weekly)), now+110000);
            Check(result["updated"] == null && result["weekLeft"] == null, "expired is not a successful refresh");
            result = (Map)Limits.Exchange(new StringReader(init + "\n" +
                Json.Serialize(new { id = 2, error = new { message = "DO_NOT_FORWARD" } })),
                new StringWriter(), Stopwatch.StartNew());
            Check(!Json.Serialize(result).Contains("DO_NOT_FORWARD") && result["updated"] == null, "sanitized error");
            Map snap = new Map { { "shortUsed", 0 }, { "shortReset", now + 900 },
                { "weekUsed", 27.5m }, { "weekReset", now + 3000 }, { "updated", now } };
            result = (Map)Limits.ParseClaude(snap, now);
            Check((decimal)result["shortLeft"] == 100m && (decimal)result["weekLeft"] == 72.5m, "decimal usage");
            var undated=new Map {{"captured_at",now},{"five_hour",new Map {{"used_percentage",0},{"resets_at",null}}}};
            var measured=Limits.ParseSpectraClaude(undated,now);
            Check((decimal)measured["shortLeft"]==100m && measured["shortReset"]==null && (int)measured["shortMinutes"]==300,"5h with no reset");
            Check(Limits.ParseSpectraClaude(undated,now+300)["shortLeft"]==null,"undated 5h expires");
            ((Map)undated["five_hour"])["resets_at"]="invalid";
            Check(Limits.ParseSpectraClaude(undated,now)["shortLeft"]==null,"reject malformed 5h reset");
            snap["shortUsed"] = -1;
            snap["weekUsed"] = "invalid";
            result = (Map)Limits.ParseClaude(snap, now);
            Check(result["shortLeft"] == null && result["weekLeft"] == null, "reject invalid");
            if (args.Length > 0)
            {
                // Optional fixture is generated ONLY from synthetic test input.
                string sample = File.ReadAllText(args[0]);
                result = (Map)Limits.ParseClaude(Json.Deserialize<Map>(sample), now);
                Check((decimal)result["shortLeft"] == 75m && (decimal)result["weekLeft"] == 0m, "PowerShell snapshot");
                Check(Json.Deserialize<Map>(sample).Count == 5 && !sample.Contains("SECRET_FIXTURE"), "minimize snapshot");
            }
            Console.WriteLine("Limits: {0} synthetic checks passed", checks);
        }
    }
}
