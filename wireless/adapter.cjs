'use strict';
const os=require('node:os'),fs=require('node:fs'),path=require('node:path');
const {execFile,spawn}=require('node:child_process');
const {promisify}=require('node:util');
const {createInterface}=require('node:readline');
const {macQuota,publicQuota}=require('./quota.cjs');
const {localId}=require('../ui/board-model.js');

const apps={
    codex:'Codex',antigravity:'Antigravity',claude:'Claude',chatgpt:'ChatGPT',
    obsidian:'Obsidian',browser:'Safari',explorer:'Finder',note:'Notes',
    calc:'Calculator',taskmgr:'Activity Monitor',excel:'Microsoft Excel',ppt:'Microsoft PowerPoint',
    calendar:'Calendar',settings:'System Settings',clock:'Clock',hwp:'Hancom Office Hanword'
};
const windowsNames={ppt:['powerpnt'],note:['notepad'],calc:['calculatorapp','calculator'],antigravity:['antigravity','antigravity ide']};
const providers=['codex','claude','antigravity'];
const media=['mute','volume','prev','play','next'];
const exec=async(exe,args)=> (await promisify(execFile)(exe,args,{timeout:3500,windowsHide:true,maxBuffer:1024*512})).stdout.trim();

function winPipe(exe,timeout){
    let proc,queue=[];
    function reset(child){
        if(child!==proc)return;
        proc=null;
        if(child&&!child.killed)child.kill();
        for(const task of queue.splice(0)){clearTimeout(task.timer);task.reject(Error('Bridge closed'))}
    }
    function send(line){
        if(!proc){
            const child=spawn(exe,['--wireless-bridge'],{cwd:path.dirname(exe),stdio:['pipe','pipe','ignore'],windowsHide:true});
            proc=child;
            child.once('exit',()=>reset(child));child.once('error',()=>reset(child));
            child.stdin.on('error',()=>reset(child));
            const reader=createInterface({input:child.stdout,crlfDelay:Infinity});
            reader.on('line',data=>{
                if(proc!==child||!queue.length)return;
                const item=queue.shift();clearTimeout(item.timer);
                try{item.resolve(JSON.parse(data))}catch(e){item.reject(e)}
            });
        }
        if(queue.length>=8)return Promise.reject(Error('Bridge busy'));
        return new Promise((resolve,reject)=>{
            const child=proc;
            queue.push({resolve,reject,timer:setTimeout(()=>reset(child),timeout)});
            child.stdin.write(line+'\n');
        });
    }
    return {send,close:()=>reset(proc)};
}
function macHost(run=exec,catalog){
    let prev;
    const script=source=>run('/usr/bin/osascript',['-e',source]);
    return {
        catalog,
        async sample(){
            const cpus=os.cpus();
            let total=0,idle=0;
            for(const {times} of cpus){idle+=times.idle;total+=Object.values(times).reduce((a,b)=>a+b,0)}
            const cpu=prev&&total>prev.total?Math.round(100*(1-(idle-prev.idle)/(total-prev.total))):null;
            prev={idle,total};
            const totalGB=os.totalmem()/2**30,usedGB=totalGB-os.freemem()/2**30;
            const [ps,volume]=await Promise.all([
                run('/bin/ps',['-axo','comm=']).catch(()=>''),
                script('set s to get volume settings\nreturn (output volume of s as text) & "," & (output muted of s as text)').catch(()=>'')
            ]);
            const names=new Set(ps.split('\n').map(line=>path.posix.basename(line.trim()).toLowerCase()));
            const running=catalog?catalog.running(names):Object.keys(apps).filter(key=>names.has(apps[key].toLowerCase()));
            const m=/^(\d{1,3}),(true|false)$/i.exec(volume);
            return {stats:{cpu,ram:Math.round(100*usedGB/totalGB),usedGB,totalGB,running},
                sound:m?{volume:Number(m[1]),muted:m[2].toLowerCase()==='true'}:null};
        },
        async perform(id,value,browser){
            if(catalog&&catalog.permits(id)){
                const args=catalog.args(id,browser);
                if(!args||value!==undefined)return false;
                await run('/usr/bin/open',args);
            }
            else if(!catalog&&Object.hasOwn(apps,id))await run('/usr/bin/open',['-a',apps[id]]);
            else if(id==='volume'&&Number.isInteger(value)&&value>=0&&value<=100)await script('set volume output volume '+value);
            else if(id==='mute')await script('set volume output muted (not (output muted of (get volume settings)))');
            else return false;
            return true;
        },
        quota:macQuota,close(){}
    };
}
function windowsHost(exe){
    // Don't queue a user's first tap behind a cold process/GPU/audio sample.
    const bridge=winPipe(exe,7000),commands=winPipe(exe,7000);
    const tools=winPipe(exe,8000);
    const quotaPipes=Object.fromEntries(providers.map(name=>[name,winPipe(exe,45000)]));
    return {
        async sample(){
            const {stats,sound,buttons}=await bridge.send('sample');
            const names=new Set(stats.running);
            stats.running=Object.keys(apps).filter(k=>(windowsNames[k]||[k]).some(n=>names.has(n)));
            return {stats,sound,buttons};
        },
        async perform(id,value){return !!(await commands.send(id+(id==='volume'?' '+value:''))).ok},
        tools:(op,args)=>tools.send('tools '+JSON.stringify({op,args})),
        quota:id=>quotaPipes[id].send('usage '+id),
        close(){for(const pipe of [bridge,commands,tools,...Object.values(quotaPipes)])pipe.close()}
    };
}
function createAdapter(platform=process.platform,backend){
    const mac=platform==='darwin';
    if(!mac&&platform!=='win32')throw Error('Unsupported host');
    const packaged=path.resolve(__dirname,'..','MyDesk.exe');
    const exe=fs.existsSync(packaged)?packaged:path.resolve(__dirname,'..','obj','MyDesk','MyDesk.exe');
    const host=backend||(mac?macHost(exec,require('./mac-apps.cjs').createMacCatalog()):windowsHost(exe));
    const catalog=mac?host.catalog:undefined;
    const controls=mac?['volume','mute']:media;
    const shared=new Set();
    const accepts=(id,value)=>typeof id==='string'&&(id==='volume'?Number.isInteger(value)&&value>=0&&value<=100:
        ((catalog?catalog.permits(id):Object.hasOwn(apps,id))||controls.includes(id)||!mac&&localId(id)&&shared.has(id))&&value===undefined);
    const results={},next={},pending=new Set();
    let sample,reading,expires=0,lastAction=0;
    // Share one in-flight read across devices. The cache lifetime starts at completion.
    function readSample(){
        if(reading)return reading;
        if(sample&&expires>Date.now())return sample;
        const started=lastAction;
        reading=Promise.resolve().then(()=>host.sample()).then(result=>{
            if(started===lastAction){sample=result;expires=Date.now()+1300}
            return result;
        }).finally(()=>{reading=null});
        return reading;
    }
    return {
        name:mac?'macOS':'Windows',accepts,catalog,isApp:id=>typeof id==='string'&&Object.hasOwn(apps,id),
        tools:!mac&&host.tools?((op,args)=>host.tools(op,args)):null,
        async perform(id,value,browser){
            if(!accepts(id,value))return false;
            if(Date.now()-lastAction<120)throw Object.assign(Error('Another action just started'),{status:409});
            lastAction=Date.now();
            try{return await host.perform(id,value,browser)}catch{return false}finally{expires=0}
        },
        async snapshot(usage,initial=false){
            // Serve the authorized layout immediately. A normal state request follows this one.
            if(initial&&(!sample||expires<=Date.now())){
                return {sampling:true,stats:{cpu:null,ram:null,gpu:null,usedGB:null,totalGB:null,running:[]},
                    sound:null,quotas:{},controls,buttons:[]};
            }
            if(usage)for(const id of providers){
                if(pending.has(id)||next[id]>Date.now())continue;
                pending.add(id);
                Promise.resolve().then(()=>host.quota(id)).then(raw=>{results[id]=publicQuota(raw,undefined,id)})
                    .catch(()=>{results[id]=[]}).finally(()=>{pending.delete(id);next[id]=Date.now()+(id==='claude'?120000:60000)});
            }
            const {stats,sound,buttons}=await readSample();
            const published=mac?[]:(buttons||[]).filter(b=>typeof b.id==='string'&&localId(b.id)&&
                typeof b.label==='string'&&['exe','folder','site','key'].includes(b.kind))
                .map(({id,kind,label})=>({id,kind,label}));
            shared.clear();
            for(const b of published)shared.add(b.id);
            const numeric=n=>Number.isFinite(n)?n:null;
            return {stats:{cpu:numeric(stats.cpu),ram:numeric(stats.ram),gpu:numeric(stats.gpu),usedGB:numeric(stats.usedGB),
                totalGB:numeric(stats.totalGB),running:stats.running.filter(k=>catalog?catalog.isApp(k):Object.hasOwn(apps,k))},
                sound:sound?{volume:numeric(sound.volume),muted:!!sound.muted}:null,
                quotas:usage?{...results}:{},controls,buttons:published};
        },
        close(){host.close()}
    };
}
module.exports={createAdapter,macHost,windowsHost};
