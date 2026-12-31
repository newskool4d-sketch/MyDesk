'use strict';
const el=id=>document.getElementById(id);
const key=location.hash.slice(1)||sessionStorage.getItem('manager');
history.replaceState(null,'','/');
if(key)sessionStorage.setItem('manager',key);
let lastQR='',lastList='',lastIPs='',ending=false,seq=0,confirming=false;
let lastArchives='',lastOptions='';
const archivedName=d=>label(d.kind)+' · '+d.id.slice(0,8)+' · '+new Date(d.until).toLocaleDateString('ko-KR')+' 만료';
const deletion='프로필, 즐겨찾기, 화면 설정이 영구 삭제됩니다.';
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
        const options=JSON.stringify([s.addresses,s.names]);
        if(lastIPs!==options){
            lastIPs=options;
            const selected=el('ip').value;
            el('ip').replaceChildren(...s.addresses.map((ip,i)=>new Option(s.names?.[i]?s.names[i]+' · '+ip:ip,ip)));
            if(s.addresses.includes(selected))el('ip').value=selected;
        }
        el('empty').hidden=!!s.addresses.length;el('enable').disabled=!s.addresses.length;
        return;
    }
    el('url').textContent=s.url;el('fingerprint').textContent=s.fingerprint;
    el('usage').checked=s.usage;
    el('scan').hidden=!s.qr;el('confirm').hidden=!s.pending||s.pending.approved;el('cancel').hidden=!s.qr&&!s.pending;
    const progress=s.pending?.approved?'승인했습니다. 휴대 기기에서 MyDesk를 열어 두세요.':s.qr&&({
        waiting:'QR을 스캔해 브라우저에서 여세요. 아직 페이지 요청이 없습니다. 이 상태가 계속되면 Wi-Fi와 PC 주소, 인증서 확인 화면을 점검하세요.',
        page:'페이지 요청을 받았습니다. 기기에서 등록 화면을 불러오는 중입니다.',
        register:'기기에서 ‘이 기기 등록’을 누른 뒤 표시되는 코드를 여기에 입력하세요.',
        registered:'이미 등록된 브라우저가 연결됐습니다. 새 기기를 추가하지 않으면 등록 취소를 누르세요.'
    })[s.stage];
    el('progress').hidden=!progress;
    if(progress&&el('progress').textContent!==progress)el('progress').textContent=progress;
    el('generate').hidden=!!s.qr||!!s.pending;
    if(lastQR!==s.qr){el('qr').innerHTML=s.qr||'';lastQR=s.qr}
    el('manual').textContent=s.manual||'';
    if(s.qr)el('timer').textContent=Math.max(0,Math.ceil((s.expires-Date.now())/1000))+'초';
    const archives=s.archives||[],archiveKey=JSON.stringify(archives);
    if(lastArchives!==archiveKey){
        lastArchives=archiveKey;el('archiveBox').hidden=!archives.length;
        el('archives').replaceChildren();
        for(const d of archives){
            const row=document.createElement('div'),del=document.createElement('button');
            row.className='device';row.textContent=archivedName(d);
            del.className='plain';del.textContent='설정 삭제';
            del.onclick=()=>{if(confirm(archivedName(d)+' 설정을 삭제할까요?\n'+deletion))call('revoke',{id:d.id})};
            row.append(del);el('archives').append(row);
        }
    }
    if(s.pending&&!s.pending.approved){
        const key=JSON.stringify(s.pending)+archiveKey;
        if(lastOptions!==key){
            lastOptions=key;
            const matches=archives.filter(d=>d.kind===s.pending.kind);
            el('restoreBox').hidden=!matches.length;
            el('restore').replaceChildren(new Option('새 설정으로 시작',''),...matches.map(d=>new Option(archivedName(d),d.id)));
        }
        el('prompt').textContent=label(s.pending.kind)+' 화면의 6자리 코드를 입력하세요. 직접 요청한 기기만 승인하세요.';
        if(!confirming){el('pin').value='';el('pin').focus()}
    }
    confirming=!!s.pending&&!s.pending.approved;
    const live=s.devices.filter(d=>d.online).length;
    if(live)el('flag').textContent=live+'대 연결됨';
    el('count').textContent=s.devices.length+' / 12';
    el('invite').disabled=s.devices.length>=12;
    if(lastList===JSON.stringify(s.devices))return;
    lastList=JSON.stringify(s.devices);el('devices').replaceChildren();
    if(!s.devices.length)el('devices').append(Object.assign(document.createElement('p'),{textContent:'아직 등록한 기기가 없습니다.'}));
    for(const d of s.devices){
        const row=document.createElement('div'),text=document.createElement('div'),sub=document.createElement('small'),revoke=document.createElement('button');
        row.className='device';text.textContent=label(d.kind)+' · '+d.id.slice(0,8);
        sub.textContent=(d.online?'연결됨':'오프라인')+' · '+d.mode+'형 · '+(d.theme==='dark'?'다크':'라이트');
        text.append(sub);revoke.textContent='등록 해제';revoke.className='plain';
        revoke.onclick=()=>{if(confirm(text.firstChild.textContent+' 등록을 해제할까요?\n'+deletion))call('revoke',{id:d.id})};
        row.append(text,revoke);el('devices').append(row);
    }
}
let acting=false,timer;
async function call(op,b={}){
    if(ending||acting)return;
    clearTimeout(timer);
    if(op!=='status')acting=true;
    const n=++seq;
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8500);
    let next;
    try{
        const res=await fetch('/api/'+op,{method:'POST',headers:{'Content-Type':'application/json','X-MyDesk':'1',Authorization:'Bearer '+key},
            body:JSON.stringify(b),signal:controller.signal});
        if(!res.ok)throw Error(op==='approve'?'코드 또는 등록 시간을 확인하세요.':'연결할 수 없습니다. 앱을 다시 열거나 네트워크와 포트를 확인하세요.');
        const s=await res.json();
        if(n===seq){render(s);next=s;if(op!=='status')el('alert').textContent=''}
    }catch(e){if(n===seq)el('alert').textContent=e.message}
    finally{
        clearTimeout(timeout);
        if(op!=='status')acting=false;
        if(n===seq&&!ending){
            // The PC returns a watched status early as soon as the phone opens the page or joins.
            const watch=next?.qr?{watch:next.expires,stage:next.stage}:{};
            timer=setTimeout(()=>call('status',watch),next?.qr?50:next?.pending?.approved?350:1600);
        }
    }
}
for(const op of ['invite','stop','cancel','exit'])el(op).onclick=()=>call(op);
el('confirm').onsubmit=e=>{
    e.preventDefault();
    const restoreId=el('restore').value||undefined;
    if(restoreId&&!confirm(el('restore').selectedOptions[0].textContent+'\n이 설정을 새 기기에 복사하고 등록을 승인할까요?'))return;
    call('approve',{code:el('pin').value,restoreId});
};
el('enable').onclick=()=>call('enable',{address:el('ip').value});
el('usage').onchange=()=>call('usage',{enabled:el('usage').checked});
call('status');
