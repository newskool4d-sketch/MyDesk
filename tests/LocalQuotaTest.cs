using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// --local reads only snapshots. --live uses the same quota-only commands as the dashboard.
 // Neither mode sends prompts, launches work windows or saves account responses.
internal static class LocalQuotaTest
{
    [STAThread]
    static int Main(string[] args)
    {
        if(args.Length!=2 || (args[0]!="--local" && args[0]!="--live"))return 2;
        bool live=args[0]=="--live";
        var assembly=Assembly.LoadFrom(Path.GetFullPath(args[1]));
        var limits=assembly.GetType(live?"MyDesk.LiveQuota":"MyDesk.Limits",true);
        var read=limits.GetMethod(live?"Query":"Read",BindingFlags.NonPublic|BindingFlags.Static);
        string[] providers=live?new[]{"claude","codex","antigravity"}:new[]{"antigravity"};
        var messages=new System.Collections.Generic.List<string>();
        var json=new JavaScriptSerializer();
        foreach(var provider in providers) {
            try {
                var snapshot=(System.Collections.Generic.Dictionary<string,object>)read.Invoke(null,new object[]{provider});
                object stamp;
                if(!snapshot.TryGetValue("updated",out stamp)||stamp==null) {
                    Console.WriteLine(provider+" did not return a measurement: "+snapshot["reason"]);
                    return 1;
                }
                long age=DateTimeOffset.UtcNow.ToUnixTimeSeconds()-(long)stamp;
                Console.WriteLine(provider+" age "+age+" seconds");
                if(live && (age>60 || age< -2))return 1;
                messages.Add(json.Serialize(new {type="limits",id=provider,value=snapshot}));
            }catch(Exception ex){
                Console.WriteLine(provider+" "+ex.GetBaseException().GetType().Name);
                return 1;
            }
        }
        string html;
        using(var reader=new StreamReader(assembly.GetManifestResourceStream("MyDesk.Dashboard"),Encoding.UTF8))
            html=reader.ReadToEnd();
        Application.EnableVisualStyles();
        int result=1;
        using(var form=new Form {StartPosition=FormStartPosition.Manual,Location=new Point(-24000,-24000),
            ClientSize=new Size(2388,1668),ShowInTaskbar=false,Opacity=0,FormBorderStyle=FormBorderStyle.None})
        using(var web=new WebView2 { Dock=DockStyle.Fill })
        using(var timeout=new Timer { Interval=40000 }) {
            form.Controls.Add(web);
            timeout.Tick+=delegate {Console.WriteLine("Timed out");form.Close();};
            form.Shown+=async delegate {
                try {
                    var env=await CoreWebView2Environment.CreateAsync(null,Path.GetFullPath(@"test-output\native\WebView"));
                    await web.EnsureCoreWebView2Async(env);
                    var core=web.CoreWebView2;
                    core.PermissionRequested+=(s,e)=>e.State=CoreWebView2PermissionState.Deny;
                    var loaded=new TaskCompletionSource<bool>();
                    core.NavigationCompleted+=(s,e)=>loaded.TrySetResult(e.IsSuccess);
                    core.NavigateToString(html);
                    if(!await loaded.Task)throw new InvalidDataException();
                    foreach(string message in messages)core.PostWebMessageAsJson(message);
                    await Task.Delay(300);
                    string data=await core.ExecuteScriptAsync(@"(()=>{
                        const panel=document.querySelector('[data-detail=Antigravity]');
                        const lines=[...panel.querySelectorAll('.modelLine')];
                        const values=lines.map(l=>[l.dataset.model,...Array.from(l.querySelectorAll('.periodCell'),c=>c.querySelector('strong')?.textContent||'—')]);
                        const items=ai.Antigravity.quotas;
                        const ok=items.length>0&&items.every(item=>{
                            const row=values.find(v=>v[0]===item.group);
                            const n=item.remaining;
                            const expected=n>0&&n<1?'<1%':n>99&&n<100?'>99%':Math.round(n)+'%';
                            return row&&row[item.period==='rolling'?1:2]===expected;
                        });
                        const box=panel.getBoundingClientRect();
                        const inside=box.top>=0&&box.bottom<=innerHeight+1&&box.width>0&&box.height>0;
                        const services=['Codex','Claude'].map(name=>{
                            const el=document.querySelector('[data-detail='+name+']');
                            return [name, ...Array.from(el.querySelectorAll('strong'),v=>v.textContent)];
                        });
                        // Read every countdown before opening any panel.
                        const clocks={}, timing=['Codex','Claude','Antigravity'].every(name=>{
                            const el=document.querySelector('[data-detail='+name+']');
                            const q=ai[name];
                            const expected=(name==='Antigravity'?items.map(r=>r.reset):[q.shortReset,q.weekReset])
                                .filter(Number.isFinite).sort();
                            const timers=Array.from(el.querySelectorAll('.resetTime[data-reset]'));
                            clocks[name]=Array.from(el.querySelectorAll('.resetTime'),x=>x.textContent.trim());
                            return timers.every(t=>t.offsetWidth>0&&t.offsetHeight>0&&t.textContent.trim().length>0) &&
                                String(timers.map(t=>Number(t.dataset.reset)).sort())===String(expected) &&
                                (name!=='Antigravity' || el.querySelectorAll('.unknown').length===items.filter(r=>r.reset==null).length);
                        });
                        panel.click();
                        const detail=document.getElementById('info');
                        const checkLive="+(live?"true":"false")+@";
                        const valid=ok&&inside&&timing&&detail.open&&detail.querySelectorAll('.modelDetail strong').length>=items.length&&
                            (!checkLive || (ai.Antigravity.source==='Antigravity CLI'&&services.every(s=>s.length>=2)));
                        return {valid,services,clocks,width:innerWidth,height:innerHeight,source:ai.Antigravity.source,measured:panel.querySelector('.measured').textContent,values};
                    })()");
                    Console.WriteLine(data);
                    result=data.Contains(@"""valid"":true")?0:1;
                }catch(Exception ex){Console.WriteLine(ex.GetType().Name);}
                finally {form.Close();}
            };
            timeout.Start();
            Application.Run(form);
        }
        return result;
    }
}
