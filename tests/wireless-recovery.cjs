'use strict';
// Loopback only. Real approval flow, two tabs sharing one test registration, no host commands.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHost}=require('../wireless/server.cjs');
const {createAdapter}=require('../wireless/adapter.cjs');
const {createStore,secret}=require('../wireless/store.cjs');
const {chromium}=require(process.env.MYDESK_PLAYWRIGHT||'playwright');
const loop='127.0.0.1';
async function run(){
    const root=path.resolve(__dirname,'../test-output');
    fs.mkdirSync(root,{recursive:true});
    const dir=fs.mkdtempSync(path.join(root,'wireless-recovery-'));
    let host,browser;
    try{
        const file=path.join(dir,'devices.json'),store=createStore(dir);
        const old=store.add('phone',secret());
        old.until=Date.now()-1000;old.mode='B';old.favorites=['calc','note'];
        fs.writeFileSync(file,JSON.stringify([old]));
        const calls=[];
        const adapter=createAdapter('win32',{
            async sample(){return {stats:{running:[]},sound:{volume:41,muted:false}}},
            async perform(id,value){calls.push([id,value]);return true},close(){}
        });
        host=await createHost({dir,adapter,addresses:()=>[loop],adminPort:0,port:0});
        browser=await chromium.launch({headless:true});
        const panel=await browser.newPage();
        panel.setDefaultTimeout(10000);
        await panel.goto(host.managerURL);
        await panel.locator('#enable').click();
        await panel.locator('#qr svg').waitFor();
        assert.equal(await panel.locator('#archives .device').count(),1);
        const url=await panel.locator('#url').textContent();
        const context=await browser.newContext({ignoreHTTPSErrors:true,hasTouch:true,viewport:{width:428,height:926}});
        context.setDefaultTimeout(10000);
        const first=await context.newPage();
        await first.goto(url);
        await first.locator('[data-kind=phone]').tap();
        await first.locator('#key').fill(await panel.locator('#manual').textContent());
        await first.locator('#join').tap();
        await first.locator('#code').waitFor();
        await panel.locator('#restore').selectOption(old.id);
        await panel.locator('#pin').fill(await first.locator('#code').textContent());
        panel.once('dialog',d=>d.accept());
        await panel.locator('#confirm button').click();
        await first.locator('#app[data-mode=B]').waitFor();
        await first.locator('#keys [data-id=calc]').waitFor();
        let attempts=0;
        await first.route('**/api/action',route=>{
            attempts++;
            return route.fulfill({status:409,json:{error:409}});
        });
        await first.locator('#keys [data-id=calc]').tap();
        await first.locator('#toast').filter({hasText:'다른 요청을 처리 중'}).waitFor();
        const second=await context.newPage();
        await second.goto(url);await second.locator('#app[data-mode=B]').waitFor();
        for(const [page,name] of [[first,'First edit'],[second,'Second edit']]){
            await page.locator('#settings').tap();
            await page.locator('[data-edit-screen]').tap();
            await page.locator('#bdName').fill(name);
        }
        await first.locator('[data-op=save]').tap();
        await first.locator('.bdEditor').waitFor({state:'detached'});
        await second.evaluate(()=>poll());
        await second.locator('[data-op=save]').tap();
        await second.locator('.bdEditor [role=status]').filter({hasText:'초안 유지'}).waitFor();
        assert.equal(await second.locator('#bdName').inputValue(),'Second edit');
        assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).find(d=>d.id!==old.id).boards.B.pages[0].name,'First edit');
        assert.equal(attempts,1);
        assert.deepEqual(calls,[]);
        console.log('PASS PC restore, busy feedback without replay, stale second tab rejected, unsaved draft retained');
    }finally{
        await browser?.close();host?.close();
        for(const f of ['devices.json','tls-127.0.0.1.json'])fs.rmSync(path.join(dir,f),{force:true});
        fs.rmdirSync(dir);
    }
}
run().catch(e=>{console.error(e.message.split('Call log:')[0],e.stack.split('\n').filter(l=>l.includes('wireless-recovery.cjs')).slice(-2));process.exitCode=1});
