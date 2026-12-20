'use strict';
// Real local HTTPS + paired browser, mock OS commands. USB uses the compiled page with a fake WebView bridge.
const {chromium}=require(process.env.MYDESK_PLAYWRIGHT||'playwright');
const {createAdapter}=require('../wireless/adapter.cjs');
const {createHost}=require('../wireless/server.cjs');
const {createStore,secret}=require('../wireless/store.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const out=path.resolve(__dirname,'../test-output');
const errors=[],calls=[],id='local:'+'a'.repeat(32);
const buttons=[{id,label:'자료 폴더',kind:'folder'}];
const mock={
    async sample(){return {stats:{cpu:31,ram:58,gpu:14,usedGB:9.3,totalGB:16,running:['codex','claude']},sound:{volume:41,muted:false},buttons}},
    async perform(id){calls.push(id);return true},close(){}
};
async function check(p,usb){
    const which=usb?'usb':'wifi';
    p.setDefaultTimeout(5000);
    p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
    const loc=s=>p.locator(s),tap=s=>loc(s).first().tap(),op=s=>'[data-op='+s+']';
    const enter=async()=>{
        await tap(usb?'.brand':'#library');await tap('[data-edit-screen]');
        await loc('.bdEditor[open]').waitFor();
    };
    const save=async()=>{await tap(op('save'));await loc('.bdEditor').waitFor({state:'detached'})};
    const add=async key=>{await loc('#bdType').selectOption(key);await tap(op('add'))};
    const live='.bdRoot .bdTile',tile='.bdCanvas .bdTile';
    await enter();
    const a=await loc(tile).nth(0).boundingBox(),b=await loc(tile).nth(1).boundingBox();
    const pad=await p.context().newCDPSession(p);
    const touch=(type,box)=>pad.send('Input.dispatchTouchEvent',{type,touchPoints:box?[{x:box.x+box.width/2,y:box.y+box.height/2}]:[]});
    await touch('touchStart',a);await p.waitForTimeout(260);
    await touch('touchMove',b);await touch('touchEnd');
    assert.match(await loc(tile).first().innerText(),/RAM/);
    await tap(op('back'));assert.match(await loc(tile).first().innerText(),/CPU/);
    await loc('#bdName').fill('집중 모드');
    await loc('#bdCols').selectOption('4');
    await loc('#bdSize').selectOption('1');
    await loc('#bdIcon').selectOption('star');
    await loc('#bdLabel').fill('프로세서');
    await tap('#bdColors [data-color="2"]');
    await p.screenshot({path:path.join(out,which+'-editor.png')});
    await tap(op('next'));
    assert.match(await loc(tile).nth(1).innerText(),/프로세서/);
    // The touch editor must not dispatch the action under the finger.
    await loc(tile).nth(0).tap();assert.equal(await loc('#bdLabel').inputValue(),'');
    await tap(op('remove'));
    await add('app:calc');await add(id);await add('macro');
    await loc('#bdSteps select').nth(0).selectOption('app:note');
    await loc('#bdSteps select').nth(1).selectOption('app:calc');
    assert.equal(calls.length,0);
    await save();
    assert.equal(await loc(live).count(),14);
    assert.match(await loc(live).first().innerText(),/31%/);
    assert.equal(await loc(live).first().getAttribute('data-size'),'1');
    assert.equal(await loc(live).first().getAttribute('data-color'),'2');
    await p.waitForTimeout(2750);
    await p.screenshot({path:path.join(out,which+'-custom.png')});
    await loc(live).nth(2).scrollIntoViewIfNeeded();
    const key=await loc(live).nth(2).boundingBox();
    await touch('touchStart',key);await p.waitForTimeout(630);await touch('touchEnd');
    await loc('.bdEditor[open]').waitFor();await tap(op('cancel'));
    assert.equal(calls.length,0);
    if(usb)assert.equal(await p.evaluate(()=>sent.filter(e=>e.type==='launch').length),0);
    await tap('[data-mode=B]');assert.equal(await loc(live).count(),0);
    await enter();await tap(op('new'));await tap('[data-template=empty]');
    await add('app:calc');await loc('#bdLabel').fill('<b>계산</b>');
    await save();assert.equal(await loc(live).count(),1);
    assert.equal(await loc(live+' b').count(),0);
    await tap(live);
    if(usb)assert.equal(await p.evaluate(()=>sent.at(-1).id),'calc');
    else {await p.waitForTimeout(260);assert.equal(calls.pop(),'calc')}
    await tap('[data-mode=A]');await loc(live).first().waitFor();
    await tap('.bdEdit');await loc('#bdName').fill('버리기');await tap(op('cancel'));
    assert.equal(await loc('.bdRoot select option:checked').innerText(),'집중 모드');
    if(usb){
        await loc(live).last().tap();await p.waitForTimeout(850);
        assert.deepEqual(await p.evaluate(()=>sent.filter(e=>e.step).map(e=>e.id)),['note','calc']);
        await p.evaluate(()=>{window.denyNext=true});
        await loc(live).last().tap();await p.waitForTimeout(800);
        assert.deepEqual(await p.evaluate(()=>sent.filter(e=>e.step).map(e=>e.id)),['note','calc','note']);
    }else{
        await p.waitForTimeout(350);await p.reload();await loc(live).first().waitFor();
        assert.equal(await loc(live).count(),14);
        await loc(live).nth(12).tap();await p.waitForTimeout(300);assert.equal(calls.pop(),id);
        await loc(live).last().tap();await p.waitForTimeout(1100);assert.deepEqual(calls,['note','calc']);calls.length=0;
    }
    await p.setViewportSize({width:926,height:428});
    await tap('.bdEdit');
    await p.screenshot({path:path.join(out,which+'-wide.png')});
    await tap(op('cancel'));
    for(const [width,height] of [[320,568],[390,844],[428,926],[926,428],[1194,834],[800,1280]]){
        await p.setViewportSize({width,height});await p.waitForTimeout(80);
        const bad=await p.evaluate(()=>{
            const grid=document.querySelector('.bdGrid');
            return grid.scrollWidth>grid.clientWidth+2||grid.clientHeight<80||
                [...grid.children].some(b=>b.scrollWidth>b.clientWidth+2||b.scrollHeight>b.clientHeight+2);
        });
        assert(!bad,which+' overflow '+width);
    }
    await tap('.bdEdit');await tap(op('new'));await tap('[data-template=ai]');
    await save();await loc('.bdRoot select').selectOption('0');
    await loc(live).first().waitFor();await p.waitForTimeout(250);
    assert.match(await loc(live).first().innerText(),/프로세서/);
    await loc('.bdRoot select').selectOption('-1');await loc(live).first().waitFor({state:'detached'});
    await enter();
    assert.equal(await loc('#bdPages option').count(),3);
    await loc('#bdPages').selectOption('0');
    await tap(op('cancel'));
    if(usb){
        await enter();await p.evaluate(()=>receive({...cfg,layout:{device:'ipad',revision:'2',mode:'A'}}));
        await loc('.bdEditor').waitFor({state:'detached'});
    }
    console.log(which,'custom profiles, actions, editing, cancel, default and rotations passed');
}
(async()=>{
    fs.mkdirSync(out,{recursive:true});
    const dir=fs.mkdtempSync(path.join(out,'boards-'));
    const token=secret();
    createStore(dir).add('phone',token);
    const host=await createHost({dir,adapter:createAdapter('win32',mock),addresses:()=>['127.0.0.1'],adminPort:0,port:0});
    let browser;
    try{
        browser=await chromium.launch({headless:true});
        const panel=new URL(host.managerURL);
        const res=await fetch(panel.origin+'/api/enable',{method:'POST',headers:{Origin:panel.origin,Authorization:'Bearer '+panel.hash.slice(1),'X-MyDesk':'1','Content-Type':'application/json'},body:JSON.stringify({address:'127.0.0.1'})});
        const {url}=await res.json();assert(url);
        const phone=await browser.newPage({viewport:{width:428,height:926},hasTouch:true,isMobile:true,ignoreHTTPSErrors:true});
        await phone.context().addCookies([{url,name:'__Host-mydesk',value:token,secure:true,httpOnly:true,sameSite:'Strict'}]);
        await phone.goto(url);await check(phone,false);await phone.close();
        const p=await browser.newPage({viewport:{width:1194,height:834},hasTouch:true});
        await p.evaluate(buttons=>{
            window.sent=[];window.cfg={type:'config',displays:[],paths:{},bindable:[],buttons,theme:'light',layout:{device:'iphone',mode:'A',revision:'1',boards:{}}};
            window.chrome=window.chrome||{};
            Object.defineProperty(window.chrome,'webview',{value:{
                addEventListener(_,fn){window.receive=data=>fn({data:structuredClone(data)})},
                postMessage(m){sent.push(m);if(m.step)receive({type:'stepResult',step:m.step,ok:!window.denyNext});
                if(m.type==='board'){
                    cfg.layout.boards[m.id]=m.data;receive(cfg);receive({type:'boardSaved',request:m.request,ok:true});
                }}
            }});
        },buttons);
        await p.setContent(fs.readFileSync(path.join(__dirname,'../obj/dashboard.html'),'utf8'));
        await p.evaluate(()=>{receive(cfg);receive({type:'sample',fields:{cpu:31,ram:58,gpu:14,running:['codex']},sound:{volume:41}})});
        await check(p,true);
        assert.deepEqual(errors,[]);
    }catch(e){
        const p=browser?.contexts().at(-1)?.pages().at(-1);
        await p?.screenshot({path:path.join(out,'boards-error.png')}).catch(()=>{});
        throw e;
    }finally{await browser?.close();host.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
