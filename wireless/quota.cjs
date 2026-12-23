'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFile,spawn}=require('node:child_process');
const {promisify}=require('node:util');
const seconds=()=>Math.floor(Date.now()/1000);
const valid=n=>Number.isFinite(n)&&n>=0&&n<=100;

// The LAN sees numbers and fixed labels only, never a CLI response, conversation or account.
function publicQuota(raw,now=seconds(),provider){
    if(!Number.isSafeInteger(raw?.updated)||raw.updated<=0||raw.updated>now+15)return [];
    const output=[];
    function add(label,left,reset){
        if(!valid(left)||!(reset===null||(Number.isSafeInteger(reset)&&reset>now)))return;
        if(reset===null&&now-raw.updated>=300)return;
        const row={label,left:Math.round(left*10)/10,reset,at:raw.updated};
        const existing=output.findIndex(r=>r.label===label);
        if(existing<0)output.push(row);
        else if(row.left<output[existing].left)output[existing]=row;
    }
    for(const k of ['short','week']){
        const reset=raw[k+'Reset'],isClaude=provider==='claude'&&k==='short';
        if(reset||isClaude&&reset===null)add(k==='week'?'주간':isClaude?'5시간':'단기',raw[k+'Left'],reset);
    }
    if(Array.isArray(raw.quotas))for(const item of raw.quotas){
        if(!['rolling','weekly'].includes(item?.period)||!['gemini','claude-gpt'].includes(item.group))continue;
        add((item.group==='gemini'?'Gemini':'Claude/GPT')+(item.period==='weekly'?' 주간':' 단기'),item.remaining,item.reset);
    }
    return output;
}
function parseCodex(result,now=seconds()){
    const quota={updated:now};
    for(const bucket of [result?.rateLimitsByLimitId?.codex,result?.rateLimits]){
        if(!bucket||(bucket.limitId!=null&&bucket.limitId!=='codex'))continue;
        for(const w of [bucket.primary,bucket.secondary]){
            const n=w?.windowDurationMins;
            if(!Number.isInteger(n)||n<1||n>10080||!valid(w.usedPercent)||!Number.isInteger(w.resetsAt)||w.resetsAt<=now)continue;
            const key=n===10080?'week':'short';
            if(quota[key+'Left']==null){quota[key+'Left']=100-w.usedPercent;quota[key+'Reset']=w.resetsAt}
        }
    }
    return quota;
}
function parseAgy(raw,now=seconds()){
    const quotas=[];
    if(raw?.success===false||raw?.command?.success===false)return {};
    for(const group of raw?.command?.data?.groups||[])for(const row of group?.buckets||[]){
        if(!row||row.disabled||row.enabled===false||!Number.isFinite(row.remaining_fraction))continue;
        const match=/^(gemini|3p|claude-gpt)-(rolling|5h|five-hour|weekly|7d)$/.exec(String(row.id).replaceAll('_','-').toLowerCase());
        if(!match)continue;
        const period=['weekly','7d'].includes(match[2])?'weekly':'rolling';
        if(row.window!=null&&![period,period==='weekly'?'7d':'5h'].includes(row.window))continue;
        let reset=null;
        if(row.reset_time!=null){
            if(!/(Z|[+-]\d\d:\d\d)$/.test(row.reset_time))continue;
            reset=Math.floor(Date.parse(row.reset_time)/1000);
        }else if(row.reset_in_seconds!=null){
            if(!Number.isSafeInteger(row.reset_in_seconds)||row.reset_in_seconds>691200)continue;
            reset=now+row.reset_in_seconds;
        }
        quotas.push({group:match[1]==='gemini'?'gemini':'claude-gpt',period,remaining:100*row.remaining_fraction,reset});
    }
    return {updated:now,quotas};
}
function queryCodex(exe){
    return new Promise((resolve,reject)=>{
        const child=spawn(exe,['app-server','--listen','stdio://'],{cwd:os.homedir(),stdio:['pipe','pipe','ignore']});
        let buf='',size=0,stage=1,ended=false;
        const timeout=setTimeout(()=>finish(null),12000);
        function finish(data){
            if(ended)return;
            ended=true;clearTimeout(timeout);child.kill();
            if(data)resolve(parseCodex(data));else reject(Error('No limit data'));
        }
        child.once('error',()=>finish(null));child.once('close',()=>finish(null));
        child.stdin.on('error',()=>finish(null));
        const send=m=>child.stdin.write(JSON.stringify(m)+'\n');
        child.stdout.setEncoding('utf8');
        child.stdout.on('data',chunk=>{
            size+=chunk.length;if(size>1024*1024)return finish(null);
            buf+=chunk;
            while(!ended&&buf.includes('\n')){
                const cut=buf.indexOf('\n');let m;
                try{m=JSON.parse(buf.slice(0,cut))}catch{return finish(null)}
                buf=buf.slice(cut+1);
                if(m?.id!==stage||m.method)continue;
                if(!m.result||m.error)return finish(null);
                if(stage===2)return finish(m.result);
                stage=2;
                send({method:'initialized',params:{}});
                send({id:2,method:'account/rateLimits/read'});
            }
        });
        send({id:1,method:'initialize',params:{clientInfo:{name:'mydesk',title:'MyDesk',version:'0.4.2'}}});
    });
}
async function macClaudeQuota(home){
    const base=path.join(home,'Library','Application Support');
    let best={};
    // Keep an existing Claude Code status line. Use one complete, valid capture at a time.
    for(const [folder,name] of [['MyDesk','claude-limits.json'],['SPECTRA','claude-usage.json']]){
        const file=path.join(base,folder,name);
        let record;
        try{
            const info=await fs.promises.lstat(file);
            if(!info.isFile()||info.size>(folder==='SPECTRA'?32768:4096))continue;
            record=JSON.parse(await fs.promises.readFile(file,'utf8'));
        }catch{continue}
        if(!record)continue;
        const spectra=folder==='SPECTRA';
        const data={updated:spectra?record.captured_at:record.updated};
        for(const [key,window] of [['short','five_hour'],['week','seven_day']]){
            const used=spectra?record[window]?.used_percentage:record[key+'Used'];
            if(!valid(used))continue;
            data[key+'Left']=100-used;
            data[key+'Reset']=spectra?record[window]?.resets_at:record[key+'Reset'];
        }
        if(data.updated>(best.updated||0)&&publicQuota(data,seconds(),'claude').length)best=data;
    }
    return best;
}
async function macQuota(id){
    const home=os.homedir();
    if(id==='claude')return macClaudeQuota(home);
    const paths=id==='codex'?['/Applications/Codex.app/Contents/Resources/codex',
        '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
        '/opt/homebrew/bin/codex','/usr/local/bin/codex']:
        [path.join(home,'.local','bin','agy'),path.join(home,'.agy','bin','agy'),'/opt/homebrew/bin/agy','/usr/local/bin/agy'];
    const exe=paths.find(p=>fs.existsSync(p));if(!exe)return {};
    if(id==='codex')return queryCodex(exe);
    if(id!=='antigravity')return {};
    const run=async args=>(await promisify(execFile)(exe,args,{timeout:22000,maxBuffer:1024*1024})).stdout;
    const v=/^v?(\d+)\.(\d+)\.(\d+)$/.exec((await run(['--version'])).trim());
    if(!v||!(+v[1]>1||(+v[1]===1&&(+v[2]>5||(+v[2]===5&&+v[3]>=22)))))return {};
    return parseAgy(JSON.parse(await run(['usage','--json'])));
}
module.exports={macQuota,publicQuota,parseAgy,parseCodex};
