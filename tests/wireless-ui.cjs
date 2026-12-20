'use strict';
// Tests only bind to loopback. The browser contexts accept this run's local test certificate.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHost}=require('../wireless/server.cjs');
const {createAdapter}=require('../wireless/adapter.cjs');
const engine=process.argv[2]||'chromium';
const pw=require(process.env.MYDESK_PLAYWRIGHT||'playwright');
const browserType=pw[engine];
const galaxy=process.argv[3]==='galaxy';
const models=['Galaxy S9+','Galaxy S24','Galaxy A55','Galaxy Tab S4','Galaxy Tab S9','Galaxy Z Fold 6',
    'Galaxy Z Fold 6 Cover','Galaxy Z Fold 7','Galaxy Z Fold 7 Cover','Galaxy Z Flip 6','Galaxy Z Flip 7'];
const sizes=galaxy?models.map(model=>{
    const {width,height}=pw.devices[model].viewport;
    return [width,height,model];
}):[[320,568],[375,667],[375,812],[390,844],[393,852],[402,874],[414,896],[428,926],[430,932],[440,956],
    [744,1133],[768,1024],[810,1080],[820,1180],[834,1194],[834,1210],[1024,1366],[1032,1376]];
const out=path.resolve(__dirname,'../test-output','wireless-'+engine+(galaxy?'-galaxy':''));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function run(){
    fs.mkdirSync(out,{recursive:true});
    const dir=fs.mkdtempSync(path.join(out,'test-'));
    const errors=[],calls=[];
    let noReset=false;
    const mock={
        async sample(){return {stats:{cpu:31,ram:58,gpu:14,usedGB:9.3,totalGB:16,running:['codex','claude','obsidian']},sound:{volume:41,muted:false}}},
        async quota(id){
            const now=Math.floor(Date.now()/1000);
            return id==='claude'?{updated:now,shortLeft:noReset?100:61,shortReset:noReset?null:now+16870,weekLeft:42,weekReset:now+428000}:
                {updated:now,shortLeft:82,shortReset:now+16870};
        },
        async perform(id){calls.push(id);return true},close(){}
    };
    const adapter=createAdapter(engine==='webkit'?'darwin':'win32',mock);
    const host=await createHost({dir,adapter,addresses:()=>['127.0.0.1'],adminPort:0,port:0});
    let browser,disconnecting=false,offlineEvents=0;
    try{
        browser=await browserType.launch({headless:true});
        const panel=await browser.newPage({viewport:{width:1110,height:890}});
        panel.setDefaultTimeout(9500);
        panel.on('pageerror',e=>errors.push(e.message));
        await panel.goto(host.managerURL);
        await panel.locator('#enable').click();
        await panel.locator('#qr svg').waitFor();
        const origin=await panel.locator('#url').textContent();
        async function pair(kind){
            const phone=kind==='iphone';
            const model=galaxy?(phone?'Galaxy S24':'Galaxy Tab S9'):(phone?'iPhone 13 Pro Max':'iPad Pro 11');
            const selected=galaxy?(phone?'phone':'tablet'):kind;
            const page=await browser.newPage({...pw.devices[model],ignoreHTTPSErrors:true});
            page.setDefaultTimeout(11000);
            page.on('pageerror',e=>{
                // WebKit also reports a failed fetch on the deliberately stopped endpoint.
                if(engine==='webkit'&&disconnecting&&e.message.includes(new URL(origin).host+'/api/state due to access control checks.')){
                    offlineEvents++;return;
                }
                errors.push(e.message);
            });
            page.on('request',req=>{if(!req.url().startsWith(origin+'/'))errors.push('unexpected external request')});
            const key=await panel.locator('#manual').textContent();
            await page.goto(origin+'/#'+key);
            const device=page.locator('[data-kind='+selected+']');
            await device.waitFor();
            assert.equal(await device.getAttribute('aria-pressed'),'true');
            await device.tap();
            await page.locator('#join').tap();
            await page.locator('#code').waitFor();
            await panel.locator('#pin').fill(await page.locator('#code').textContent());
            await panel.locator('#confirm button').click();
            await page.locator('#app').waitFor();
            await panel.locator('#invite').waitFor();
            return page;
        }
        const phone=await pair('iphone');
        await phone.locator('nav [data-mode=B]').tap();
        await phone.locator('#theme').tap();
        await panel.locator('#invite').click();await panel.locator('#qr svg').waitFor();
        const pad=await pair('ipad');
        await pad.locator('nav [data-mode=C]').tap();
        for(const [page,face] of [[phone,'mono'],[pad,'serif']]){
            await page.locator('#settings').tap();
            const size=page.getByRole('combobox',{name:'글자 크기'}),font=page.getByRole('combobox',{name:'글꼴'});
            assert.equal(await size.locator('option').count(),4);
            assert.equal(await font.locator('option').count(),4);
            await size.selectOption('120');
            await font.selectOption(face);
            assert.equal(await size.inputValue(),'120');
            assert.equal(await font.inputValue(),face);
            await page.locator('#close').tap();
        }
        await panel.locator('#usage').check();
        await phone.waitForFunction(()=>document.querySelector('.reading strong')?.textContent==='82%');
        const claude=phone.locator('[data-info=claude]');
        assert.match(await claude.innerText(),/5시간/);
        assert.equal(await claude.locator('strong').textContent(),'61%');
        await claude.tap();
        assert.match(await phone.locator('#detail').innerText(),/5시간 잔여량[\s\S]*61%[\s\S]*주간 잔여량[\s\S]*42%/);
        await phone.locator('#close').tap();
        const edit=async()=>{
            await phone.locator('#more').tap();
            await phone.locator('[data-edit-favorites]').tap();
            await phone.locator('#favorites[open]').waitFor();
        };
        await edit();
        for(const size of [{width:428,height:926},{width:926,height:428},{width:568,height:320}]){
            await phone.setViewportSize(size);
            await phone.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
            const fits=await phone.locator('#favorites').evaluate(modal=>{
                const r=modal.getBoundingClientRect(),save=modal.querySelector('[data-commit]').getBoundingClientRect();
                return [r.left,r.right-innerWidth,r.bottom-innerHeight,save.bottom-r.bottom,modal.scrollWidth-modal.clientWidth,modal.scrollHeight-modal.clientHeight];
            });
            assert(fits[0]>=0&&fits.slice(1).every(x=>x<=1),'favorites dialog overflow at '+size.width+' '+JSON.stringify(fits));
            if(size.width===428)await phone.screenshot({path:path.join(out,'favorites.png'),scale:'css'});
        }
        await phone.setViewportSize({width:428,height:926});
        await phone.locator('[data-fav=calc] [data-top]').tap();
        await phone.locator('[data-fav=claude] [data-remove]').tap();
        await phone.locator('#favorites select').selectOption('claude');
        await phone.locator('#favorites [data-add]').tap();
        await phone.locator('[data-fav=claude] [data-down]').tap();
        await phone.locator('#favorites [data-commit]').tap();
        await phone.locator('#keys button[data-id=calc]:first-child').waitFor();
        await Promise.all([pad.reload(),phone.reload()]);
        await phone.locator('#app[data-mode=B]').waitFor();await pad.locator('#app[data-mode=C]').waitFor();
        assert.equal(await phone.locator('html').getAttribute('data-theme'),'light');
        assert.equal(await pad.locator('html').getAttribute('data-theme'),'dark');
        assert.equal(await phone.locator('html').getAttribute('data-text-size'),'120');
        assert.equal(await pad.locator('html').getAttribute('data-text-size'),'120');
        assert.equal(await phone.locator('html').getAttribute('data-face'),'mono');
        assert.equal(await pad.locator('html').getAttribute('data-face'),'serif');
        assert.deepEqual(await phone.locator('#keys button').evaluateAll(bs=>bs.slice(0,2).map(b=>b.dataset.id)),['calc','claude']);
        assert.equal(await pad.locator('#keys button').first().getAttribute('data-id'),'codex');
        await edit();
        await phone.locator('#favorites [data-reset-order]').tap();
        await phone.locator('#favorites [data-commit]').tap();
        await phone.locator('#keys button[data-id=codex]:first-child').waitFor();
        for(const [page,font] of [[phone,'mono'],[pad,'serif']]){
            await page.locator('#settings').tap();
            assert.equal(await page.locator('select[data-text-size]').inputValue(),'120');
            assert.equal(await page.locator('select[data-text-face]').inputValue(),font);
            await page.locator('#close').tap();
        }
        await phone.locator('#keys [data-id=codex]').tap();await wait(300);
        assert.deepEqual(calls,['codex']);
        await phone.locator('#more').tap();await phone.locator('#detail[open] .library').waitFor();
        await phone.locator('#close').tap();
        await phone.locator('#toast').waitFor({state:'hidden'});
        // Exercise the observed no-deadline case without waiting for a provider refresh.
        if(engine==='webkit'||galaxy){
            noReset=true;
            const snapshot=adapter.snapshot;
            adapter.snapshot=async enabled=>{
                const view=await snapshot(enabled);
                if(enabled)view.quotas.claude=[{label:'5시간',left:100,at:Math.floor(Date.now()/1000),reset:null}];
                return view;
            };
            await phone.waitForFunction(()=>document.querySelector('[data-info=claude] strong').textContent==='100%');
        }
        const bad=[];
        let cases=0;
        for(const [w,h,model] of sizes){
            const page=(galaxy?model.includes('Tab'):w>=700)?pad:phone;
            for(const [width,height] of [[w,h],[h,w]]){
                await page.setViewportSize({width,height});
                for(const m of ['A','B','C']){
                    await page.locator('nav [data-mode='+m+']').tap();
                    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
                    const issues=await page.evaluate(()=>{
                        const issues=[];
                        const screen=document.querySelector('#app');
                        if(screen.scrollWidth>innerWidth+2||screen.scrollHeight>innerHeight+2)issues.push('screen overflow');
                        const rects=[];
                        for(const b of screen.querySelectorAll('button,input')){
                            const r=b.getBoundingClientRect();if(!r.width||!r.height)continue;
                            const label=b.dataset.id||b.dataset.info||b.id||b.textContent.slice(0,10);
                            if(r.width<43.5||r.height<43.5)issues.push([label,'hit',r.width,r.height]);
                            if(r.left<-.5||r.right>innerWidth+1||r.top<-.5||r.bottom>innerHeight+1)issues.push([label,'offscreen']);
                            if(b.scrollWidth>b.clientWidth+2||b.scrollHeight>b.clientHeight+2)issues.push([label,'content',b.scrollWidth-b.clientWidth,b.scrollHeight-b.clientHeight]);
                            for(const [other,s] of rects)if(Math.min(s.right,r.right)>Math.max(s.left,r.left)+1&&Math.min(s.bottom,r.bottom)>Math.max(s.top,r.top)+1)issues.push([label,'over',other]);
                            rects.push([label,r]);
                        }
                        return issues;
                    });
                    cases++;
                    if(issues.length)bad.push([width,height,m,issues.slice(0,5)]);
                    if([360,428,640,834].includes(w)&&m!=='C')await page.screenshot({path:path.join(out,width+'x'+height+(m==='B'?'-B':'')+'.png'),scale:'css'});
                }
            }
        }
        fs.writeFileSync(path.join(out,'layout-issues.json'),JSON.stringify(bad));
        await phone.locator('nav [data-mode=B]').tap();await wait(400);
        await panel.locator('#devices .device button').first().evaluate(b=>{window.confirm=()=>true;b.click()});
        await phone.locator('#register').waitFor();
        assert(await pad.locator('#app').isVisible());
        disconnecting=true;
        await panel.locator('#stop').click();
        await pad.locator('#app[data-offline]').waitFor();
        assert.match(await pad.locator('#toast').textContent(),/자동으로 다시 연결/);
        await panel.locator('#enable').click();
        await pad.locator('#app:not([data-offline])').waitFor();
        disconnecting=false;
        assert.equal(await pad.locator('#toast').isVisible(),false);
        assert.equal(await pad.locator('#app').getAttribute('data-mode'),'C');
        await pad.close();
        await panel.locator('#stop').click();
        console.log(engine,'cases',cases,'layout errors',bad.length,'page errors',errors.length,'intentional disconnect events',offlineEvents,JSON.stringify(bad.slice(0,5)).slice(0,1000));
        assert.equal(errors.length,0);assert.equal(bad.length,0);
    }finally{
        if(errors.length)console.log('page errors',errors.slice(0,3));
        if(browser)await browser.close();
        host.close();
        for(const file of ['devices.json','tls-127.0.0.1.json']){
            const testFile=path.join(dir,file);if(fs.existsSync(testFile))fs.unlinkSync(testFile);
        }
        fs.rmdirSync(dir);
    }
}
run().catch(e=>{console.error(e.message.split('Call log:')[0].slice(0,420),e.stack.split('\n').filter(s=>s.includes('wireless-ui.cjs')).slice(-2));process.exitCode=1});
