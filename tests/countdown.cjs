'use strict';
// Only the built page, a fake clock and in-memory quota messages. No service calls.
const {chromium}=require(process.env.MYDESK_PLAYWRIGHT||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'..','obj','dashboard.html'),'utf8');

function bridge(){
    window.chrome=window.chrome||{};
    window.sent=[];
    Object.defineProperty(window.chrome,'webview',{value:{
        postMessage(message){window.sent.push(message.type)},
        addEventListener(_,fn){window.receive=data=>fn({data})}
    }});
    window.limit=(id,value)=>window.receive({type:'limits',id,value});
}

(async()=>{
    const browser=await chromium.launch({headless:true});
    try{
        const now=1900000000,day=86400,errors=[];
        for(const mode of 'ABC'){
            const page=await browser.newPage({viewport:{width:1194,height:834},offline:true});
            page.on('pageerror',e=>errors.push(e.message));
            page.on('request',()=>errors.push('Unexpected network request'));
            await page.clock.install({time:new Date((now-600)*1000)});
            await page.clock.pauseAt(new Date(now*1000));
            await page.setContent(html.replace('<script>','<script>('+bridge.toString()+')();'));
            await page.evaluate(({mode,now,day})=>{
                document.querySelector('[data-mode='+mode+']').click();
                limit('codex',{updated:now,weekLeft:38,weekReset:now+2*day+3600});
                limit('claude',{updated:now,shortLeft:61,shortMinutes:300,shortReset:now+16,
                    weekLeft:24,weekReset:now+3*day+3600});
                limit('antigravity',{updated:now,source:'Antigravity CLI',quotas:[
                    {group:'claude-gpt',period:'weekly',remaining:0,reset:null},
                    {group:'gemini',period:'weekly',remaining:76,reset:now+4*day+3600},
                    {group:'gemini',period:'rolling',remaining:93,reset:now+27}
                ]});
            },{mode,now,day});
            const panel=name=>page.locator('[data-detail='+name+']');
            const codex=panel('Codex'),claude=panel('Claude'),ag=panel('Antigravity');
            const gemini=ag.locator('[data-model=gemini]'),other=ag.locator('[data-model=claude-gpt]');
            const timer=(node,seconds)=>node.locator('.resetTime[data-reset="'+(now+seconds)+'"]');
            const deadlines=async node=>node.locator('.resetTime[data-reset]').evaluateAll(
                els=>els.map(el=>Number(el.dataset.reset)));
            assert.deepEqual(await deadlines(codex),[now+2*day+3600]);
            assert.deepEqual(await deadlines(claude),[now+16,now+3*day+3600]);
            assert.deepEqual(await deadlines(gemini),[now+27,now+4*day+3600]);
            assert.equal(await other.locator('.resetTime').count(),1);
            assert.match(await other.locator('.resetTime.unknown').innerText(),/미제공/);
            assert.match(await other.innerText(),/\b0%/);
            for(const [node,days] of [[codex,2],[claude,3],[gemini,4]]){
                const weekly=timer(node,days*day+3600);
                assert.ok(await weekly.isVisible(),mode+' weekly');
                assert.match(await weekly.innerText(),new RegExp(days+'\\s*일'));
            }
            // A failed refresh retains the original deadline, including the time already spent.
            await page.evaluate(()=>{
                limit('claude',{reason:'offline'});
                limit('antigravity',{reason:'offline'});
            });
            assert.match(await timer(claude,16).innerText(),/16/);
            assert.match(await timer(gemini,27).innerText(),/27/);
            await page.clock.runFor(3000);
            assert.match(await timer(claude,16).innerText(),/13/);
            assert.match(await timer(gemini,27).innerText(),/24/);
            await page.clock.runFor(14000);
            assert.deepEqual(await deadlines(claude),[now+3*day+3600]);
            assert.doesNotMatch(await claude.innerText(),/61%/);
            assert.match(await claude.innerText(),/24%/);
            assert.ok(await timer(gemini,27).isVisible());
            await page.clock.runFor(11000);
            assert.deepEqual(await deadlines(gemini),[now+4*day+3600]);
            assert.doesNotMatch(await gemini.innerText(),/93%/);
            assert.match(await gemini.innerText(),/76%/);
            // A new server measurement replaces the old deadline without opening a detail sheet.
            await page.evaluate(now=>limit('codex',{updated:now+28,weekLeft:99,weekReset:now+67}),now);
            assert.deepEqual(await deadlines(codex),[now+67]);
            assert.match(await timer(codex,67).innerText(),/39/);
            await page.evaluate(now=>limit('claude',{updated:now-270,shortLeft:100,shortMinutes:300,shortReset:null,weekLeft:42,weekReset:now+800}),now);
            assert.match(await claude.innerText(),/5시간/);
            assert.match(await claude.innerText(),/100%/);
            assert.deepEqual(await deadlines(claude),[now+800]);
            await page.clock.runFor(3000);
            assert.doesNotMatch(await claude.innerText(),/100%/);
            assert.match(await claude.innerText(),/42%/);
            assert.deepEqual(await page.evaluate(()=>window.sent),['ready']);
            assert.equal(await page.locator('dialog[open]').count(),0);
            await page.close();
        }
        assert.deepEqual(errors,[]);
        console.log('PASS A/B/C reset countdown, independent expiry, missing times and refresh');
    }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
