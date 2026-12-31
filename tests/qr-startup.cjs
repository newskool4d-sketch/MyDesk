'use strict';
// Local HTTPS only. Open the actual link passed to the test host's QR encoder.
// No personal settings, LAN addresses, app commands or mobile hardware are used.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pw=require(process.env.MYDESK_PLAYWRIGHT||'playwright');
const engine=process.argv[2]||'chromium',root=path.resolve(__dirname,'..',process.argv[3]||'.');
const {createHost}=require(path.join(root,'wireless/server.cjs'));
const {createAdapter}=require(path.join(root,'wireless/adapter.cjs'));
const qr=require(path.join(root,'wireless/node_modules/qrcode-generator'));
const loop='127.0.0.1';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function run(){
    const out=path.resolve(__dirname,'../test-output');
    fs.mkdirSync(out,{recursive:true});
    const dir=fs.mkdtempSync(path.join(out,'qr-startup-'));
    let host,browser,samples=0,ready=false;
    try{
        const adapter=createAdapter('win32',{
            async sample(){
                samples++;
                if(samples===1)await sleep(2500);
                ready=true;
                return {stats:{ram:57,cpu:31,running:['calc']},sound:{volume:47,muted:false}};
            },close(){}
        });
        host=await createHost({dir,adapter,adminPort:0,port:0,addresses:()=>[loop]});
        browser=await pw[engine].launch({headless:true});
        const panel=await browser.newPage();
        const page=await browser.newPage({...pw.devices['iPhone 13'],ignoreHTTPSErrors:true});
        const errors=[],assets=[];
        for(const p of [panel,page]){
            p.setDefaultTimeout(11000);
            p.on('pageerror',()=>errors.push('script error'));
        }
        await panel.goto(host.managerURL);
        const encode=qr.stringToBytes;
        let entry;
        try{
            qr.stringToBytes=value=>{
                if(typeof value==='string'&&value.startsWith('https://'+loop+':'))entry=value;
                return encode(value);
            };
            await panel.locator('#enable').click();
            await panel.locator('#qr svg').waitFor();
        }finally{qr.stringToBytes=encode}
        const url=await panel.locator('#url').textContent();
        assert.equal(new URL(url).hostname,loop);
        assert.ok(entry?.startsWith(url+'/#')&&/^#[\w-]{43}$/.test(new URL(entry).hash),'expected local QR link');
        let joinedAt,approvedAt,issuedAt,claimCount=0;
        panel.on('response',r=>{if(r.url().endsWith('/api/approve')&&r.ok())approvedAt=Date.now()});
        page.on('response',r=>{
            if(!r.url().startsWith(url+'/'))errors.push('external request');
            const pathname=new URL(r.url()).pathname;
            if(r.request().method()==='GET')assets.push({pathname,gzip:r.headers()['content-encoding']==='gzip'});
            if(pathname==='/api/join'&&r.ok())joinedAt=Date.now();
            if(pathname==='/api/claim'&&r.ok()){issuedAt=Date.now();claimCount++}
        });
        const start=Date.now();
        await page.goto(entry);
        await page.locator('#join').waitFor();
        const registerMs=Date.now()-start;
        assert.equal(new URL(page.url()).hash,'');
        assert.equal(samples,0);
        await panel.locator('#progress').filter({hasText:'이 기기 등록'}).waitFor();
        assert.equal(await page.locator('#keyLabel').isVisible(),false);
        await page.locator('#join').tap();
        await page.locator('#code').waitFor();
        await panel.locator('#pin').waitFor();
        const promptMs=Date.now()-joinedAt;
        await panel.locator('#pin').fill(await page.locator('#code').textContent());
        await panel.locator('#confirm button').click();
        await page.locator('#app:not([hidden]) #keys button').first().waitFor();
        const dashboardMs=Date.now()-approvedAt,beforeSample=!ready;
        const shellVolumeDisabled=await page.locator('#volume').isDisabled();
        await page.locator('#settings').tap();
        await page.locator('#detail[open]').waitFor();
        assert.equal(ready,false,'settings should work before metrics finish');
        await page.locator('#close').tap();
        await page.locator('#ram strong').filter({hasText:'57%'}).waitFor();
        const metricsMs=Date.now()-approvedAt;
        assert.equal(await page.locator('#volume').inputValue(),'47');
        const resources=assets.filter(a=>/\.(css|js)$/.test(a.pathname));
        console.log(JSON.stringify({engine,registerMs,promptMs,claimMs:issuedAt-approvedAt,dashboardMs,metricsMs,
            beforeSample,samples,stylesAndScripts:resources.length,gzip:resources.filter(a=>a.gzip).length}));
        assert(beforeSample,'dashboard waited for slow desktop sample');
        assert(shellVolumeDisabled,'audio must wait for real PC state');
        assert.equal(samples,1,'slow read must not be duplicated');
        assert.equal(resources.length,2);
        assert(resources.every(r=>r.gzip));
        assert.deepEqual(errors,[]);
        await page.reload();
        await page.locator('#app:not([hidden]) #keys button').first().waitFor();
        assert.equal(await page.locator('#register').isVisible(),false);
        assert.equal(claimCount,1);
        assert.equal(await panel.locator('#devices .device').count(),1);
        assert.deepEqual(errors,[]);
        console.log('PASS registration, consent, first usable screen, live data, registered reload');
    }finally{
        await browser?.close();host?.close();
        for(const name of ['devices.json','tls-127.0.0.1.json'])fs.rmSync(path.join(dir,name),{force:true});
        fs.rmdirSync(dir);
    }
}
run().catch(e=>{console.error(e.message.split('Call log:')[0]);process.exitCode=1});
