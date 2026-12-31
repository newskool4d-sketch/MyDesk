'use strict';
// Real loopback registration and dispatch, with no Windows bridge or host actions.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),https=require('node:https');
const {createHost}=require('../wireless/server.cjs');
const {createAdapter}=require('../wireless/adapter.cjs');
const {identity}=require('../wireless/store.cjs');
const loop='127.0.0.1';
const id='abcdef0123456789'.repeat(2),phrase='fedcba9876543210'.repeat(2);

async function fixture(t,platform){
    const root=path.resolve(__dirname,'../test-output');
    fs.mkdirSync(root,{recursive:true});
    const dir=fs.mkdtempSync(path.join(root,'tools-wireless-'));
    const calls=[];
    let host;
    t.after(()=>{
        host?.close();
        for(const file of ['devices.json','tls-127.0.0.1.json'])fs.rmSync(path.join(dir,file),{force:true});
        fs.rmdirSync(dir);
    });
    const adapter=createAdapter(platform,{
        async tools(op,args){
            calls.push({op,args});
            return {ok:true,data:{result:op}};
        },
        close(){}
    });
    host=await createHost({dir,adapter,adminPort:0,port:0,addresses:()=>[loop]});
    const local=new URL(host.managerURL);
    assert.equal(local.hostname,loop);
    const headers={'Content-Type':'application/json','X-MyDesk':'1'};
    async function admin(op,body){
        const response=await fetch(local.origin+'/api/'+op,{
            method:'POST',headers:{...headers,Origin:local.origin,Authorization:'Bearer '+local.hash.slice(1)},
            body:JSON.stringify(body),redirect:'error'
        });
        assert.equal(response.status,200,op);
        return response.json();
    }
    const start=await admin('enable',{address:loop});
    assert.equal(new URL(start.url).hostname,loop);
    const ca=identity(dir,loop).cert;
    let cookie='';
    function post(op,body){
        return new Promise((resolve,reject)=>{
            const req=https.request(start.url+'/api/'+op,{
                method:'POST',ca,headers:{...headers,Origin:start.url,Cookie:cookie}
            },res=>{
                let raw='';
                res.setEncoding('utf8');
                res.on('data',chunk=>raw+=chunk);
                res.on('error',reject);
                res.on('end',()=>{
                    try{
                        if(res.headers['set-cookie'])cookie=res.headers['set-cookie'][0].split(';')[0];
                        resolve({status:res.statusCode,body:JSON.parse(raw)});
                    }catch(e){reject(e)}
                });
            });
            req.on('error',reject);
            req.end(JSON.stringify(body));
        });
    }
    const tools=(op,args)=>post('tools',{op,args});
    assert.equal((await tools('windows',{})).status,401);
    const join=await post('join',{kind:'iphone',key:start.manual});
    assert.equal(join.status,200);
    await admin('approve',{code:join.body.code});
    assert.equal((await post('claim',{claim:join.body.claim})).status,200);
    assert.ok(cookie);
    assert.deepEqual(calls,[]);
    return {calls,tools,post};
}

const allowed=[
    ['windows',{}],['ai',{}],['catalog',{}],['window',{id,action:'left'}],
    ['number',{id,key:'5'}],['insert',{id,phrase}],['run',{id}]
];
test('QR tools forward only supported Windows operations and exact argument shapes',async t=>{
    const {calls,tools,post}=await fixture(t,'win32');
    for(const [op,args] of allowed){
        const r=await tools(op,args);
        assert.equal(r.status,200,op);
        assert.deepEqual(r.body,{ok:true,data:{result:op}});
    }
    const expected=allowed.map(([op,args])=>({op,args}));
    assert.deepEqual(calls,expected);
    for(const [op,args] of [
        ['catalog',{enabled:true}],['windows',{id}],['ai',{text:'sample'}],
        ['window',{id,action:'invalid'}],['window',{id:id.toUpperCase(),action:'left'}],
        ['number',{id,key:'A'}],['number',{id,key:'55'}],['number',{id,key:'5',text:'sample'}],
        ['insert',{id,text:'sample'}],['insert',{id,phrase,text:'sample'}],
        ['insert',{id,phrase:phrase.slice(1)}],['run',{id:id.slice(1)}],['run',{id,steps:[]}],
        ['enable',{enabled:true}],['savePhrase',{id:phrase,text:'sample'}],['deletePhrase',{id:phrase}],
        ['saveSet',{id,steps:[]}],['deleteSet',{id}]
    ]){
        assert.equal((await tools(op,args)).status,400,op+' '+JSON.stringify(Object.keys(args)));
    }
    assert.equal((await post('leave',{})).status,200);
    assert.equal((await tools('run',{id})).status,401);
    assert.deepEqual(calls,expected,'rejected requests must never reach the host');
});
test('QR Windows tools never reach the macOS host',async t=>{
    const {tools,calls}=await fixture(t,'darwin');
    for(const [op,args] of allowed){
        const response=await tools(op,args);
        assert.ok(response.status>=400&&response.status<500,op+' must be unavailable on macOS');
    }
    assert.deepEqual(calls,[]);
});
