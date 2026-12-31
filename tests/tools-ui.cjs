'use strict';
// Exercise the shared dialog under the two real style sheets. No host, user files or network.
const {chromium,webkit}=require(process.env.MYDESK_PLAYWRIGHT||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const sizes=[[375,667],[667,375],[375,812],[812,375],[2436,1125],[1125,2436]];
const pages={windows:'[data-action-id=left]',ai:'[data-tool=sound]',phrases:'[data-insert-id]',sets:'[data-run-id]',numbers:'[data-key="5"]'};

function mock(wireless){
    const sample={
        enabled:true,apps:[{id:'excel',label:'Excel'},{id:'note',label:'메모장'},{id:'hwp',label:'한글'}],
        phrases:[{id:'p1',name:'기본 안내',text:'검토 후 알려주세요. {날짜}',share:true}],
        sets:[{id:'s1',name:'자료 확인',steps:[{app:'excel',position:'left'},{app:'hwp',position:'right'}],share:true}]
    };
    const windows=['note','excel','calc'].map((app,i)=>({id:String(i+1).repeat(32),app,
        label:!wireless&&!i?'메모장 · '+'긴 제목 '.repeat(19):app+' '+(i+1)}));
    const ai=['codex','claude','antigravity'].map((id,i)=>({id,windows:1,running:i,waiting:1,ended:0,unknown:0}));
    window.calls=[];
    async function call(op,args={}){
        calls.push({op,args:structuredClone(args)});
        if(op===window.failOp)throw Error('모의 실패');
        if(op==='catalog')return structuredClone(sample);
        if(wireless&&!sample.enabled)throw Error('사용 권한 없음');
        if(op==='windows')return window.noWindows?[]:structuredClone(windows);
        if(op==='ai')return structuredClone(ai);
        if(op==='number'||op==='window'||op==='insert'||op==='run')return {message:'처리 완료'};
        if(wireless)throw Error('관리 권한 없음');
        if(op==='enable')sample.enabled=args.enabled;
        else if(op==='savePhrase'||op==='saveSet'){
            const entries=op==='savePhrase'?sample.phrases:sample.sets;
            const item=entries.find(entry=>entry.id===args.id);
            if(item)Object.assign(item,args);else entries.push({...args,id:'new'+entries.length});
        }else throw Error('예상하지 못한 요청 '+op);
        return structuredClone(sample);
    }
    window.showTools=(enabled=true)=>{
        sample.enabled=enabled;
        MyDeskTools.open({wireless,call,work:id=>calls.push({op:'work',args:{id}}),page:'windows'});
    };
}

function inspect(){
    const modal=document.querySelector('#mdTools[open]'),r=modal.getBoundingClientRect();
    const bad=[];
    if(r.left<-1||r.top<-1||r.right>innerWidth+1||r.bottom>innerHeight+1)bad.push('dialog outside screen');
    for(const box of [modal,...modal.querySelectorAll('.mdBody')]){
        if(box.scrollWidth>box.clientWidth+2)bad.push('horizontal overflow '+box.className);
    }
    for(const node of modal.querySelectorAll('[data-page],[data-tool=close]')){
        const box=node.getBoundingClientRect();
        const hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
        if(!box.width||!box.height||!node.contains(hit))bad.push(node.dataset.page||'close');
    }
    return bad;
}

async function check(browser,wireless){
    const p=await browser.newPage({offline:true,hasTouch:true,isMobile:wireless});
    const scope=wireless?'QR':'USB',errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>errors.push('Unexpected network request '+r.url()));
    p.setDefaultTimeout(4500);
    const css=[wireless?'wireless/public/deck.css':'ui/dashboard.css','ui/boards.css','ui/tools.css'].map(read).join('\n');
    const js=['icons','typography','tools'].map(name=>read('ui/'+name+'.js')).join('\n');
    await p.setContent('<!doctype html><html lang="ko"><head><meta charset="utf-8">'+
        '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><style>'+css+
        '</style></head><body><script>'+js+'</script></body></html>');
    await p.evaluate(mock,wireless);
    const el=s=>p.locator('#mdTools '+s),tap=s=>el(s).first().tap();
    const list=op=>p.evaluate(op=>calls.filter(c=>c.op===op).map(c=>c.args),op);
    const waitOp=async op=>{
        await p.waitForFunction(op=>calls.some(c=>c.op===op),op);
        return (await list(op)).at(-1);
    };
    const open=async(enabled=true)=>{
        await p.evaluate(value=>showTools(value),enabled);
        await p.locator('#mdTools[open]').waitFor();
    };
    const close=async()=>{
        await tap('[data-tool=close]');
        await p.locator('#mdTools[open]').waitFor({state:'hidden'});
    };
    const navigate=async key=>{
        await tap('[data-page='+key+']');
        await el(pages[key]).first().waitFor();
    };
    let count=0;
    for(const [width,height] of sizes)for(const turn of wireless?[0]:[0,1,-1]){
        await p.setViewportSize({width,height});
        await p.evaluate(({wireless,turn})=>{
            const root=document.documentElement,w=turn?innerHeight:innerWidth,h=turn?innerWidth:innerHeight;
            root.dataset.theme=w>h?'dark':'light';
            MyDeskText.apply(turn===1||!turn&&w<h?120:100,'system');
            if(wireless)return;
            if(turn)root.dataset.turn=String(turn);else delete root.dataset.turn;
            const landscape=w>h;
            const scale=landscape?Math.max(Math.min(w/926,h/428),Math.min(1,w/812,h/375)):
                Math.max(Math.min(w/428,h/926),Math.min(1,w/360,h/748));
            root.dataset.handset=landscape?'landscape':'portrait';
            root.style.setProperty('--ui-scale',scale.toFixed(4));
        },{wireless,turn});
        await open();
        for(const key of Object.keys(pages)){
            await navigate(key);
            assert.deepEqual(await p.evaluate(inspect),[],scope+' '+width+'x'+height+' turn '+turn+' '+key);
            count++;
        }
        assert.deepEqual(await p.evaluate(()=>calls.filter(c=>!['catalog','windows','ai'].includes(c.op))),[],
            'navigation should not perform PC actions');
        await close();
    }
    await p.setViewportSize({width:320,height:568});
    await p.evaluate(()=>{
        delete document.documentElement.dataset.turn;
        document.documentElement.style.setProperty('--ui-scale','1');
        MyDeskText.apply(120,'system');
        window.noWindows=true;
    });
    await open();
    for(const key of ['windows','numbers','phrases']){
        await navigate(key);
        assert.deepEqual(await p.evaluate(inspect),[],scope+' no windows '+key);
        assert.ok(await el('[data-window]').isDisabled());
        assert.equal(await el('[data-action-id]:enabled,[data-insert-id]:enabled,[data-key]:enabled').count(),0);
    }
    await close();
    await p.setViewportSize({width:375,height:667});
    await p.evaluate(()=>{
        window.noWindows=false;
        delete document.documentElement.dataset.turn;
        document.documentElement.style.setProperty('--ui-scale','1');
        MyDeskText.apply(100,'system');
        calls.length=0;
    });
    await open();
    await navigate('windows');
    await el('[data-window]').selectOption('2'.repeat(32));
    await tap('[data-action-id=left]');
    assert.deepEqual(await waitOp('window'),{id:'2'.repeat(32),action:'left'});
    await navigate('numbers');
    await el('[data-window]').selectOption('3'.repeat(32));
    await tap('[data-key="5"]');
    assert.deepEqual(await waitOp('number'),{id:'3'.repeat(32),key:'5'});
    await tap('[data-key="00"]');
    await tap('[data-key="enter"]');
    await el('[data-window]:enabled').waitFor();
    assert.deepEqual((await list('number')).map(a=>a.key),['5','00','enter']);
    await navigate('phrases');
    await el('[data-window]').selectOption('1'.repeat(32));
    await tap('[data-insert-id=p1]');
    assert.equal((await list('insert')).length,0);
    await tap('[data-tool=confirm]');
    assert.deepEqual(await waitOp('insert'),{id:'1'.repeat(32),phrase:'p1'});
    if(!wireless){
        await tap('[data-tool=add]');
        await el('[name=name]').fill('안내 초안');
        await el('[name=text]').fill('오늘 {날짜} 확인');
        await close();await open();await navigate('phrases');
        await tap('[data-tool=resume]');
        assert.equal(await el('[name=name]').inputValue(),'안내 초안');
        await p.evaluate(()=>window.failOp='savePhrase');
        await tap('[data-tool=save]');await waitOp('savePhrase');
        assert.match(await el('.mdStatus').innerText(),/모의 실패/);
        assert.equal(await el('[name=text]').inputValue(),'오늘 {날짜} 확인');
        await p.evaluate(()=>window.failOp='');
        await tap('[data-tool=save]');
        await el('[data-insert-id=new1]').waitFor();
        assert.equal((await list('savePhrase')).length,2);
    }else assert.equal(await el('[data-tool=add]').isVisible(),false);
    await navigate('sets');
    await tap('[data-run-id=s1]');
    assert.equal((await list('run')).length,0);
    await tap('[data-tool=confirm]');
    assert.deepEqual(await waitOp('run'),{id:'s1'});
    if(!wireless){
        await tap('[data-tool=add]');
        await el('[name=name]').fill('검토 시작');
        if(await el('[data-step-app]').count()<2)await tap('[data-tool=addStep]');
        await el('[data-step-app]').nth(0).selectOption('excel');
        await el('[data-step-app]').nth(1).selectOption('hwp');
        await el('[data-position]').nth(0).selectOption('left');
        await el('[data-position]').nth(1).selectOption('right');
        await tap('[data-tool=save]');
        assert.deepEqual((await waitOp('saveSet')).steps,[{app:'excel',position:'left'},{app:'hwp',position:'right'}]);
        await tap('[data-tool=enable]');await tap('[data-tool=cancel]');
        assert.equal((await list('enable')).length,0);
        await tap('[data-tool=enable]');await tap('[data-tool=confirm]');
        assert.deepEqual(await waitOp('enable'),{enabled:false});
    }else assert.equal(await el('[data-tool=add]').isVisible(),false);
    await navigate('ai');
    await waitOp('ai');
    if(!wireless){
        await tap('[data-work-id=codex]');
        assert.deepEqual(await waitOp('work'),{id:'codex'});
    }else{
        assert.equal(await el('[data-work-id]').count(),0);
        await close();
        await p.evaluate(()=>calls.length=0);
        await open(false);await waitOp('catalog');
        assert.equal(await el('[data-action-id=left]').isVisible(),false);
        assert.deepEqual(await p.evaluate(()=>calls.map(c=>c.op)),['catalog']);
        await close();
    }
    assert.deepEqual(errors,[]);
    await p.close();
    console.log(scope,count,'tool views and action checks passed');
}

(async()=>{
    const safari=process.argv[2]==='webkit';
    const browser=await (safari?webkit:chromium).launch({headless:true});
    try{for(const wireless of safari?[true]:[false,true])await check(browser,wireless)}
    finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
