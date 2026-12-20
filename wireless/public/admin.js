'use strict';
const el=id=>document.getElementById(id);
const key=location.hash.slice(1)||sessionStorage.getItem('manager');
history.replaceState(null,'','/');
if(key)sessionStorage.setItem('manager',key);
let lastQR='',lastList='',lastIPs='',ending=false,seq=0,confirming=false;
function label(kind){return {iphone:'iPhone',ipad:'iPad',phone:'휴대폰',tablet:'태블릿'}[kind]}
function render(s){
    if(s.exiting){
        ending=true;el('online').hidden=el('setup').hidden=true;el('sub').textContent='무선 도구를 종료했습니다. 이 창을 닫아 주세요.';
        el('flag').textContent='종료';el('flag').className='';el('exit').disabled=true;sessionStorage.removeItem('manager');return;
    }
    const on=!!s.url;
    el('sub').textContent=s.platform+'  ·  '+(on?'같은 네트워크의 등록된 기기만 연결할 수 있습니다.':'이 컴퓨터에서만 관리 화면이 열려 있습니다.');
    el('online').hidden=!on;el('setup').hidden=on;
    el('flag').textContent=on?'연결 대기 중':'무선 꺼짐';el('flag').className=on?'live':'';
    if(!on){
        if(lastIPs!==s.addresses.join()||!s.addresses.length){
            lastIPs=s.addresses.join();
            el('ip').replaceChildren(...s.addresses.map(ip=>new Option(ip,ip)));
        }
        el('empty').hidden=!!s.addresses.length;el('enable').disabled=!s.addresses.length;
        return;
    }
    el('url').textContent=s.url;el('fingerprint').textContent=s.fingerprint;
    el('usage').checked=s.usage;
    el('scan').hidden=!s.qr;el('confirm').hidden=!s.pending;el('cancel').hidden=!s.qr&&!s.pending;
    el('generate').hidden=!!s.qr||!!s.pending;
    if(lastQR!==s.qr){el('qr').innerHTML=s.qr||'';lastQR=s.qr}
    el('manual').textContent=s.manual||'';
    if(s.qr)el('timer').textContent=Math.max(0,Math.ceil((s.expires-Date.now())/1000))+'초';
    if(s.pending){
        el('prompt').textContent=label(s.pending.kind)+' 화면의 6자리 코드를 입력하세요. 직접 요청한 기기만 승인하세요.';
        if(!confirming){el('pin').value='';el('pin').focus()}
    }
    confirming=!!s.pending;
    const live=s.devices.filter(d=>d.online).length;
    if(live)el('flag').textContent=live+'대 연결됨';
    el('count').textContent=s.devices.length+' / 12';
    el('invite').disabled=s.devices.length>=12;
    if(lastList===JSON.stringify(s.devices))return;
    lastList=JSON.stringify(s.devices);el('devices').replaceChildren();
    if(!s.devices.length)el('devices').append(Object.assign(document.createElement('p'),{textContent:'아직 등록한 기기가 없습니다.'}));
    for(const d of s.devices){
        const row=document.createElement('div'),text=document.createElement('div'),sub=document.createElement('small'),revoke=document.createElement('button');
        row.className='device';text.textContent=label(d.kind)+' · '+d.id.slice(0,4);
        sub.textContent=(d.online?'연결됨':'오프라인')+' · '+d.mode+'형 · '+(d.theme==='dark'?'다크':'라이트');
        text.append(sub);revoke.textContent='등록 해제';revoke.className='plain';
        revoke.onclick=()=>{if(confirm(text.firstChild.textContent+' 등록을 해제할까요?'))call('revoke',{id:d.id})};
        row.append(text,revoke);el('devices').append(row);
    }
}
let acting=false;
async function call(op,b={}){
    if(ending||acting)return;
    if(op!=='status')acting=true;
    const n=++seq;
    try{
        const res=await fetch('/api/'+op,{method:'POST',headers:{'Content-Type':'application/json','X-MyDesk':'1',Authorization:'Bearer '+key},body:JSON.stringify(b)});
        if(!res.ok)throw Error(op==='approve'?'코드 또는 등록 시간을 확인하세요.':'연결할 수 없습니다. 앱을 다시 열거나 네트워크와 포트를 확인하세요.');
        const s=await res.json();
        if(n===seq){render(s);if(op!=='status')el('alert').textContent=''}
    }catch(e){if(n===seq)el('alert').textContent=e.message}
    finally{if(op!=='status')acting=false}
}
for(const op of ['invite','stop','cancel','exit'])el(op).onclick=()=>call(op);
el('confirm').onsubmit=e=>{e.preventDefault();call('approve',{code:el('pin').value})};
el('enable').onclick=()=>call('enable',{address:el('ip').value});
el('usage').onchange=()=>call('usage',{enabled:el('usage').checked});
call('status');setInterval(()=>call('status'),1600);
