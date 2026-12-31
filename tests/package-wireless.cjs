'use strict';
// Smoke test the packaged Windows server, dependencies and actual .NET read-only bridge.
// Isolated registration on 127.0.0.1. Never enables sharing or sends an app command.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {request}=require('node:https');
const root=path.resolve(__dirname,'..',process.argv[2]||'obj/MyDesk');
const {createHost}=require(path.join(root,'wireless/server.cjs'));
const {createAdapter}=require(path.join(root,'wireless/adapter.cjs'));
const {identity}=require(path.join(root,'wireless/store.cjs'));
const ip='127.0.0.1';
async function run(){
    fs.mkdirSync(path.join(__dirname,'..','test-output'),{recursive:true});
    const dir=fs.mkdtempSync(path.join(__dirname,'..','test-output','wireless-smoke-'));
    const adapter=createAdapter('win32');
    let host;
    try{
        host=await createHost({dir,adapter,adminPort:0,port:0,addresses:()=>[ip]});
        const local=new URL(host.managerURL);
        assert.equal(local.hostname,ip);
        const headers={'Content-Type':'application/json','X-MyDesk':'1'};
        async function admin(op,body){
            const r=await fetch(local.origin+'/api/'+op,{method:'POST',redirect:'error',
                headers:{...headers,Origin:local.origin,Authorization:'Bearer '+local.hash.slice(1)},
                body:JSON.stringify(body)});
            assert.equal(r.status,200,op);
            return r.json();
        }
        const start=await admin('enable',{address:ip});
        assert.equal(new URL(start.url).hostname,ip);
        const ca=identity(dir,ip).cert;
        let cookie='';
        function mobile(route,body){
            return new Promise((resolve,reject)=>{
                const req=request(start.url+'/'+route,{method:body?'POST':'GET',ca,
                    headers:{...headers,Origin:start.url,Cookie:cookie}},res=>{
                    let raw='';
                    res.setEncoding('utf8');
                    res.on('data',v=>raw+=v);
                    res.on('error',reject);
                    res.on('end',()=>{
                        try{
                            if(res.headers['set-cookie'])cookie=res.headers['set-cookie'][0].split(';')[0];
                            assert.equal(res.statusCode,200,route);
                            resolve(body?JSON.parse(raw):raw);
                        }catch(e){reject(e)}
                    });
                });
                req.on('error',reject);
                req.end(body?JSON.stringify(body):undefined);
            });
        }
        for(const file of ['','client.js','client.css','deck.js','tools.js','tools.css','board-model.js','boards.js','favorites.js']){
            assert.ok((await mobile(file)).length>100,file);
        }
        const join=await mobile('api/join',{kind:'iphone',key:start.manual});
        await admin('approve',{code:join.code});
        assert.equal((await mobile('api/claim',{claim:join.claim})).waiting,false);
        const view=await mobile('api/state',{initial:true});
        assert.equal(view.sampling,true);
        assert.equal(view.sound,null);
        const state=await mobile('api/state',{});
        assert.equal(state.platform,'Windows');
        assert.ok(state.stats&&Array.isArray(state.stats.running));
        const catalog=await mobile('api/tools',{op:'catalog',args:{}});
        assert.ok(catalog.ok&&typeof catalog.data.enabled==='boolean');
        if(!catalog.data.enabled)assert.deepEqual(catalog.data,{enabled:false});
        assert.ok((await mobile('api/leave',{})).ok);
        console.log('PASS packaged assets, private loopback approval, Windows snapshot, tools catalog and leave');
    }finally{
        host?.close();adapter.close();
        for(const f of ['devices.json','tls-127.0.0.1.json'])fs.rmSync(path.join(dir,f),{force:true});
        fs.rmdirSync(dir);
    }
}
run().catch(e=>{console.error(e.name,e.message.slice(0,150));process.exitCode=1});
