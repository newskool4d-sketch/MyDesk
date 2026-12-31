'use strict';
// Real menu handlers, local page assets and mock responses only. Never start the PC bridge or QR server.
const {chromium,webkit}=require(process.env.MYDESK_PLAYWRIGHT||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f));
const target='a'.repeat(32);
const state={platform:'Windows',kind:'iphone',mode:'A',theme:'dark',size:100,face:'system',
    controls:['mute','volume'],stats:{cpu:24,ram:39,running:[]},sound:{volume:20,muted:false},
    usage:false,quotas:{},favorites:[],buttons:[],boards:{},revisions:{}};

async function check(browser,qr){
    // WebKit blocks navigation in offline mode before our all-requests route can fulfill it.
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,offline:!qr});
    page.setDefaultTimeout(5000);
    const calls=[],errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    function reply(op,args){
        calls.push({op,args});
        if(op==='catalog')return {ok:true,data:{enabled:true,phrases:[],sets:[],apps:[]}};
        if(op==='windows')return {ok:true,data:[{id:target,app:'excel',label:'Excel 1'}]};
        if(op==='window')return args.action==='left'?{ok:true,data:{message:'왼쪽 처리 완료'}}:{ok:false,error:'대상 창이 닫혔습니다.'};
        errors.push('Unexpected operation '+op);
        return {ok:false};
    }
    if(qr){
        const origin='https://mydesk.invalid';
        const assets=require('../wireless/server.cjs').loadAssets(false);
        await page.route('**/*',async route=>{
            const request=route.request(),url=new URL(request.url()),name=url.pathname.slice(1)||'deck.html';
            if(url.origin===origin){
                if(name==='api/state')return route.fulfill({json:state});
                if(name==='api/tools'&&request.method()==='POST'){
                    const {op,args}=request.postDataJSON();
                    return route.fulfill({json:reply(op,args)});
                }
                const asset=assets.get('/'+name);
                if(asset)return route.fulfill({body:asset.data,contentType:asset.type+';charset=utf-8'});
            }
            errors.push(name);await route.abort();
        });
        await page.goto(origin+'/');
        await page.locator('#app').waitFor();
    }else{
        page.on('request',request=>errors.push(request.url()));
        await page.exposeFunction('replyTool',reply);
        await page.evaluate(()=>{
            window.chrome=window.chrome||{};
            window.unexpected=[];
            Object.defineProperty(window.chrome,'webview',{value:{
                addEventListener(_,fn){window.receive=data=>fn({data})},
                async postMessage({type,id,args,request}){
                    if(type==='tools'){
                        const data=await window.replyTool(id,args);
                        receive({type:'toolsResult',request:'wrong-id',ok:false,error:'stale reply'});
                        receive({type:'toolsResult',request,...data});
                    }else if(!['ready','configure'].includes(type))unexpected.push(type);
                }
            }});
        });
        await page.setContent(read('obj/dashboard.html').toString());
        await page.evaluate(()=>receive({type:'config',full:true,theme:'dark',phoneOrientation:'portrait',
            layout:{mode:'A',device:'iphone',revision:'1'},displays:[{index:1,current:true,width:390,height:844}],
            paths:{},bindable:[],buttons:[]}));
    }
    const tap=s=>page.locator(s).tap();
    const paths=qr?['#library','#settings']:['.brand','[data-detail=pc]'];
    for(const [i,entry] of paths.entries()){
        if(i&&!qr)await tap('header [data-orientation]');
        const before=calls.length;
        await tap(entry);
        await tap('dialog[open] [data-desk-tools]');
        const modal=page.locator('#mdTools[open]');
        await modal.locator('[data-window]').selectOption(target);
        assert.equal(await page.locator('dialog[open]').count(),1);
        const action=i?'right':'left';
        await tap('#mdTools [data-action-id='+action+']');
        await modal.getByText(i?'대상 창이 닫혔습니다.':'왼쪽 처리 완료',{exact:true}).waitFor();
        assert.deepEqual(calls.slice(before),[{op:'catalog',args:{}},{op:'windows',args:{}},
            {op:'window',args:{id:target,action}}]);
        await tap('#mdTools [data-tool=close]');
        assert.equal(await page.locator('dialog[open]').count(),0);
        await page.locator(entry).waitFor();
        assert.equal(await page.locator('button[data-mode=A]').getAttribute('aria-pressed'),'true');
    }
    if(!qr){
        assert.equal(await page.locator('html').getAttribute('data-handset'),'landscape');
        assert.deepEqual(await page.evaluate(()=>unexpected),[]);
    }
    assert.deepEqual(errors,[]);
    await page.close();
    console.log(qr?'QR':'USB','library and settings, success, failure, return passed');
}
(async()=>{
    const safari=process.argv[2]==='webkit';
    const browser=await (safari?webkit:chromium).launch({headless:true});
    try{for(const qr of safari?[true]:[false,true])await check(browser,qr)}
    finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
