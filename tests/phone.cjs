'use strict';
// Render the exact embedded dashboard. No network, Windows commands, or real usage data.
const {chromium}=require(process.env.MYDESK_PLAYWRIGHT||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),out=path.join(root,'test-output','phone');
const html=fs.readFileSync(path.join(root,'obj','dashboard.html'),'utf8');
function bridge(){
    window.sent=[];
    window.chrome=window.chrome||{};
    Object.defineProperty(window.chrome,'webview',{value:{
        postMessage(m){sent.push(m)},addEventListener(_,fn){window.receive=data=>fn({data})}
    }});
}
function readings(){
    const now=Math.floor(Date.now()/1000);
    for(let i=0;i<30;i++)receive({type:'sample',fields:{
        ram:56+Math.round(Math.sin(i*.46)*5),cpu:20+(i*7)%19,gpu:11+(i*3)%17,
        usedGB:18.9,totalGB:32,availableGB:13.1,running:['Codex','Claude','Antigravity']
    },sound:{volume:48,muted:false,micMuted:false}});
    for(const id of ['codex','claude'])receive({type:'limits',id,value:{
        shortLeft:id==='codex'?83:66,shortMinutes:300,shortReset:now+11700,
        weekLeft:id==='codex'?51:34,weekReset:now+391200,updated:now-45
    }});
    receive({type:'limits',id:'antigravity',value:{updated:now-120,source:'Antigravity CLI',quotas:[
        {group:'gemini',period:'rolling',remaining:93,reset:now+5400},
        {group:'gemini',period:'weekly',remaining:72,reset:now+423300},
        {group:'claude-gpt',period:'rolling',remaining:100,reset:null},
        {group:'claude-gpt',period:'weekly',remaining:40,reset:now+604740}
    ]}});
}
function inspect(){
    const bad=[],zoom=parseFloat(document.documentElement.style.getPropertyValue('--ui-scale'));
    const horizontal=innerWidth>innerHeight;
    if(document.body.scrollHeight>innerHeight+1||document.body.scrollWidth>innerWidth+1)bad.push('page scroll');
    for(const node of document.querySelectorAll('main button,main input,.grid,.matrix,.modelLine,.periodCell,.quota,.title,.media,.reading,.resetTime,.key>span:last-child')){
        const r=node.getBoundingClientRect();
        if(!r.width)continue;
        const control=node.matches('button,input');
        if(r.left<-1||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1||
           node.scrollWidth>node.clientWidth+2||node.scrollHeight>node.clientHeight+3||
           control&&(r.width<43.8*zoom||r.height<43.8*zoom||
              horizontal&&(r.left<43*zoom||innerWidth-r.right<43*zoom)||
              !horizontal&&innerHeight/zoom>=800&&(r.top<43*zoom||innerHeight-r.bottom<32*zoom)||
              !node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))){
            bad.push([node.className,node.innerText?.slice(0,15),...[r.x,r.y,r.width,r.height,node.scrollWidth,node.scrollHeight].map(Math.round)]);
        }
    }
    return bad;
}
(async()=>{
    fs.mkdirSync(out,{recursive:true});
    const browser=await chromium.launch({headless:true});
    try{
        const page=await browser.newPage({hasTouch:true,offline:true});
        const errors=[];
        let cases=0;
        page.on('request',()=>errors.push('network'));
        page.on('pageerror',e=>errors.push(e.message));
        page.setDefaultTimeout(5000);
        await page.setViewportSize({width:428,height:926});
        await page.setContent(html.replace('<script>','<script>('+bridge.toString()+')();'));
        const el=s=>page.locator(s);
        const tap=async selector=>el(selector).tap();
        const resize=async(width,height)=>{
            await page.setViewportSize({width,height});
            await page.waitForFunction(([w,h])=>innerWidth===w&&innerHeight===h&&
                document.documentElement.dataset.handset===(w>h?'landscape':'portrait'),[width,height]);
        };
        await page.evaluate(()=>receive({type:'config',theme:'light',full:true,displays:[{index:1,current:true}],bindable:[],paths:{}}));
        for(const theme of ['light','dark']){
            if(theme==='dark')await tap('[data-theme-switch]');
            for(const [width,height] of [[428,926],[926,428],[1284,2778],[2778,1284],[642,1389],[1389,642],[390,844],[844,390],[812,375]]){
                const selected=await el('[data-mode][aria-pressed=true]').getAttribute('data-mode');
                await resize(width,height);
                assert.equal(await el('[data-mode][aria-pressed=true]').getAttribute('data-mode'),selected);
                assert.equal(await el('html').getAttribute('data-theme'),theme);
                await page.evaluate(readings);
                for(const mode of 'ABC'){
                    await tap('[data-mode='+mode+']');
                    assert.equal(await el('.key').count(),{A:9,B:12,C:3}[mode]);
                    assert.equal(await el('[data-reset]').count(),7);
                    assert.equal(await el('.resetTime.unknown').count(),1);
                    assert.deepEqual(await el('.key').evaluateAll(keys=>keys.slice(0,3).map(k=>k.dataset.work)),['codex','antigravity','claude']);
                    const bad=await page.evaluate(inspect);
                    if(bad.length)errors.push([width,height,theme,mode,bad]);
                    if(width===428||width===926){
                        await page.screenshot({path:path.join(out,width+'-'+theme+'-'+mode+'.png')});
                        for(const id of ['codex','antigravity','claude']){
                            await tap('.key[data-work='+id+']');
                            assert.deepEqual(await page.evaluate(()=>sent.at(-1)),{type:'work',id});
                        }
                        if(mode!=='C'){
                            await tap('[data-tab="2"]');
                            assert.equal(await el('[data-shortcut]').count(),12);
                            const shortcuts=await page.evaluate(inspect);
                            if(shortcuts.length)errors.push([width,mode,'Excel',shortcuts]);
                            await tap('[data-shortcut=print]');
                            assert.deepEqual(await page.evaluate(()=>sent.at(-1)),{type:'shortcut',profile:'excel',id:'print'});
                            await tap('[data-tab="0"]');
                            await tap('[data-media=next]');
                            assert.equal(await page.evaluate(()=>sent.at(-1).id),'next');
                        }
                    }
                    cases++;
                }
            }
        }
        await resize(428,926);
        await tap('[data-detail=Antigravity]');
        await resize(926,428);
        assert.ok(await el('dialog').isVisible());
        await tap('dialog [data-work=antigravity]');
        assert.deepEqual(await page.evaluate(()=>sent.at(-1)),{type:'work',id:'antigravity'});
        await page.setViewportSize({width:1280,height:720});
        await el('main.pad').waitFor();
        await tap('[data-detail=pc]');
        await tap('[data-action=phone]');
        await tap('[data-close]');
        assert.equal(await el('html').getAttribute('data-handset'),'landscape');
        await page.evaluate(()=>receive({type:'config',theme:'dark',full:true,displays:[{index:0,current:true}],paths:{},bindable:[]}));
        await el('main.pad').waitFor();
        assert.equal(await el('.key').count(),6);
        console.log('Phone layouts',cases,'failed',errors.length,JSON.stringify(errors).slice(0,1800));
        assert.equal(errors.length,0);
        // Test the largest type setting in the real embedded USB page on phones and tablets.
        let enlarged=0;
        await page.evaluate(readings);
        for(const [width,height] of [[428,926],[926,428],[390,844],[844,390],[812,375],[1194,834],[834,1194],[1024,768],[768,1024]]){
            await page.setViewportSize({width,height});
            const device=Math.min(width,height)<500?'iphone':'ipad';
            for(const face of ['system','mono','serif','gothic'])for(const mode of ['A','B','C']){
                const layout={device,mode,revision:String(++enlarged),size:120,face};
                const issues=await page.evaluate(async layout=>{
                    receive({type:'config',theme:'dark',full:true,displays:[{index:1,current:true}],bindable:[],paths:{},layout});
                    const now=Math.floor(Date.now()/1000);
                    receive({type:'limits',id:'claude',value:{updated:now,shortLeft:100,
                        shortReset:layout.face==='mono'?now+12480:null,shortMinutes:300,weekLeft:45,weekReset:now+414000}});
                    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                    const bad=[];
                    for(const b of document.querySelectorAll('main button,main input,.periodCell,.quota,.resetTime,.key>span:last-child,.matrix,.modelLine,.media')){
                        const r=b.getBoundingClientRect();if(!r.width)continue;
                        if(r.left<-1||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1||
                           b.scrollWidth>b.clientWidth+2||b.scrollHeight>b.clientHeight+3||
                           (b.matches('.layout button')&&(r.width<43.8||r.height<43.8)))bad.push([b.className,b.innerText.slice(0,28),b.clientWidth,b.scrollWidth,b.clientHeight,b.scrollHeight]);
                    }
                    return bad;
                },layout);
                if(issues.length)errors.push([width,height,face,mode,issues]);
            }
        }
        console.log('USB large type',enlarged,'failed',errors.length,JSON.stringify(errors.slice(0,3)));
        assert.equal(errors.length,0);
    }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
