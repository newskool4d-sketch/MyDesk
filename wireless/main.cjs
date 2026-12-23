'use strict';
const path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const {execFile}=require('node:child_process');
const {createHost}=require('./server.cjs');
const {createAdapter}=require('./adapter.cjs');
const win=process.platform==='win32';
const dir=path.join(win?process.env.LOCALAPPDATA:path.join(os.homedir(),'Library','Application Support'),'MyDesk','Wireless');
const signal=path.join(dir,'show');
async function main(){
    const adapter=createAdapter();
    let host;
    try{
        host=await createHost({dir,adapter,onExit:()=>process.exit(0)});
    }catch(e){
        if(e.code!=='EADDRINUSE')throw e;
        // Request the existing process to open its own management screen.
        fs.writeFileSync(signal,'1',{flag:'a',mode:0o600});
        return;
    }
    function show(){
        const app=win?path.join(process.env.SystemRoot,'System32','rundll32.exe'):'/usr/bin/open';
        const args=win?['url.dll,FileProtocolHandler',host.managerURL]:[host.managerURL];
        execFile(app,args,{windowsHide:true,cwd:win?path.dirname(app):os.homedir()},err=>{
            if(err)console.error('기본 브라우저에서 MyDesk를 열 수 없습니다.');
        });
    }
    fs.watchFile(signal,{interval:900,persistent:false},async(a,b)=>{
        if(a.size>b.size){await host.onLaunch();show()}
    });
    for(const signalName of ['SIGINT','SIGTERM'])process.on(signalName,()=>{host.close();process.exit(0)});
    show();
}
main().catch(()=>{console.error('MyDesk 무선 연결 도구를 열지 못했습니다. 패키지와 포트, 사용자 폴더를 확인하세요.');process.exitCode=1});
