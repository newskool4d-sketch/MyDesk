'use strict';
// Integration check with an in-memory bridge only. No Windows input or account requests.
const {chromium}=require(process.env.MYDESK_PLAYWRIGHT||'playwright');
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
const output=path.join(root,'test-output');
fs.mkdirSync(output,{recursive:true});
const pageText=fs.readFileSync(path.join(root,'obj','dashboard.html'),'utf8');
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const p=await browser.newPage({hasTouch:true});
  p.setDefaultTimeout(3500);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  p.on('request',r=>errors.push(r.url().split(':')[0]));
  const fakeBridge=()=>{
   window.chrome=window.chrome||{};
   Object.defineProperty(window.chrome,'webview',{value:{
    postMessage(m){window.sent.push(m)},addEventListener(_,fn){window.receive=data=>fn({data})}
   }});
   window.sent=[];
  };
  let cases=0;
  for(const [width,height] of [[1194,834],[1210,834],[1024,690],[768,600],[428,926],[390,800],[360,705],[1284,2778],[2388,1668]]){
   await p.setViewportSize({width,height});
   await p.goto('about:blank');
   await p.setContent(pageText.replace('<script>','<script>('+fakeBridge.toString()+')();'));
   if(!await p.locator('.key').count())throw Error('No UI '+JSON.stringify(errors));
   assert.equal(await p.evaluate(()=>sent[0].type),'ready');
   assert.equal(await p.locator('[data-mode=A]').getAttribute('aria-pressed'),'true');
   await p.keyboard.press('Escape');
   assert.equal(await p.evaluate(()=>sent.at(-1).type),'escape');
   assert.ok(!await p.locator('[data-detail=RAM]').innerText().then(t=>t.includes('%')));
   await p.evaluate(()=>{
    const now=Math.floor(Date.now()/1000);
    receive({type:'config',full:false,displays:[{index:0,primary:true,current:true,width:1194,height:834}],paths:{},bindable:['hwp','antigravity']});
    for(let i=0;i<30;i++)receive({type:'sample',fields:{ram:52+i%5,usedGB:17.9,totalGB:32,availableGB:14.1,cpu:18+i%6,gpu:null,cores:8,running:['Codex','HWP'],processes:[{name:'<app>',mb:1300}]},sound:{volume:45,muted:false,micMuted:false}});
    receive({type:'limits',id:'codex',value:{shortLeft:0,shortMinutes:300,shortReset:now+2000,weekLeft:12,weekReset:now+90000,updated:now}});
    receive({type:'limits',id:'claude',value:{shortLeft:75,shortMinutes:300,shortReset:now-1,weekLeft:null,updated:now-500}});
   });
   const nums=(width<736||height>width*1.65)?[9,12,3]:[12,18,6];
   for(let i=0;i<3;i++){
    const v='ABC'[i];
    await p.locator('[data-mode='+v+']').tap();
    assert.equal(await p.locator('.key').count(),nums[i]);
    await p.evaluate(()=>{
     const now=Math.floor(Date.now()/1000);
     receive({type:'limits',id:'codex',value:{shortLeft:null,shortReset:null,shortMinutes:null,weekLeft:63,weekReset:now+86400,updated:now}});
    });
    const weekly=await p.locator('[data-detail=Codex]').innerText();
    assert.match(weekly,/주간/);
    assert.match(weekly,/63%/);
    assert.doesNotMatch(weekly,/단기|5시간|이전 값/);
    const workIds=['codex','antigravity','claude'];
    assert.deepEqual(await p.locator('.key[data-work]').evaluateAll(keys=>keys.map(k=>k.dataset.launch)),workIds);
    if([1194,428].includes(width)){
     for(const id of workIds){
      await p.locator('.key[data-launch='+id+']').tap();
      assert.deepEqual(await p.evaluate(()=>sent.at(-1)),{type:'work',id});
     }
    }
    const bad=await p.evaluate(()=>[...document.querySelectorAll('button,.grid,.deck,.panel,.layout,.row,header,.quota,.media')].filter(e=>e.clientWidth&&(e.scrollWidth>e.clientWidth+2||e.scrollHeight>e.clientHeight+3||e.tagName==='BUTTON'&&e.clientHeight<42)).map(el=>[el.className,el.textContent.trim().slice(0,20),el.clientWidth,el.scrollWidth,el.clientHeight,el.scrollHeight]));
    if(bad.length)errors.push([width,v,bad]);
    assert.equal(await p.evaluate(()=>document.body.scrollWidth),width);
    if([1194,428].includes(width))await p.screenshot({path:path.join(output,'fixture-'+width+v+'.png')});
    await p.locator('[data-detail=RAM]').tap();
    assert.match(await p.locator('dialog').innerText(),/<app>/);
    assert.equal(await p.locator('dialog app').count(),0);
    await p.locator('[data-close]').tap();
    await p.locator('[data-detail=Codex]').tap();
    assert.match(await p.locator('dialog').innerText(),/주간 잔여\s*63%/);
    assert.doesNotMatch(await p.locator('dialog').innerText(),/단기 잔여|5시간 잔여/);
    await p.evaluate(()=>{
     const now=Math.floor(Date.now()/1000);
     receive({type:'limits',id:'codex',value:{shortLeft:0,shortMinutes:300,shortReset:now+2000,weekLeft:12,weekReset:now+90000,updated:now}});
    });
    assert.match(await p.locator('dialog').innerText(),/\b0%/);
    await p.locator('[data-limits=codex]').tap();
    assert.equal(await p.evaluate(()=>sent.at(-1).type),'limits');
    await p.keyboard.press('Escape');
    await p.locator('[data-detail=Claude]').tap();
    assert.ok(!(await p.locator('dialog').innerText()).includes('75%'));
    await p.keyboard.press('Escape');
    cases++;
   }
   await p.keyboard.press('ArrowRight');
   assert.equal(await p.locator('[data-mode=A]').getAttribute('aria-pressed'),'true');
   if(width===1194||width===428){
    const codex=p.locator('.ai[data-detail=Codex]'),claude=p.locator('.ai[data-detail=Claude]');
    await p.evaluate(()=>{
     receive({type:'limits',id:'claude',value:{reason:'Claude Code 상태 표시줄 연동이 필요합니다.'}});
     receive({type:'pending',id:'codex'});
    });
    assert.match(await claude.innerText(),/연동 필요/);
    assert.match(await codex.innerText(),/조회 중/);
    await p.evaluate(()=>receive({type:'limits',id:'codex',value:{reason:'테스트 오류 <img>'}}));
    assert.match(await codex.innerText(),/이전 값/);
    assert.match(await codex.innerText(),/\b0%/);
    await codex.tap();
    assert.match(await p.locator('dialog').innerText(),/테스트 오류 <img>/);
    assert.equal(await p.locator('dialog img').count(),0);
    await p.evaluate(()=>receive({type:'notice',message:'Codex 사용량은 30초 간격으로 갱신할 수 있습니다.'}));
    assert.match(await p.locator('dialog').innerText(),/30초/);
    await p.evaluate(()=>{
     const now=Math.floor(Date.now()/1000), value={shortLeft:42,shortReset:now+300,weekLeft:68,weekReset:now+900,updated:now};
     for(const id of ['codex','claude'])receive({type:'limits',id,value});
    });
    assert.doesNotMatch(await p.locator('dialog').innerText(),/30초|테스트 오류|이전 값/);
    await p.keyboard.press('Escape');
    assert.match(await claude.innerText(),/42%/);
    assert.match(await codex.innerText(),/68%/);
   }
   for(const name of ['Antigravity','Antigravity IDE','']){
    await p.evaluate(n=>receive({type:'sample',fields:{running:[n]},sound:{volume:45,muted:false,micMuted:false}}),name);
    assert.equal(await p.locator('.key[data-launch=antigravity] .lamp').isVisible(),!!name);
   }
   await p.locator('[data-detail=library]').tap();
   const original='hwp excel ppt explorer codex claude obsidian chatgpt capture calc search calendar browser note taskmgr clipboard clock settings'.split(' ');
   const library=p.locator('dialog .library button');
   assert.deepEqual(await library.evaluateAll(keys=>keys.map(k=>k.dataset.work||k.dataset.launch).sort()),[...original,'antigravity'].sort());
   assert.deepEqual(await library.evaluateAll(keys=>keys.filter(k=>k.clientWidth<42||k.clientHeight<42||k.scrollWidth>k.clientWidth+2).map(k=>k.textContent)),[]);
   await p.locator('dialog [data-launch=settings]').tap();
   assert.deepEqual(await p.evaluate(()=>sent.at(-1)),{type:'launch',id:'settings'});
   assert.equal(await p.locator('dialog').isVisible(),false);
   await p.locator('.key[data-launch=hwp]').tap();
   assert.deepEqual(await p.evaluate(()=>sent.at(-1)),{type:'launch',id:'hwp'});
   await p.evaluate(()=>receive({type:'foreground',profile:'excel'}));
   await p.locator('[data-shortcut=filter]').tap();
   assert.deepEqual(await p.evaluate(()=>sent.at(-1)),{type:'shortcut',profile:'excel',id:'filter'});
   await p.locator('[data-media=mic]').tap();
   assert.equal(await p.evaluate(()=>sent.at(-1).id),'mic');
   await p.locator('[data-detail=pc]').tap();
   await p.locator('[data-detail=apps]').tap();
   await p.locator('[data-bind=antigravity]').tap();
   assert.deepEqual(await p.evaluate(()=>sent.at(-1)),{type:'bind',id:'antigravity'});
   await p.locator('[data-bind=hwp]').tap();
   assert.equal(await p.evaluate(()=>sent.at(-1).type),'bind');
   await p.keyboard.press('Escape');
  }
  console.log('UI cases',cases,'errors',JSON.stringify(errors).slice(0,1200));
  assert.equal(errors.length,0);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
