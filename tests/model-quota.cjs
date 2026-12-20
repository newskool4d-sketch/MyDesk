'use strict';
// Synthetic samples only. Verify all four independent model/period buckets.
const {chromium}=require(process.env.MYDESK_PLAYWRIGHT||'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
const out=path.join(root,'obj','design-preview-v9');
fs.mkdirSync(out,{recursive:true});
const html=fs.readFileSync(path.join(root,'obj','dashboard.html'),'utf8');
function mock(){
    window.sent=[];
    window.chrome=window.chrome||{};
    Object.defineProperty(window.chrome,'webview',{value:{
        postMessage(m){sent.push(m)},addEventListener(_,fn){window.receive=data=>fn({data})}
    }});
}
(async()=>{
    const browser=await chromium.launch({headless:true});
    try{
        const p=await browser.newPage({hasTouch:true});
        p.setDefaultTimeout(6000);
        const errors=[];
        p.on('pageerror',e=>errors.push(e.message));
        p.on('request',()=>errors.push('Unexpected request'));
        const ag=p.locator('[data-detail="Antigravity"]');
        let cases=0;
        for(const [width,height] of [[1194,834],[428,926],[768,600],[360,705],[390,800],[1024,690],[1210,834],[2388,1668],[1284,2778]]){
            await p.setViewportSize({width,height});
            await p.goto('about:blank');
            await p.setContent(html.replace('<script>','<script>('+mock.toString()+')();'));
            await p.evaluate(()=>{
                const now=Math.floor(Date.now()/1000);
                const limit=(id,value)=>receive({type:'limits',id,value});
                const pair=(group,period,remaining,reset)=>({group,period,remaining,reset});
                window.snapshot={source:'SPECTRA CLI',updated:now-240,reason:'',quotas:[
                    pair('claude-gpt','weekly',0,null),pair('gemini','rolling',100,now+4900),
                    pair('gemini','weekly',96.95,now+193561),pair('claude-gpt','rolling',37,null)]};
                window.applyAG=value=>limit('antigravity',value);
                receive({type:'config',full:true,bindable:[],displays:[],paths:{}});
                for(let i=0;i<30;i++)receive({type:'sample',fields:{
                    ram:64+Math.round(4*Math.sin(i*.48)),usedGB:10.6,totalGB:15.7,availableGB:5.1,
                    cpu:28+Math.round(9*Math.sin(i*.75))+[0,11,3,16,1][i%5],gpu:32+Math.round(20*Math.cos(i*.34)),
                    cores:8,running:['Codex','Claude','Antigravity']},sound:{volume:45,muted:false,micMuted:false}});
                limit('codex',{weekLeft:38,weekReset:now+492484,updated:now});
                limit('claude',{shortLeft:74,shortMinutes:300,shortReset:now+1800,weekLeft:31,weekReset:now+85185,updated:now-480});
                applyAG(snapshot);
            });
            const theme=p.locator('[data-theme-switch]');
            const current=()=>p.locator('html').getAttribute('data-theme');
            assert.equal(await current(),'light');
            for(const palette of ['light','dark']){
              if(palette==='dark'){
                await theme.tap();
                assert.deepEqual(await p.evaluate(()=>sent.at(-1)),{type:'theme',id:'dark'});
              }
              const suffix=palette==='dark'?'-dark':'';
              for(const mode of 'ABC'){
                await p.locator('[data-mode='+mode+']').tap();
                assert.equal(await ag.count(),1);
                assert.equal(await current(),palette);
                assert.match(await theme.getAttribute('aria-label'),palette==='dark'?/라이트/:/다크/);
                if(mode==='B'){
                    for(const [service,labels] of [['Claude',['5시간','주간']],['Codex',['주간']]]){
                        const item=p.locator('[data-detail='+service+']');
                        assert.equal(await item.locator('.title').innerText(),service);
                        assert.deepEqual(await item.locator('.periodName').allInnerTexts(),labels);
                    }
                }
                const data=await ag.locator('.modelLine').evaluateAll(lines=>lines.map(l=>[l.dataset.model,...Array.from(l.querySelectorAll('strong'),s=>s.textContent)]));
                assert.deepEqual(data,[['gemini','100%','97%'],['claude-gpt','37%','0%']]);
                const bad=await p.evaluate(()=>{
                    const out=[];
                    if(document.querySelectorAll('.resetTime[data-reset]').length!==5 ||
                       document.querySelectorAll('.resetTime.unknown').length!==2)out.push('missing countdown');
                    for(const el of document.querySelectorAll('.resetTime')){
                        const rect=el.getBoundingClientRect(), button=el.closest('button').getBoundingClientRect();
                        if(rect.width<20||rect.height<10||rect.left<button.left-1||rect.right>button.right+1||
                           rect.top<button.top-1||rect.bottom>button.bottom+1)out.push(['timer bounds',el.innerText]);
                    }
                    for(const el of document.querySelectorAll('button,.matrix,.matrixTop,.modelLine,.modelHead,.periodCell,.service,.grid,.deck,.panel,.layout,.row,header,.media,.title,.reading,.quota,.resetTime,.wideNumbers')){
                        const r=el.getBoundingClientRect();
                        if(!r.width)continue;
                        if(el.scrollWidth>el.clientWidth+2||el.scrollHeight>el.clientHeight+3||r.bottom>innerHeight+1||r.right>innerWidth+1||el.tagName==='BUTTON'&&r.height<42)
                            out.push([el.className,el.dataset.detail,el.clientWidth,el.scrollWidth,el.clientHeight,el.scrollHeight,Math.round(r.bottom)]);
                    }
                    // Check rendered foreground against its nearest solid surface.
                    const channels=c=>c.match(/[\d.]+/g).map(Number);
                    function luminance(rgb){
                        const [r,g,b]=rgb.map(n=>n<=10?n/3294.6:((n/255+.055)/1.055)**2.4);
                        return .2126*r+.7152*g+.0722*b;
                    }
                    for(const el of document.querySelectorAll('.key,.title,.periodCell strong,.matrixTop span,.num,.modelLine>span:first-child,.measured,.tabs button,.layout button,.reading b,.reading span,.resetTime,.periodName')){
                        if(!el.clientWidth||getComputedStyle(el).visibility==='hidden')continue;
                        let node=el,bg;
                        while(node){
                            bg=channels(getComputedStyle(node).backgroundColor);
                            if(bg[3]===undefined||bg[3]===1)break;
                            node=node.parentElement;
                        }
                        const front=luminance(channels(getComputedStyle(el).color)),back=luminance(bg);
                        const ratio=(Math.max(front,back)+.05)/(Math.min(front,back)+.05);
                        if(ratio<4.5) out.push(['contrast',el.className,el.textContent.trim().slice(0,18),ratio.toFixed(2)]);
                    }
                    const age=document.querySelector('.strip .models .measured');
                    const col=document.querySelector('.strip .matrixTop span:nth-child(2)');
                    if(age&&col&&age.getBoundingClientRect().right>col.getBoundingClientRect().right-24&&Math.abs(age.getBoundingClientRect().top-col.getBoundingClientRect().top)<12)out.push('overlapping labels');
                    return out;
                });
                if(bad.length)errors.push([width,mode,palette,bad]);
                if([1194,428,360,768,2388].includes(width))await p.screenshot({path:path.join(out,width+mode+suffix+'.png')});
                if([1194,428].includes(width)){
                    await ag.tap();
                    assert.deepEqual(await p.evaluate(()=>sent.at(-1)),{type:'check',id:'antigravity'});
                    assert.match(await p.locator('dialog').innerText(),/지금 한도 조회/);
                    assert.match(await p.locator('dialog').innerText(),/96\.95%/);
                    assert.match(await p.locator('dialog').innerText(),/초기화 시각 미제공/);
                    if(mode==='A')await p.screenshot({path:path.join(out,width+'-details'+suffix+'.png')});
                    await p.locator('[data-limits=antigravity]').tap();
                    assert.deepEqual(await p.evaluate(()=>sent.at(-1)),{type:'limits',id:'antigravity'});
                    await p.evaluate(()=>receive({type:'cooldown',id:'antigravity',seconds:30}));
                    assert.equal(await p.locator('[data-limits=antigravity]').isDisabled(),true);
                    assert.match(await p.locator('dialog').innerText(),/초 후 다시 조회/);
                    await p.evaluate(()=>receive({type:'pending',id:'antigravity'}));
                    assert.match(await p.locator('dialog').innerText(),/조회 중/);
                    await p.evaluate(()=>applyAG({...snapshot,source:'Antigravity CLI',quotas:[snapshot.quotas[2]]}));
                    assert.equal(await p.locator('[data-limits=antigravity]').isEnabled(),true);
                    assert.match(await p.locator('dialog .entry').allInnerTexts().then(s=>s.join(' ')),/Antigravity CLI/);
                    assert.doesNotMatch(await p.locator('dialog').innerText(),/37%/);
                    await p.locator('dialog [data-work=antigravity]').tap();
                    assert.deepEqual(await p.evaluate(()=>sent.at(-1)),{type:'work',id:'antigravity'});
                    await p.evaluate(()=>applyAG({reason:'<img> 기록 없음'}));
                    assert.match(await ag.innerText(),/이전 값/);
                    await p.evaluate(()=>applyAG({...snapshot,quotas:[{...snapshot.quotas[1],reset:1}]}));
                    assert.equal(await ag.locator('strong').count(),0);
                    await p.evaluate(()=>applyAG({...snapshot,updated:Date.now()/1000-86401}));
                    assert.equal(await ag.locator('strong').count(),0);
                    await p.evaluate(()=>applyAG(snapshot));
                }
                cases++;
              }
            }
            await theme.tap();
            assert.equal(await current(),'light');
            assert.deepEqual(await p.evaluate(()=>sent.at(-1)),{type:'theme',id:'light'});
            await p.evaluate(()=>receive({type:'config',theme:'dark',displays:[],paths:{},bindable:[]}));
            assert.equal(await current(),'dark');
            await p.evaluate(()=>receive({type:'config',theme:'unsupported',displays:[],paths:{},bindable:[]}));
            assert.equal(await current(),'dark');
        }
        console.log('Model limit layouts:',cases,'errors:',JSON.stringify(errors).slice(0,1800));
        assert.equal(errors.length,0);
    }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
