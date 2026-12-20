'use strict';
// Opt-in Claude Code statusLine for macOS. Never store the source event.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
async function main(){
    let raw='';process.stdin.setEncoding('utf8');
    for await(const s of process.stdin){if(raw.length+s.length>1024*1024)return;raw+=s}
    const input=JSON.parse(raw),updated=Math.floor(Date.now()/1000),snapshot={updated},labels=[];
    for(const [field,prefix,name] of [['five_hour','short','5h'],['seven_day','week','7d']]){
        const entry=input.rate_limits?.[field];
        if(!entry||!Number.isFinite(entry.used_percentage)||entry.used_percentage<0||entry.used_percentage>100)continue;
        if(!(prefix==='short'&&entry.resets_at===null)&&(!Number.isSafeInteger(entry.resets_at)||entry.resets_at<=updated))continue;
        snapshot[prefix+'Used']=entry.used_percentage;snapshot[prefix+'Reset']=entry.resets_at;
        labels.push(name+' '+Math.round(100-entry.used_percentage)+'%');
    }
    if(!labels.length)return;
    const dir=path.join(os.homedir(),'Library','Application Support','MyDesk');
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    const target=path.join(dir,'claude-limits.json'),temp=target+'.'+crypto.randomUUID()+'.tmp';
    fs.writeFileSync(temp,JSON.stringify(snapshot),{mode:0o600,flag:'wx'});
    try{fs.renameSync(temp,target)}finally{fs.rmSync(temp,{force:true})}
    process.stdout.write(labels.join(' · '));
}
main().catch(()=>{process.exitCode=1});
