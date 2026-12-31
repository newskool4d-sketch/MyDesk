'use strict';
const http=require('node:http'),https=require('node:https'),path=require('node:path'),fs=require('node:fs');
const {randomInt}=require('node:crypto');
const {gzipSync}=require('node:zlib');
const qr=require('qrcode-generator');
const {createStore,identity,interfaces,networkChoices,interfaceName,startupAddress,secret,deviceKinds,lifetime}=require('./store.cjs');

const model=require('../ui/board-model.js');
const common=['icons.js','typography.js','favorites.js','board-model.js','boards.js','boards.css','tools.js','tools.css'];
const clientFiles=['deck.html','deck.js','deck.css',...common,'mark.svg'];
const adminFiles=['admin.html','admin.js','admin.css','mark.svg'];
const media={js:'text/javascript',css:'text/css',html:'text/html',svg:'image/svg+xml'};
const bad=status=>{throw Object.assign(Error('request rejected'),{status})};
const now=()=>Date.now();
// No remote paths, key combinations, window titles, or text entry from the request.
function toolRequest(op,args){
    if(!args||typeof args!=='object'||Array.isArray(args))return false;
    const n=Object.keys(args).length;
    const id=s=>typeof s==='string'&&/^[0-9a-f]{32}$/.test(s);
    if(['catalog','windows','ai'].includes(op))return n===0;
    if(!id(args.id))return false;
    if(op==='run')return n===1;
    if(n!==2)return false;
    if(op==='window')return ['focus','minimize','maximize','restore','left','right','nextMonitor'].includes(args.action);
    if(op==='number')return typeof args.key==='string'&&/^(?:[0-9]|00|000|dot|plus|minus|mul|div|back|enter|tab|left|right|up|down|percent)$/.test(args.key);
    return op==='insert'&&id(args.phrase);
}
const noCache={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
    'Cross-Origin-Resource-Policy':'same-origin','X-Frame-Options':'DENY',
    'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"};
function serve(server,address,port){
    return new Promise((resolve,reject)=>{
        server.once('error',reject);
        server.listen({host:address,port,exclusive:true},()=>{server.removeListener('error',reject);resolve(server.address().port)});
    });
}
function terminate(server){if(server){server.close();server.closeAllConnections()}}
function loadAssets(local,mac=false){
    const allowed=local?adminFiles:mac?[...clientFiles,'mac.html','mac.js','mac.css']:clientFiles;
    const assets=new Map();
    for(const file of allowed){
        const filename=common.includes(file)?path.join(__dirname,'..','ui',file):path.join(__dirname,'public',file);
        assets.set('/'+file,{type:media[file.split('.').pop()],data:fs.readFileSync(filename)});
    }
    if(!local){
        // Keep the shared USB sources unchanged. Prepare the two mobile bundles once per listener.
        const group=(ext,files,separator,prefix='')=>{
            const data=Buffer.from(prefix+files.map(f=>assets.get('/'+f).data.toString('utf8')).join(separator));
            assets.set('/client.'+ext,{type:media[ext],data});
        };
        group('css',['deck.css','boards.css','tools.css'],'\n');
        group('js',[...common.filter(f=>f.endsWith('.js')),'deck.js'],'\n;\n',"'use strict';\n");
    }
    // Compression is restricted to static, non-secret files. Never compress QR keys or API data.
    for(const asset of assets.values())if(asset.data.length>=512)asset.gzip=gzipSync(asset.data,{level:5});
    return assets;
}
function acceptsGzip(header){
    return (header||'').split(',').some(part=>{
        const match=/^\s*gzip\s*(?:;\s*q\s*=\s*(\d(?:\.\d{0,3})?))?\s*$/i.exec(part);
        return match&&(!match[1]||Number(match[1])>0);
    });
}
function makeHandler(local,origin,dispatch,onPage,macAccess){
    const assets=loadAssets(local,!!macAccess);
    const rates=new Map();
    return async(req,res)=>{
        const reply=(code,data)=>{
            if(!res.headersSent)res.writeHead(code,{...noCache,'Content-Type':'application/json;charset=utf-8'});
            res.end(JSON.stringify(data));
        };
        try{
            const base=origin();
            if(!base||req.headers.host!==new URL(base).host)bad(403);
            if(req.method==='GET'){
                const mac=macAccess?.(req);
                if(mac&&/^\/icons\/[a-z]+$/.test(req.url)){
                    const image=mac.icon(req.url.slice(7));
                    if(!image)bad(404);
                    res.writeHead(200,{...noCache,'Content-Type':image.type});
                    res.end(image.data);return;
                }
                if(!mac&&req.url.startsWith('/mac.'))bad(404);
                const page=req.url==='/'||req.url==='/deck.html';
                const asset=assets.get(req.url==='/'?(local?'/admin.html':mac?'/mac.html':'/deck.html'):req.url);
                if(!asset)bad(404);
                if(page)onPage?.();
                const gzip=asset.gzip&&acceptsGzip(req.headers['accept-encoding']);
                const data=gzip?asset.gzip:asset.data;
                res.writeHead(200,{...noCache,'Content-Type':asset.type+';charset=utf-8','Vary':'Accept-Encoding',
                    'Content-Length':data.length,...(gzip?{'Content-Encoding':'gzip'}:{})});
                res.end(data);return;
            }
            if(req.method!=='POST'||!/^\/api\/[a-z]+$/.test(req.url))bad(405);
            if(req.headers.origin!==base||req.headers['content-type']!=='application/json'||
                req.headers['x-mydesk']!=='1'||req.headers['sec-fetch-site']==='cross-site')bad(403);
            const maximum=!local&&req.url==='/api/board'?65536:2048;
            if(Number(req.headers['content-length'])>maximum)bad(413);
            const ip=req.socket.remoteAddress;
            if(rates.size>512)for(const [key,v] of rates)if(v.until<now())rates.delete(key);
            if(!rates.has(ip)&&rates.size>512)bad(429);
            if(!rates.has(ip)||rates.get(ip).until<now())rates.set(ip,{count:0,until:now()+10000});
            if(++rates.get(ip).count>120)bad(429);
            let size=0;const body=[];
            for await(const piece of req){size+=piece.length;if(size>maximum)bad(413);body.push(piece)}
            let obj;
            try{obj=JSON.parse(Buffer.concat(body).toString('utf8'))}catch{bad(400)}
            if(!obj||Array.isArray(obj)||typeof obj!=='object')bad(400);
            const data=await dispatch(req.url.slice(5),obj,req,res);
            reply(200,data);
        }catch(e){reply(e.status||500,{error:e.status||500})}
    };
}
const options={requestTimeout:8000,headersTimeout:6500,keepAliveTimeout:3500,maxHeaderSize:8192};
function limitConnections(server){
    server.maxConnections=48;
    server.setTimeout(12000,s=>s.destroy());
    return server;
}
function invite(address){
    const key=secret(),manual=secret().slice(0,12);
    const link=address+'/#'+key;
    const code=qr(0,'M');code.addData(link);code.make();
    return {key,manual,expires:now()+120000,svg:code.createSvgTag(5,20),stage:'waiting'};
}
async function createHost({dir,adapter,adminPort=47832,port=47831,addresses=interfaces,network=interfaceName,onExit=()=>{}}){
    const store=createStore(dir),adminKey=secret(),seen=new Map();
    const catalog=adapter.catalog;
    if(catalog)store.restoreSharing(catalog);
    let startup=catalog?store.getStartup():null;
    let startupState=startup?.invalid?'invalid':'idle';
    let panel='',lan=null,pair=null,pending=null,busy=false,closed=false,usage=false;
    // Short, read-only waits. Stop waiting on disconnect, timeout or a change to this invitation.
    const waiters=new Set();
    function wake(){for(const done of waiters)done()}
    function waitForChange(res,ms){
        if(res.destroyed)return;
        return new Promise(resolve=>{
            function done(){clearTimeout(timer);res.off('close',done);waiters.delete(done);resolve()}
            const timer=setTimeout(done,ms);
            waiters.add(done);res.once('close',done);
        });
    }
    function pageRequested(){
        if(pair?.stage==='waiting'){pair.stage='page';wake()}
    }
    function expire(){
        if(pair&&pair.expires<=now()){pair=null;wake()}
        if(pending&&pending.expires<=now()){pending=null;wake()}
    }
    function stop(){
        const old=lan;
        lan=null;pair=null;pending=null;seen.clear();usage=false;
        startupState='idle';
        wake();terminate(old?.server);
    }
    function available(address,adapterName){
        return addresses().includes(address)&&(!adapterName||network(address)===adapterName);
    }
    async function enable(address,automatic=false){
        const adapterName=automatic?startup.network:null;
        if(lan||closed||!available(address,adapterName))bad(400);
        busy=true;
        let server;
        try{
            const {key,cert,fingerprint}=identity(dir,address);
            server=limitConnections(https.createServer({...options,key,cert,minVersion:'TLSv1.2'},
                makeHandler(false,()=>lan?.url,mobile,pageRequested,catalog?(req=>store.find(cookie(req))?catalog:null):null)));
            const bound=await serve(server,address,port);
            if(port===0)port=bound;
            if(closed||!available(address,adapterName))bad(409);
            lan={server,address,adapterName,url:'https://'+address+':'+bound,fingerprint};
            usage=automatic&&startup.usage;
            startupState='idle';
            if(!automatic&&!store.list().length)pair=invite(lan.url);
        }catch(error){
            terminate(server);lan=null;usage=false;
            throw error;
        }finally{busy=false}
    }
    async function onLaunch(){
        if(!startup?.enabled||closed||busy)return;
        try{
            if(lan&&!available(lan.address,lan.adapterName))stop();
            const address=startupAddress(startup,addresses(),network);
            if(lan){
                if(address===lan.address)usage=startup.usage;
                return;
            }
            if(!address){startupState='waiting';return}
            await enable(address,true);
        }catch{startupState='failed'} // Keep the loopback manager available after a failed LAN bind.
    }
    function status(){
        expire();
        const choices=addresses===interfaces?networkChoices():addresses().map(address=>({address}));
        return {platform:adapter.name,addresses:choices.map(c=>c.address),names:choices.map(c=>c.name||''),
            url:lan?.url,fingerprint:lan?.fingerprint,usage,macApps:catalog?.options(),
            startup:startup?{enabled:startup.enabled,usage:startup.usage,state:startupState}:undefined,
            qr:pair?.svg,manual:pair?.manual,expires:pair?.expires,stage:pair?.stage,
            pending:pending?{kind:pending.kind,expires:pending.expires,approved:!!pending.approved}:null,archives:store.archives(),
            devices:store.list().map(d=>({...d,online:(seen.get(d.id)||0)>now()-9000}))};
    }
    function cookie(req){
        return /(?:^|;\s*)__Host-mydesk=([\w-]{43})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
    }
    async function mobile(op,b,req,res){
        expire();
        if(!lan||req.socket.localAddress!==lan.address)bad(403);
        if(op==='join'){
            if(!pair||!deviceKinds.includes(b.kind)||typeof b.key!=='string'||(b.key!==pair.key&&b.key!==pair.manual))bad(403);
            pair=null;
            pending={kind:b.kind,code:String(randomInt(100000,1000000)),expires:now()+120000,claim:secret(),attempts:0};
            wake();
            return {claim:pending.claim,code:pending.code};
        }
        if(op==='approval'){
            const ticket=pending;
            if(!ticket||ticket.claim!==b.claim)bad(410);
            if(!ticket.approved)await waitForChange(res,Math.min(4000,ticket.expires-now()));
            expire();
            if(pending!==ticket)bad(410);
            // Only a separate, explicit claim can set a cookie or create a registration.
            return {waiting:!ticket.approved};
        }
        if(op==='claim'){
            if(!pending||pending.claim!==b.claim)bad(410);
            if(!pending.approved)return {waiting:true};
            const token=secret();
            store.add(pending.kind,token,pending.restoreId);pending=null;wake();
            res.setHeader('Set-Cookie','__Host-mydesk='+token+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+lifetime/1000);
            return {waiting:false};
        }
        const device=store.find(cookie(req));
        if(pair&&op==='state'&&b.link===true&&['waiting','page'].includes(pair.stage)){
            pair.stage=device?'registered':'register';wake();
        }
        if(!device)bad(401);
        const {id,kind}=device;
        seen.set(id,now());
        if(op==='tools'){
            if(adapter.name!=='Windows'||!adapter.tools||Object.keys(b).length!==2||!toolRequest(b.op,b.args))bad(400);
            const result=await adapter.tools(b.op,b.args);
            if(!store.find(cookie(req)))bad(401);
            return result;
        }
        if(op==='state'){
            let snapshot;
            try{snapshot=await adapter.snapshot(usage,b.initial===true)}catch{snapshot=null}
            const current=store.find(cookie(req));
            if(!current)bad(401);
            if(!snapshot)bad(503);
            return {platform:adapter.name,kind,mode:current.mode,theme:current.theme,size:current.size,face:current.face,
                mac:catalog?{available:catalog.ids(),preferences:current.mac||{}}:undefined,
                favorites:current.favorites||[],boards:current.boards||{},revisions:current.revisions||{},usage,...snapshot,
                quotas:usage?snapshot.quotas:{}};
        }
        if(op==='macprefs'){
            if(!store.setMac(device,b,catalog))bad(400);
            return {ok:true};
        }
        if(op==='board'){
            const available=key=>{
                const [group,item,...extra]=key.split(':');
                if(extra.length||!item)return false;
                if(group==='app')return adapter.isApp(item);
                if(group==='widget')return model.widgets.includes(item);
                if(group!=='media'||!model.media.includes(item))return false;
                return ['quieter','louder'].includes(item)?adapter.accepts('volume',50):adapter.accepts(item);
            };
            if(!store.setBoard(device,b.mode,b.board,available,b.revision))bad(400);
            return {ok:true,revision:(b.revision??0)+1};
        }
        if(op==='favorites'){
            if(!store.setFavorites(device,b.ids,adapter.isApp,b.revision))bad(400);
            return {ok:true,revision:(b.revision??0)+1};
        }
        if(op==='layout'){
            if(!store.setLayout(device,b.mode,b.theme,b.size,b.face,b.revision))bad(400);
            return {ok:true,revision:(b.revision??0)+1};
        }
        if(op==='action'){
            if(Object.keys(b).some(k=>k!=='id'&&k!=='value')||typeof b.id!=='string'||b.id.length>40||!adapter.accepts(b.id,b.value))bad(400);
            let browser;
            if(catalog&&b.id==='quick-drive')browser=device.mac?.browser??(catalog.permits('chrome')?'chrome':'system');
            if(catalog&&b.id==='quick-calendar')browser=device.mac?.calendarBrowser??'system';
            if(browser&&!catalog.validBrowser(browser))bad(400);
            const ok=await adapter.perform(b.id,b.value,browser);
            return {ok};
        }
        if(op==='leave'){
            store.revoke(id);seen.delete(id);
            res.setHeader('Set-Cookie','__Host-mydesk=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0');
            return {ok:true};
        }
        bad(404);
    }
    async function control(op,b,req,res){
        if(req.headers.authorization!=='Bearer '+adminKey)bad(403);
        if(op==='status'){
            if(pair&&b.watch===pair.expires&&b.stage===pair.stage)await waitForChange(res,1200);
            return status();
        }
        if(busy)bad(409);
        expire();
        switch(op){
        case 'share':
            if(!store.share(b.ids,catalog))bad(400);
            break;
        case 'startup':{
            if(!startup||typeof b.enabled!=='boolean'||typeof b.usage!=='boolean'||(!b.enabled&&b.usage))bad(400);
            const pref={version:1,enabled:b.enabled,usage:b.usage};
            if(b.enabled){
                if(startup.enabled){
                    pref.network=startup.network;pref.address=startup.address;
                }else{
                    const address=lan?.address??b.address;
                    if(!addresses().includes(address))bad(400);
                    pref.network=network(address);pref.address=address;
                }
            }
            if(!store.setStartup(pref))bad(400);
            startup=pref;
            if(!pref.enabled||startupState==='invalid')startupState='idle';
            break;
        }
        case 'enable':await enable(b.address);break;
        case 'invite':
            if(!lan||store.list().length>=12)bad(409);
            pending=null;pair=invite(lan.url);break;
        case 'cancel':pending=null;pair=null;break;
        case 'approve':
            if(!pending||pending.approved)bad(410);
            if(pending.code!==b.code){if(++pending.attempts>=5){pending=null;wake()}bad(403)}
            if(b.restoreId!==undefined){
                if(!store.archived(b.restoreId,pending.kind))bad(409);
                pending.restoreId=b.restoreId;
            }
            pending.approved=true;break;
        case 'revoke':
            if(pending?.approved&&pending.restoreId===b.id)bad(409);
            store.revoke(b.id);seen.delete(b.id);break;
        case 'usage':if(!lan||typeof b.enabled!=='boolean')bad(400);usage=b.enabled;break;
        case 'stop':stop();break;
        case 'exit':setTimeout(()=>{close();onExit()},120);return {exiting:true};
        default:bad(404);
        }
        if(['invite','cancel','approve'].includes(op))wake();
        return status();
    }
    const admin=limitConnections(http.createServer(options,makeHandler(true,()=>panel,control)));
    const bound=await serve(admin,'127.0.0.1',adminPort);
    panel='http://127.0.0.1:'+bound;
    await onLaunch();
    const networkTimer=setInterval(()=>{
        if(lan&&!available(lan.address,lan.adapterName))stop();
        if(!lan&&startupState==='waiting')void onLaunch();
        expire();
    },3000);
    networkTimer.unref();
    function close(){if(closed)return;closed=true;clearInterval(networkTimer);stop();terminate(admin);adapter.close()}
    return {managerURL:panel+'/#'+adminKey,onLaunch,close};
}
module.exports={createHost,loadAssets};
