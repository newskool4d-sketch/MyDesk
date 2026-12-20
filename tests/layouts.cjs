'use strict';
// Exercise the same embedded page as the Windows app with an offline test bridge.
const {chromium}=require(process.env.MYDESK_PLAYWRIGHT||'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const html=fs.readFileSync(path.join(__dirname,'..','obj','dashboard.html'),'utf8');
function bridge(){
    window.sent=[];
    window.chrome=window.chrome||{};
    Object.defineProperty(window.chrome,'webview',{value:{
        postMessage(m){sent.push(m)},addEventListener(_,fn){window.receive=data=>fn({data})}
    }});
}
(async()=>{
    const browser=await chromium.launch({headless:true});
    try{
        const p=await browser.newPage({viewport:{width:1280,height:720},hasTouch:true,offline:true});
        const errors=[];
        p.on('request',()=>errors.push('unexpected request'));
        p.on('pageerror',e=>errors.push(e.message));
        p.setDefaultTimeout(4000);
        const load=async()=>p.setContent(html.replace('<script>','<script>('+bridge.toString()+')();'));
        const configure=async(device,revision,mode,theme,forcePhone=false,index=1)=>{
            await p.evaluate(m=>receive(m),{type:'config',full:true,theme,paths:{},bindable:[],
                displays:[{index,current:true,width:1280,height:720}],layout:{device,revision,mode,forcePhone}});
        };
        const messages=()=>p.evaluate(()=>sent.filter(m=>m.type==='layout'));
        const tap=s=>p.locator(s).tap();
        const verify=async(mode,theme,count)=>{
            assert.equal(await p.locator('html').getAttribute('data-theme'),theme);
            assert.equal(await p.locator('[data-mode][aria-pressed=true]').getAttribute('data-mode'),mode);
            assert.equal(await p.locator('.key').count(),count);
        };
        await load();
        await configure('iphone','1','A','dark');
        await verify('A','dark',9);
        assert.deepEqual(await messages(),[]);
        await tap('[data-mode=B]');
        await tap('[data-theme-switch]');
        await tap('[data-detail=pc]');
        assert.match(await p.locator('dialog').innerText(),/아이폰.*B형/);
        await tap('[data-action=phone]');
        const saved=await messages();
        assert.deepEqual(saved,[
            {type:'layout',id:'B',revision:'1',theme:'dark',shape:'auto'},
            {type:'layout',id:'B',revision:'1',theme:'light',shape:'auto'},
            {type:'layout',id:'B',revision:'1',theme:'light',shape:'phone'}
        ]);
        await configure('ipad','2','A','dark');
        await verify('A','dark',12);
        assert.equal(await p.locator('dialog').isVisible(),false);
        await p.keyboard.press('ArrowLeft');
        await verify('C','dark',6);
        assert.deepEqual((await messages()).at(-1),{type:'layout',id:'C',revision:'2',theme:'dark',shape:'auto'});
        await configure('iphone','3','B','light',true,5);
        await verify('B','light',12);
        await tap('[data-detail=pc]');
        assert.match(await p.locator('dialog').innerText(),/아이폰 고정/);
        await tap('[data-close]');
        await p.setViewportSize({width:428,height:926});
        await p.waitForSelector('html[data-handset=portrait]');
        await verify('B','light',12);
        await p.setViewportSize({width:1194,height:834});
        await configure('ipad','4','C','dark',false,5);
        await verify('C','dark',6);
        await configure('pc','5','A','light',false,0);
        await verify('A','light',12);
        assert.equal((await messages()).length,4);
        // A reconnect does not write back. An explicit tap on A is a new choice.
        await configure('iphone','6','B','light',false,1);
        await verify('B','light',12);
        assert.equal((await messages()).length,4);
        await tap('[data-mode=A]');
        assert.deepEqual((await messages()).at(-1),{type:'layout',id:'A',revision:'6',theme:'light',shape:'auto'});
        await configure('pc','7','A','dark',false,0);
        await configure('iphone','8','A','light',false,1);
        await verify('A','light',9);
        assert.equal((await messages()).length,5);
        await p.goto('about:blank');
        await load();
        await configure('ipad','1','C','dark');
        await verify('C','dark',6);
        assert.deepEqual(await messages(),[]);
        assert.deepEqual(errors,[]);
        console.log('PASS profiles: native config, touch, keyboard, shared screen, rotation, restart, no restore writes');
    }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
