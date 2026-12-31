'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),https=require('node:https');
const {createHost}=require('../wireless/server.cjs');
const {privateAddress,identity,createStore,secret,startupAddress,networkChoices}=require('../wireless/store.cjs');
const {createAdapter,macHost}=require('../wireless/adapter.cjs');
const {publicQuota,parseAgy,parseCodex,macQuota}=require('../wireless/quota.cjs');
const loop='127.0.0.1';
function temp(t){
    const folder=path.resolve(__dirname,'../test-output');
    fs.mkdirSync(folder,{recursive:true});
    const dir=fs.mkdtempSync(path.join(folder,'lan-test-'));
    t.after(()=>{for(const name of fs.readdirSync(dir)){
        if(/^(devices\.json|mac-share\.json|startup\.json|tls-127\.0\.0\.1\.json)$/.test(name))fs.unlinkSync(path.join(dir,name));
    }fs.rmdirSync(dir)});
    return dir;
}
test('no public, wildcard, malformed, or loopback LAN addresses',()=>{
    for(const ip of [loop,'0.0.0.0','8.8.8.8','172.32.0.1','192.168.2.256','10.1.1.2:22','::1',null])assert.equal(privateAddress(ip),false);
    for(const ip of ['10.4.2.4','192.168.8.24','172.20.10.2'])assert.equal(privateAddress(ip),true);
});
test('network picker suggests Wi-Fi before virtual adapters while retaining manual choices',()=>{
    const choices=networkChoices({
        'vEthernet (Default Switch)':[ {address:'172.27.0.1'} ],
        'Ethernet':[ {address:'10.0.0.7'}, {address:'127.0.0.1'}, {address:'8.8.8.8'} ],
        'Wi-Fi':[ {address:'192.168.0.9'}, {address:'fe80::a'}, {address:'10.1.2.3',internal:true} ],
        'VPN':[ {address:'10.0.0.7'} ]
    });
    assert.deepEqual(choices.map(c=>c.address),['192.168.0.9','10.0.0.7','172.27.0.1']);
    assert.equal(choices[0].name,'Wi-Fi');
});
test('per-registration persistence, unknown clients, revocation, hash-only storage',t=>{
    const dir=temp(t),store=createStore(dir),a=secret(),b=secret(),c=secret();
    store.add('iphone',a);store.add('ipad',b);store.add('ipad',c);
    assert.equal(store.setLayout(store.find(a),'B','light'),true);
    assert.equal(store.setLayout(store.find(b),'C','dark'),true);
    assert.equal(store.setLayout(store.find(c),'B','blue'),false);
    const data=fs.readFileSync(path.join(dir,'devices.json'),'utf8');
    assert(![a,b,c].some(token=>data.includes(token)));
    const next=createStore(dir);
    assert.deepEqual([a,b,c].map(x=>[next.find(x).mode,next.find(x).theme]),[['B','light'],['C','dark'],['A','dark']]);
    next.revoke(next.find(b).id);assert(!next.find(b));assert(next.find(a));
});
test('USB preferences seed Apple registration only and stay unchanged after wireless edits',t=>{
    const root=temp(t),dir=path.join(root,'Wireless'),layout=path.join(root,'layout-iphone.txt');
    try{
        fs.writeFileSync(layout,'v1|B|light|auto');
        const store=createStore(dir),a=secret(),b=secret(),c=secret();
        store.add('iphone',a);store.add('phone',b);store.add('tablet',c);
        assert.equal(store.find(a).mode,'B');assert.equal(store.find(a).theme,'light');
        assert.equal(store.find(b).mode,'A');assert.equal(store.find(c).mode,'A');
        assert.equal(store.setLayout(store.find(b),'B','light',120,'mono'),true);
        assert.equal(store.setLayout(store.find(a),'C','dark',110,'serif'),true);
        assert.equal(store.setLayout(store.find(a),'C','dark',130,'system'),false);
        assert.equal(store.setLayout(store.find(c),'B','light',120,'bad'),false);
        const restored=createStore(dir);
        assert.equal(restored.find(a).face,'serif');assert.equal(restored.find(b).size,120);
        assert.equal(restored.find(c).size,100);assert.equal(fs.readFileSync(layout,'utf8'),'v1|B|light|auto');
    }finally{
        fs.rmSync(layout,{force:true});fs.rmSync(path.join(dir,'devices.json'),{force:true});
        if(fs.existsSync(dir))fs.rmdirSync(dir);
    }
});
test('Windows button references are scoped to the PC catalog, without paths or arguments',async()=>{
    const id='local:'+'a'.repeat(32),calls=[];
    const buttons=[{id,label:'메모',kind:'exe',target:'private.exe'}];
    const adapter=createAdapter('win32',{
        async sample(){return {stats:{running:[]},buttons}},
        async perform(key){calls.push(key);return true},close(){}
    });
    assert(!adapter.accepts(id));
    assert.deepEqual((await adapter.snapshot(false)).buttons,[{id,label:'메모',kind:'exe'}]);
    assert(!adapter.accepts('local:'+'b'.repeat(32))&&!adapter.accepts(id,'argument'));
    assert(await adapter.perform(id));buttons.length=0;
    await adapter.snapshot(false);assert(!adapter.accepts(id));assert.deepEqual(calls,[id]);
});

test('macOS adapter only passes known application names and bounded audio values',async()=>{
    const calls=[];
    const host=macHost(async(exe,args)=>{calls.push([exe,args]);return ''});
    const a=createAdapter('darwin',host);
    for(const id of ['__proto__','toString','calc;open','/bin/sh','shortcut','mic','play','launch','../a'])assert(!a.accepts(id));
    for(const value of [-1,101,5.4,'10','x',null])assert(!a.accepts('volume',value));
    assert(!a.accepts('note','filename'));assert(a.accepts('mute'));
    assert(await a.perform('calc'));assert(!await host.perform('shell'));assert(!await host.perform('volume','5'));
    assert.deepEqual(calls,[['/usr/bin/open',['-a','Calculator']]]);
    await host.perform('volume',27);
    assert.deepEqual(calls[1],['/usr/bin/osascript',['-e','set volume output volume 27']]);
});
// The Windows release intentionally omits Mac-only modules and assets.
if(process.platform!=='win32'){
    const {createMacCatalog}=require('../wireless/mac-apps.cjs');
    test('Startup uses the saved adapter, handles DHCP and declines ambiguous alternatives',()=>{
        const p={enabled:true,network:'en0',address:'192.168.10.20'};
        const other='10.0.0.12',next='192.168.10.25',wifi=ip=>ip===other?'utun5':'en0';
        assert.equal(startupAddress(p,[other,next,p.address],wifi),p.address);
        assert.equal(startupAddress(p,[other,next],wifi),next);
        assert.equal(startupAddress(p,[other],wifi),undefined);
        assert.equal(startupAddress(p,[next,'192.168.10.21'],wifi),undefined);
        assert.equal(startupAddress({...p,enabled:false},[p.address],wifi),undefined);
        assert.equal(startupAddress(p,[p.address],()=>null),undefined);
    });
    test('Mac launch preferences persist, honor temporary stops, and do not enable pairing or query quotas',async t=>{
        const dir=temp(t),pref=path.join(dir,'startup.json');
        let host,online=true,requests=0,networkName='test';
        const create=()=>createHost({dir,adminPort:0,port:0,addresses:()=>online?[loop]:[],network:()=>networkName,
            adapter:createAdapter('darwin',{catalog:createMacCatalog({exists:()=>false}),quota(){requests++},close(){}})});
        async function admin(op,b={},expected=200,auth=true){
            const u=new URL(host.managerURL);
            const r=await fetch(u.origin+'/api/'+op,{method:'POST',headers:{Origin:u.origin,Authorization:'Bearer '+(auth?u.hash.slice(1):''),
                'X-MyDesk':'1','Content-Type':'application/json'},body:JSON.stringify(b)});
            assert.equal(r.status,expected,op);
            return r.json();
        }
        async function restart(){
            host?.close();host=await create();return admin('status');
        }
        t.after(()=>host?.close());
        const first=await restart();
        assert(!first.startup.enabled&&!first.usage&&!first.url);
        assert(!fs.existsSync(pref));
        const settings={enabled:true,usage:true,address:loop};
        await admin('startup',settings,403,false);
        await admin('startup',{...settings,address:'0.0.0.0'},400);
        await admin('startup',{...settings,usage:'true'},400);
        await admin('startup',{...settings,enabled:false},400);
        const saved=await admin('startup',settings);
        assert(saved.startup.enabled&&saved.startup.usage&&!saved.url&&!saved.usage);
        assert.equal(fs.statSync(pref).mode&0o777,0o600);
        const second=await restart();
        assert(second.url&&second.usage&&!second.qr&&!second.manual);
        assert(!JSON.stringify(second.startup).includes(loop));
        await admin('usage',{enabled:false});
        assert(!(await admin('status')).usage);
        await host.onLaunch();
        assert((await admin('status')).usage);
        const stopped=await admin('stop');
        assert(!stopped.url&&!stopped.usage&&stopped.startup.enabled);
        await host.onLaunch();
        assert((await admin('status')).usage);
        await admin('startup',{enabled:true,usage:false});
        assert((await admin('status')).usage);
        const wifiOnly=await restart();
        assert(wifiOnly.url&&!wifiOnly.usage);
        await admin('startup',settings);
        online=false;
        const waiting=await restart();
        assert(!waiting.url&&!waiting.usage&&waiting.startup.state==='waiting');
        online=true;
        await new Promise(resolve=>setTimeout(resolve,3300));
        const resumed=await admin('status');
        assert(resumed.url&&resumed.usage);
        // A different adapter may take over the same IP address after a network change.
        networkName='other';
        await host.onLaunch();
        const moved=await admin('status');
        assert(!moved.url&&!moved.usage&&moved.startup.state==='waiting');
        networkName='test';
        await host.onLaunch();
        assert((await admin('status')).usage);
        await admin('startup',{enabled:false,usage:false});
        assert((await admin('status')).usage);
        const disabled=await restart();
        assert(!disabled.url&&!disabled.usage&&!disabled.startup.enabled);
        fs.writeFileSync(pref,'broken');
        const invalid=await restart();
        assert(!invalid.url&&!invalid.usage&&invalid.startup.state==='invalid');
        assert((await admin('enable',{address:loop})).url);
        assert.equal(requests,0);
    });
    test('A busy LAN port leaves the local manager available and AI sharing off',async t=>{
        const dir=temp(t);
        assert(createStore(dir).setStartup({version:1,enabled:true,usage:true,address:loop,network:'test'}));
        const blocker=require('node:net').createServer();
        await new Promise((resolve,reject)=>blocker.on('error',reject).listen(0,loop,resolve));
        t.after(()=>blocker.close());
        const host=await createHost({dir,port:blocker.address().port,adminPort:0,addresses:()=>[loop],network:()=> 'test',
            adapter:createAdapter('darwin',{catalog:createMacCatalog({exists:()=>false}),close(){}})});
        t.after(()=>host.close());
        const u=new URL(host.managerURL);
        const r=await fetch(u.origin+'/api/status',{method:'POST',headers:{Origin:u.origin,Authorization:'Bearer '+u.hash.slice(1),
            'X-MyDesk':'1','Content-Type':'application/json'},body:'{}'});
        const state=await r.json();
        assert(state.startup.state==='failed'&&!state.url&&!state.usage);
    });
    test('Mac home resolves local bundles, browser and folder IDs without accepting paths or arguments',async()=>{
        const calls=[];
        let installed=true;
        const catalog=createMacCatalog({home:'/sample',exists:file=>!file.includes('Codex.app')&&(installed||!file.includes('Orbit.app'))});
        const run=async(exe,args)=>{
            if(exe==='/bin/ps')return '/Applications/SPECTRA.app/Contents/MacOS/spectra-native\n/Applications/Orbit.app/Contents/MacOS/Orbit\nIeumOffice\nunknown';
            if(exe==='/usr/bin/osascript')return '41,false';
            calls.push([exe,args]);return '';
        };
        const host=macHost(run,catalog),adapter=createAdapter('darwin',host);
        assert(!catalog.permits('codex'));
        for(const id of ['ieum','orbit','spectra'])assert(await host.perform(id));
        assert(await host.perform('quick-drive',undefined,'browser'));
        assert(await host.perform('quick-calendar',undefined,'aside'));
        assert(await host.perform('quick-docs'));
        assert.deepEqual(calls.map(([,args])=>args),[
            ['/Applications/IeumOffice.app'],['/Applications/Orbit.app'],['/Applications/SPECTRA.app'],
            ['-a','/Applications/Safari.app','https://drive.google.com/'],
            ['-a','/Applications/Aside.app','https://calendar.google.com/'],['/sample/Documents']
        ]);
        assert(calls.every(([exe])=>exe==='/usr/bin/open'));
        for(const key of ['__proto__','/Applications/Orbit.app','constructor','quick-work','not-installed'])assert(!adapter.accepts(key));
        assert(!await host.perform('ieum','argument'));assert(!await host.perform('quick-drive',undefined,'other'));
        assert.deepEqual((await adapter.snapshot(false)).stats.running,['ieum','orbit','spectra']);
        assert(!JSON.stringify(catalog.options()).includes('/'));
        installed=false;
        assert(!await host.perform('orbit'));
        catalog.allow(['spectra','quick-drive']);
        assert(!await host.perform('ieum'));
        assert(!catalog.icon('drive'));assert(!catalog.icon('orbit'));
        assert(!await host.perform('quick-drive',undefined,'browser'));
        assert.deepEqual((await adapter.snapshot(false)).stats.running,['spectra']);
        assert.equal(calls.length,6);
        assert(!createAdapter('win32',host).accepts('spectra'));
    });
    test('Mac settings persist per device independently of classic boards and local sharing choices',t=>{
        const dir=temp(t),store=createStore(dir),a=secret(),b=secret();
        const catalog=createMacCatalog({exists:()=>true}),ids=catalog.ids();
        store.add('iphone',a);store.add('ipad',b);
        assert(store.setLayout(store.find(a),'B','light',110,'mono'));
        assert(store.setFavorites(store.find(a),['note'],id=>id==='note'));
        for(const bad of [{},{favorites:ids.slice(0,13)},{favorites:['orbit','orbit']},{favorites:['bad']},{theme:'blue'},
            {browser:'ieum'},{calendarBrowser:'missing'},{tab:3},{path:'/sample'},{url:'https://example.com/'}])
            assert(!store.setMac(store.find(a),bad,catalog));
        const patch={favorites:['ieum','orbit','spectra','quick-drive','quick-ai'],tab:1,theme:'dark',browser:'browser',calendarBrowser:'aside'};
        assert(store.setMac(store.find(a),patch,catalog));
        assert(store.setMac(store.find(b),{favorites:ids.slice(0,16)},catalog));
        assert(!store.share(['orbit','orbit'],catalog));assert(!store.share(['missing'],catalog));
        assert(store.share(['ieum','spectra'],catalog));
        const reload=createStore(dir),next=createMacCatalog({exists:()=>true});
        reload.restoreSharing(next);
        assert.deepEqual(next.ids(),['ieum','spectra']);
        assert(!reload.setMac(reload.find(a),{favorites:['orbit']},next));
        assert(!reload.setMac(reload.find(a),{browser:'chrome'},next));
        const phone=reload.find(a);
        assert.deepEqual(phone.mac,patch);assert.deepEqual(phone.favorites,['note']);
        assert.deepEqual([phone.mode,phone.theme,phone.size,phone.face],['B','light',110,'mono']);
        assert.deepEqual(reload.find(b).mac,{favorites:ids.slice(0,16)});
        assert(reload.share([],next));assert.deepEqual(next.ids(),[]);
    });
}
test('macOS reads the newest valid Claude capture without mixing or exporting other fields',async t=>{
    const home=await fs.promises.mkdtemp(path.join(require('node:os').tmpdir(),'mydesk-quota-'));
    t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
    t.mock.method(require('node:os'),'homedir',()=>home);
    const base=path.join(home,'Library','Application Support');
    const own=path.join(base,'MyDesk','claude-limits.json');
    const spectra=path.join(base,'SPECTRA','claude-usage.json');
    for(const file of [own,spectra])fs.mkdirSync(path.dirname(file),{recursive:true});
    const now=Math.floor(Date.now()/1000);
    const record={captured_at:now-10,five_hour:{used_percentage:23,resets_at:now+600},
        seven_day:{used_percentage:12,resets_at:now+7200},scoped:[{note:'private'}]};
    const read=async()=>publicQuota(await macQuota('claude'),now,'claude').map(r=>[r.label,r.left]);
    assert.deepEqual(await read(),[]);
    fs.writeFileSync(spectra,JSON.stringify(record));
    assert.deepEqual(await read(),[['5시간',77],['주간',88]]);
    assert(!JSON.stringify(await macQuota('claude')).includes('private'));
    fs.writeFileSync(own,JSON.stringify({updated:now-3,shortUsed:60,shortReset:null}));
    assert.deepEqual(await read(),[['5시간',40]]);
    fs.writeFileSync(spectra,JSON.stringify({...record,captured_at:now+3600}));
    assert.deepEqual(await read(),[['5시간',40]]);
    fs.writeFileSync(spectra,'{');
    assert.deepEqual(await read(),[['5시간',40]]);
    fs.writeFileSync(own,JSON.stringify({updated:now-600,shortUsed:60,shortReset:null}));
    assert.deepEqual(await read(),[]);
});
test('provider filters, unknown/expired limits, no raw data',()=>{
    const t=1800000000;
    const claude={updated:t,shortLeft:0,shortReset:t+1800,weekLeft:52,weekReset:t+604800};
    assert.deepEqual(publicQuota(claude,t,'claude').map(r=>[r.label,r.left]),[['5시간',0],['주간',52]]);
    assert.deepEqual(publicQuota(claude,t+1800,'claude').map(r=>r.label),['주간']);
    const noReset={updated:t,shortLeft:100,shortReset:null};
    assert.deepEqual(publicQuota(noReset,t,'claude'),[{label:'5시간',left:100,reset:null,at:t}]);
    assert.deepEqual(publicQuota(noReset,t+300,'claude'),[]);
    assert.deepEqual(publicQuota(noReset,t,'codex'),[]);
    const c=parseCodex({rateLimits:{primary:{usedPercent:32,resetsAt:t+600,windowDurationMins:300},secondary:{usedPercent:8,resetsAt:t+5000,windowDurationMins:10080}}},t);
    assert.deepEqual(publicQuota(c,t).map(x=>x.left),[68,92]);
    const ag=parseAgy({command:{data:{groups:[{buckets:[{id:'3p-5h',remaining_fraction:0.3,reset_in_seconds:300},{id:'gemini-weekly',remaining_fraction:0.7,reset_in_seconds:5100}]}]}}},t);
    assert.deepEqual(publicQuota(ag,t).map(x=>x.left),[30,70]);
    assert.deepEqual(publicQuota(ag,t+6000),[]);
    assert.deepEqual(publicQuota({updated:t,weekLeft:10,weekReset:t-1,reason:'secret',source:'test'},t),[]);
});
test('expired settings survive pairing and only an explicit same-kind restore copies them',t=>{
    const dir=temp(t),original=createStore(dir),token=secret(),uid=original.add('iphone',token).id;
    const file=path.join(dir,'devices.json'),old=JSON.parse(fs.readFileSync(file,'utf8'))[0];
    const board={active:0,pages:[{name:'작업',cols:3,items:[require('../ui/board-model.js').make('app:calc')]}]};
    Object.assign(old,{until:Date.now()-1,mode:'B',theme:'light',size:120,face:'mono',favorites:['calc'],boards:{A:board}});
    fs.writeFileSync(file,JSON.stringify([old]));
    const store=createStore(dir);
    assert(!store.find(token));assert.equal(store.list().length,0);
    assert.equal(store.archives().length,1);assert(!('hash' in store.archives()[0]));
    assert.equal(store.add('iphone',secret()).boards,undefined);
    assert.throws(()=>store.add('ipad',secret(),uid),{status:409});
    const key=secret(),copy=store.add('iphone',key,uid);
    assert.notEqual(copy.id,uid);assert.notEqual(copy.hash,old.hash);
    for(const k of ['mode','theme','size','face','favorites','boards'])assert.deepEqual(copy[k],old[k]);
    const next=createStore(dir);assert(!next.find(token));assert.equal(next.archives().length,1);
    next.revoke(uid);assert.equal(next.archives().length,0);assert.deepEqual(next.find(key).boards.A,board);
});
test('host busy is distinct from a failed command, without replay',async t=>{
    t.mock.timers.enable({apis:['Date'],now:5000});
    const calls=[],adapter=createAdapter('win32',{perform:async id=>{calls.push(id);return id==='calc'}});
    assert.equal(await adapter.perform('calc'),true);
    t.mock.timers.tick(100);
    await assert.rejects(adapter.perform('note'),{status:409});
    t.mock.timers.tick(20);
    assert.equal(await adapter.perform('note'),false);
    assert.deepEqual(calls,['calc','note']);
});
test('initial view needs no bridge; slow and failed samples coalesce and recover',async t=>{
    t.mock.timers.enable({apis:['Date'],now:10000});
    let count=0,release;
    const adapter=createAdapter('win32',{
        async sample(){
            count++;
            if(count===1)await new Promise(resolve=>{release=resolve});
            if(count===2)throw Error('cold bridge');
            return {stats:{running:[],ram:54},sound:{volume:35,muted:false}};
        },close(){}
    });
    const view=await adapter.snapshot(false,true);
    assert.equal(view.sampling,true);
    assert.equal(view.stats.ram,null);
    assert.equal(view.sound,null);
    assert.deepEqual(view.buttons,[]);
    assert.equal(count,0);
    const first=adapter.snapshot(false);
    await Promise.resolve();
    t.mock.timers.tick(3000);
    const other=adapter.snapshot(false);
    await Promise.resolve();
    assert.equal(count,1);
    release();
    assert.equal((await first).stats.ram,54);
    assert.equal((await other).sound.volume,35);
    assert.equal((await adapter.snapshot(false,true)).stats.ram,54);
    assert.equal(count,1);
    t.mock.timers.tick(1400);
    await assert.rejects(adapter.snapshot(false),/cold bridge/);
    assert.equal((await adapter.snapshot(false)).stats.ram,54);
    assert.equal(count,3);
});
test('HTTPS registration, approval, concurrent devices, layouts, actions and revocation',async t=>{
    const dir=temp(t),calls=[];
    const adapter=createAdapter('win32',{sample:async()=>({stats:{ram:52,running:['codex','private'],other:'secret'},sound:null}),
        perform:async id=>{calls.push(id);return true},close(){}});
    const host=await createHost({dir,adapter,adminPort:0,port:0,addresses:()=>[loop]});
    t.after(()=>host.close());
    const local=new URL(host.managerURL);
    async function admin(op,b={},status=200,key=local.hash.slice(1)){
        const response=await fetch(local.origin+'/api/'+op,{method:'POST',
            headers:{Origin:local.origin,Authorization:'Bearer '+key,'X-MyDesk':'1','Content-Type':'application/json'},body:JSON.stringify(b)});
        assert.equal(response.status,status,op);return response.json();
    }
    await admin('status',{},403,'bad');
    await admin('startup',{enabled:true,usage:true,address:loop},400);
    await admin('enable',{address:'0.0.0.0'},400);
    const start=await admin('enable',{address:loop});
    assert.match(start.qr,/^<svg/);assert(!JSON.stringify(start).includes('PRIVATE KEY'));
    const ca=identity(dir,loop).cert;
    function get(file,encoding){
        return new Promise((resolve,reject)=>{
            https.get(start.url+'/'+file,{ca,headers:{'Accept-Encoding':encoding}},res=>{
                const chunks=[];
                res.on('data',c=>chunks.push(c));
                res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,data:Buffer.concat(chunks)}));
                res.on('error',reject);
            }).on('error',reject);
        });
    }
    assert.equal(start.stage,'waiting');
    const watching=admin('status',{watch:start.expires,stage:start.stage});
    const html=await get('','identity');
    assert.equal(html.status,200);
    assert.equal((await watching).stage,'page');
    assert.equal(html.headers['cache-control'],'no-store');
    assert.match(html.headers['content-security-policy'],/script-src 'self';/);
    assert(!html.data.includes(start.manual));
    assert.equal((await get('admin.js','gzip')).status,404);
    for(const file of ['client.css','client.js']){
        const regular=await get(file,'br, gzip;q=0');
        const zipped=await get(file,'deflate, gzip, br');
        assert.equal(regular.headers['content-encoding'],undefined);
        assert.equal(zipped.headers['content-encoding'],'gzip');
        assert.equal(zipped.headers.vary,'Accept-Encoding');
        assert.deepEqual(require('node:zlib').gunzipSync(zipped.data),regular.data);
        assert(zipped.data.length<regular.data.length/2);
    }
    async function post(op,data={},cookie='',status=200,headers={}){
        return new Promise((resolve,reject)=>{
            const req=https.request(start.url+'/api/'+op,{ca,method:'POST',headers:{Origin:start.url,
                'X-MyDesk':'1','Content-Type':'application/json',Cookie:cookie,...headers}},res=>{
                let body='';res.on('data',x=>body+=x);
                res.on('end',()=>{try{
                    assert.equal(res.statusCode,status,op);resolve({...JSON.parse(body),cookies:res.headers['set-cookie']});
                }catch(e){reject(e)}});
            });
            req.on('error',reject);req.end(JSON.stringify(data));
        });
    }
    await post('state',{},'',401);await post('approve',{},'',401);
    await post('state',{initial:true,link:true},'',401);
    assert.equal((await admin('status')).stage,'register');
    await post('approval',{claim:'nope'},'',410);
    await post('state',{},'',403,{Origin:'https://elsewhere.invalid'});
    await post('state',{},'',403,{Host:'127.0.0.1:1'});
    await post('state',{x:'a'.repeat(3000)},'',413);
    await post('join',{kind:'ipad',key:'wrong'},'',403);
    async function pair(invite,kind){
        const b={key:invite.manual,kind};
        const {claim,code}=await post('join',b);
        await post('approval',{claim:'nope'},'',410);
        await post('join',b,'',403);
        assert((await post('claim',{claim})).waiting);
        const approval=post('approval',{claim});
        await admin('approve',{code:'000000'},403);
        await admin('approve',{code});
        const ack=await approval;
        assert.equal(ack.waiting,false);
        assert.equal(ack.cookies,undefined);
        // A lost read-only notification cannot consume the approval.
        assert.equal((await post('approval',{claim})).waiting,false);
        const result=await post('claim',{claim});
        assert.match(result.cookies[0],/HttpOnly; Secure; SameSite=Strict/);
        await post('claim',{claim},'',410);
        await post('approval',{claim},'',410);
        return result.cookies[0].split(';')[0];
    }
    const phone=await pair(start,'iphone'),pad=await pair(await admin('invite'),'ipad');
    const {make}=require('../ui/board-model.js');
    const items=[make('app:calc',1,2),make('widget:ram'),make('media:mute'),
        {...make('macro'),steps:['app:note','app:calc']}];
    const board={active:0,pages:[{name:'내 화면',cols:3,items}]};
    await post('board',{mode:'A',board},'',401);
    await post('board',{mode:'A',board},phone);
    await post('board',{mode:'D',board},phone,400);
    for(const t of [make('app:missing'),make('widget:fake'),make('app:calc',4),make('app:calc',0,10),
        {...make('app:note'),path:'file.exe'},make('macro'),{...make('macro'),steps:['app:calc','macro']}])
        await post('board',{mode:'A',board:{active:0,pages:[{...board.pages[0],items:[t]}]}},phone,400);
    await post('favorites',{ids:['claude','calc','obsidian']},phone);
    for(const ids of [['calc','calc'],['__proto__'],['volume'],['unknown'],null,'codex',[12]])
        await post('favorites',{ids},phone,400);
    await Promise.all([post('layout',{mode:'B',theme:'light'},phone),post('layout',{mode:'C',theme:'dark'},pad)]);
    const initial=await post('state',{initial:true},phone);
    assert.equal(initial.mode,'B');assert.equal(initial.sampling,true);
    assert.equal(initial.stats.cpu,null);assert.equal(initial.sound,null);
    const [a,b]=await Promise.all([post('state',{},phone),post('state',{},pad)]);
    assert.equal(a.mode,'B');assert.equal(b.mode,'C');assert.equal(a.theme,'light');assert.equal(b.theme,'dark');
    assert.deepEqual(a.favorites,['claude','calc','obsidian']);assert.deepEqual(b.favorites,[]);
    assert.deepEqual(a.boards,{A:board});assert.deepEqual(b.boards,{});
    assert.deepEqual(a.revisions,{A:1,favorites:1,layout:1});
    await post('favorites',{ids:[],revision:0},phone,409);
    await post('layout',{mode:'A',theme:'light',revision:0},phone,409);
    assert.deepEqual((await post('state',{},phone)).favorites,a.favorites);
    await post('favorites',{ids:[],revision:a.revisions.favorites},phone);assert.deepEqual((await post('state',{},phone)).favorites,[]);
    const edited=structuredClone(board);edited.pages[0].name='new title';
    await post('board',{mode:'A',board:edited,revision:a.revisions.A},phone);
    await post('board',{mode:'A',board,revision:a.revisions.A},phone,409);
    await post('board',{mode:'A',board},phone,409);
    await post('board',{mode:'B',board,revision:0},phone);
    assert.deepEqual((await post('state',{},phone)).boards.A,edited);
    assert(!JSON.stringify(a).includes('secret'));assert.deepEqual(b.stats.running,['codex']);
    await post('layout',{mode:'X',theme:'dark'},pad,400);
    await post('action',{id:'calc'},'',401);
    await post('action',{id:'shell'},phone,400);
    await post('action',{id:'volume',value:101},phone,400);
    await post('action',{id:'calc'},phone);
    assert.deepEqual(calls,['calc']);
    const settings=await admin('status');assert.equal(settings.devices.length,2);
    await admin('revoke',{id:settings.devices[0].id});
    await post('state',{},phone,401);assert.equal((await post('state',{},pad)).mode,'C');
    await post('leave',{},pad);await post('state',{},pad,401);
    const retry=await admin('invite');
    const cancelled=await post('join',{key:retry.manual,kind:'iphone'});
    const wait=post('approval',{claim:cancelled.claim},'',410);
    await admin('cancel');
    await wait;
    await admin('approve',{code:cancelled.code},410);
    await post('claim',{claim:cancelled.claim},'',410);
    assert.equal((await admin('status')).devices.length,0);
    await admin('stop');assert(!(await admin('status')).url);
});
