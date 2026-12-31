'use strict';
const el=id=>document.getElementById(id);
const validLink=/^#(?:[\w-]{12}|[\w-]{43})$/;
const inviteKey=validLink.test(location.hash)?location.hash.slice(1):'';
const classic=location.pathname==='/deck.html';
history.replaceState(null,'',classic?'/deck.html':'/');
const names={
    codex:['Codex','codex'],antigravity:['Antigravity','antigravity'],claude:['Claude','claude'],
    chatgpt:['ChatGPT','chat'],obsidian:['Obsidian','diamond'],browser:['브라우저','globe'],
    explorer:['탐색기','folder'],note:['메모장','note'],calc:['계산기','calc'],taskmgr:['작업 관리자','pc'],
    excel:['Excel','sheet'],ppt:['PowerPoint','ppt'],hwp:['한글','doc'],calendar:['캘린더','calendar'],
    clock:['시계','timer'],settings:['설정','tune']
};
const providers=['codex','claude','antigravity'];
const macNames={explorer:'Finder',note:'메모',taskmgr:'활성 상태 보기',browser:'Safari'};
const nameOf=id=>state?.platform==='macOS'&&macNames[id]||names[id][0];
const kindName=k=>({iphone:'iPhone',ipad:'iPad',phone:'휴대폰',tablet:'태블릿'})[k];
const ipad=/iPad/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const apple=ipad||/iPhone|iPod/.test(navigator.userAgent);
let kind=apple?(ipad?'ipad':'iphone'):(/Mobile/i.test(navigator.userAgent)?'phone':'tablet');
if(!apple)for(const b of document.querySelectorAll('[data-kind]')){
    b.dataset.kind=b.dataset.kind==='iphone'?'phone':'tablet';
    b.textContent=kindName(b.dataset.kind);
}
let state=null,connected=false,claim=null,polling=false,mode,theme,actionBusy=false,saveCount=0,saveChain=Promise.resolve(),saveVersion=0;
let layoutKey='',volumeUntil=0,noticeTimer,detail='',joined=false,joining=false;
let layoutRevision=0,registration=0;
const samples={cpu:[],ram:[],gpu:[]};
const percent=n=>Number.isFinite(n)?Math.round(n)+'%':'—';
const fmt=n=>Number.isFinite(n)?n.toFixed(1):'—';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function api(op,b={}){
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),op==='state'&&b.initial?3200:8500);
    try{
        const res=await fetch('/api/'+op,{method:'POST',headers:{'Content-Type':'application/json','X-MyDesk':'1'},
            body:JSON.stringify(b),signal:abort.signal,cache:'no-store'});
        if(!res.ok)throw Object.assign(Error('request failed'),{status:res.status});
        return await res.json();
    }finally{clearTimeout(timer)}
}
function notify(message,sticky=false){
    clearTimeout(noticeTimer);el('toast').textContent=message;el('toast').hidden=false;
    if(!sticky)noticeTimer=setTimeout(()=>el('toast').hidden=true,2400);
}
function choose(value){
    kind=value;
    document.querySelectorAll('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.kind===kind));
}
function showPairing(message){
    MyDeskTools.close();
    registration++;
    MyDeskBoards.close();
    MyDeskFavorites.close();
    connected=false;state=null;layoutKey='';joined=false;claim=null;
    samples.cpu.length=samples.ram.length=samples.gpu.length=0;
    el('detail').close();el('app').hidden=true;el('pairing').hidden=false;
    el('register').hidden=false;el('hint').textContent=message;el('code').hidden=true;
    el('retry').hidden=true;el('toast').hidden=true;el('join').disabled=false;
    el('keyLabel').hidden=!!inviteKey&&el('key').value===inviteKey;
    choose(kind);
}
choose(kind);
el('key').value=inviteKey;
document.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>choose(b.dataset.kind));
el('register').onsubmit=async e=>{
    e.preventDefault();if(joining)return;
    joining=true;el('join').disabled=true;
    el('hint').textContent='PC에 등록 코드를 요청하고 있습니다.';
    try{
        const result=await api('join',{kind,key:el('key').value.trim()});
        claim=result.claim;el('key').value='';el('register').hidden=true;
        el('code').textContent=result.code;el('code').hidden=false;
        el('hint').textContent='컴퓨터의 무선 연결 관리 화면에 아래 코드를 입력하세요.';
        const until=Date.now()+120000;
        while(claim&&Date.now()<until){
            // Only the read-only wait may be retried. Never replay join, claim or a device action.
            let result;
            try{result=await api('approval',{claim})}
            catch(error){
                if(error.status)throw error;
                el('hint').textContent='연결을 다시 확인합니다. 같은 Wi-Fi에서 이 화면을 열어 두세요.';
                await delay(750);continue;
            }
            if(result.waiting){el('hint').textContent='PC에 아래 코드를 입력하고 승인하세요.';continue}
            el('hint').textContent='승인됐습니다. 저장된 화면을 불러오고 있습니다.';
            el('code').hidden=true;
            try{await api('claim',{claim})}
            catch(error){
                if(error.status)throw error;
                // The cookie may already have arrived even if the response body did not.
                el('hint').textContent='PC에서 등록 결과를 다시 확인하고 있습니다.';
            }
            claim=null;joining=false;
            return await poll();
        }
        showPairing('시간이 지났습니다. 새 QR을 만들어 주세요.');
    }catch{el('key').value='';showPairing('등록이 만료됐거나 연결이 끊겼습니다. 새 QR 또는 등록 키로 다시 시도하세요.')}
    finally{joining=false}
};
function renderChoice(){
    document.documentElement.dataset.theme=theme;
    document.querySelector('meta[name=theme-color]').content=theme==='dark'?'#0d1524':'#edf2fa';
    el('app').dataset.mode=mode;
    document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===mode));
    el('theme').innerHTML=icon(theme==='dark'?'sun':'moon');
    el('theme').setAttribute('aria-label',theme==='dark'?'라이트 모드로 전환':'다크 모드로 전환');
    renderBoard();
}
function boardOptions(){
    // Freeze the version attached to this draft, not the latest poll.
    const selected=mode,revision=state.revisions?.[selected]??0,opened=registration;
    const entries=MyDeskBoards.catalog(Object.keys(names).map(id=>[id,nameOf(id),names[id][1]]),state.controls,state.buttons);
    return {mode,entries,order:favorites(),board:state.boards?.[mode],notify,
        running:id=>state.stats.running.includes(id),
        reading(id){
            if(providers.includes(id)){
                const rows=quotaRows(id),r=id==='claude'?rows.find(r=>r.label==='5시간'):rows.find(r=>r.label.endsWith('단기'))||rows[0];
                return [percent(r?.left),r?remaining(r):state.usage?'미확인':'공유 꺼짐',r?.left];
            }
            const n=id==='volume'?state.sound?.volume:state.stats[id];
            return [percent(n),id==='volume'&&state.sound?.muted?'음소거':id==='ram'&&Number.isFinite(state.stats.usedGB)?fmt(state.stats.usedGB)+' GB':'',n];
        },
        async run(key,wait=false,context){
            const [group,id]=key.split(':');
            if(group==='widget'){
                if(id==='time')return show('settings');
                if(id==='volume')return show('audio');
                return show(id);
            }
            if(group==='local')return action(key);
            if(group==='media'&&['quieter','louder'].includes(id)){
                const n=context?.volume??state.sound?.volume;
                if(!Number.isFinite(n)){notify('음량을 확인할 수 없습니다.');return false}
                const next=Math.max(0,Math.min(100,Math.round(n)+(id==='louder'?5:-5)));
                const ok=await action('volume',next);
                if(ok&&context)context.volume=next;
                return ok;
            }
            return action(id);
        },
        async save(board){
            if(!connected||opened!==registration)throw Error('offline');
            ++boardVersion;
            const result=await api('board',{mode:selected,board,revision});
            ++boardVersion;
            if(!state||opened!==registration)return;
            state.revisions={...state.revisions,[selected]:result.revision};
            state.boards={...state.boards,[selected]:board};
            renderBoard();notify('화면을 저장했습니다.');
        }
    };
}
let boardVersion=0;
function renderBoard(){
    const active=MyDeskBoards.mount(el('custom'),boardOptions());
    el('custom').hidden=!active;
    el('app').toggleAttribute('data-custom',active);
    if(active)layoutKey='custom';
    else {layoutKey='';layout()}
}
function change(nextMode,nextTheme){
    if(!connected||!state)return;
    mode=nextMode;theme=nextTheme;renderChoice();
    const value={mode,theme,size:MyDeskText.size,face:MyDeskText.face},version=++saveVersion;
    const opened=registration;
    saveCount++;
    saveChain=saveChain.then(async()=>{
        if(opened!==registration)return;
        const result=await api('layout',{...value,revision:layoutRevision});
        if(opened===registration)layoutRevision=result.revision;
    }).catch(error=>{
        if(opened===registration&&version===saveVersion)notify(error.status===409?
            '다른 창에서 설정을 바꿨습니다. 최신 설정을 불러옵니다.':'저장하지 못했습니다. 다시 연결해 주세요.');
    }).finally(()=>saveCount--);
}
function keyHTML(id){
    return '<button class="app" data-id="'+id+'">'+appIcon(names[id][1])+'<span>'+nameOf(id)+'</span><i class="lamp" hidden></i></button>';
}
function favorites(){
    const ids=state.favorites;
    return Array.isArray(ids)&&ids.length&&ids.every(id=>typeof id==='string'&&Object.hasOwn(names,id))?ids:Object.keys(names);
}
function editFavorites(){
    if(!connected){notify('다시 연결한 뒤 편집하세요.');return}
    const revision=state.revisions?.favorites??0,opened=registration;
    el('detail').close();
    const catalog=Object.keys(names).map(id=>({id,label:nameOf(id),icon:appIcon(names[id][1])}));
    MyDeskFavorites.open(catalog,state.favorites?.length?favorites():[],Number(el('keys').dataset.slots)||16,async ids=>{
        if(!connected||opened!==registration)throw Error('offline');
        ++boardVersion;
        const result=await api('favorites',{ids,revision});
        ++boardVersion;
        if(!state||opened!==registration)return;
        state.revisions={...state.revisions,favorites:result.revision};
        state.favorites=ids;layout();notify('즐겨찾기를 저장했습니다.');
    });
}
function updateRunning(){
    for(const lamp of document.querySelectorAll('.lamp'))lamp.hidden=!state.stats.running.includes(lamp.parentNode.dataset.id);
}
function layout(){
    if(!state||el('app').hidden||MyDeskBoards.active)return;
    const keys=el('keys'),w=keys.clientWidth,h=keys.clientHeight;
    if(!w||!h)return;
    const gap=parseFloat(getComputedStyle(keys).gap)||8;
    const wide=matchMedia('(min-aspect-ratio: 5/4) and (min-width:500px)').matches;
    const small=innerHeight<=375&&innerWidth>=500;
    const tablet=innerWidth>=740&&innerHeight>=640;
    const scale=Math.max(1,MyDeskText.size/100);
    const minW=(small?110:tablet?124:94)*scale,minH=(small?46:tablet?102:62)*scale;
    const maxCols=Math.max(1,Math.floor((w+gap)/(minW+gap))),maxRows=Math.max(1,Math.floor((h+gap)/(minH+gap)));
    let cols=Math.min(mode==='A'?4:6,maxCols);
    let rows=Math.min(mode==='A'?3:5,maxRows,Math.floor(16/cols));
    if(mode==='B'&&cols>=4&&maxRows>=4){cols=4;rows=4}
    if(mode==='C'){cols=wide?1:3;rows=wide?3:1}
    const order=favorites();
    const id=[mode,cols,rows,state.platform,...order].join('-');
    if(id===layoutKey)return;
    layoutKey=id;
    keys.style.gridTemplateColumns='repeat('+cols+',minmax(0,1fr))';
    keys.style.gridTemplateRows='repeat('+rows+',minmax(0,1fr))';
    keys.dataset.slots=String(cols*rows);
    keys.innerHTML=order.slice(0,cols*rows).map(keyHTML).join('');
    updateRunning();
}
new ResizeObserver(layout).observe(el('keys'));
window.addEventListener('resize',layout);
function boot(){
    el('pairing').hidden=true;el('app').hidden=false;
    if(state.mac){
        el('library').querySelector('span').textContent='Mac 홈';
        el('library').setAttribute('aria-label','Mac 홈으로 돌아가기');
        el('library').onclick=()=>location.assign('/');
    }
    el('transport').hidden=!state.controls.includes('play');
    el('transport').innerHTML=[['prev','이전 곡'],['play','재생 또는 일시 정지'],['next','다음 곡']].map(([id,label])=>
        '<button data-id="'+id+'" aria-label="'+label+'">'+icon(id)+'</button>').join('');
    el('stats').innerHTML=['ram','cpu'].map(k=>'<button id="'+k+'" data-info="'+k+'" class="meter"><span class="usage">'+k.toUpperCase()+
        '<strong>—</strong></span><svg viewBox="0 0 240 64" preserveAspectRatio="none" aria-hidden="true"><polyline points="" fill="none" stroke="currentColor" stroke-width="2"/></svg><div class="track"><i></i></div></button>').join('');
    el('quota').innerHTML=providers.map(id=>'<button class="reading" data-info="'+id+'">'+appIcon(names[id][1])+'<b>'+nameOf(id)+(id==='claude'?' <span>5시간</span>':'')+'</b><strong>—</strong><small></small></button>').join('');
    el('library').title=state.platform+' · '+kindName(state.kind);
    joined=true;
}
function remaining(row){
    if(!row.reset)return '시각 미제공';
    const mins=Math.ceil((row.reset-Date.now()/1000)/60);
    if(mins<=0)return '갱신 대기';
    const h=Math.floor(mins/60);
    return h>23?Math.floor(h/24)+'일 '+h%24+'시간':h?h+'시간 '+mins%60+'분':mins+'분';
}
function quotaRows(id){return (state.quotas[id]||[]).filter(r=>(r.reset??r.at+300)>Date.now()/1000)}
function draw(){
    MyDeskBoards.refresh();
    if(Number.isFinite(state.stats.gpu)){samples.gpu.push(state.stats.gpu);if(samples.gpu.length>30)samples.gpu.shift()}
    el('app').toggleAttribute('data-usage',state.usage);
    updateRunning();
    for(const key of ['cpu','ram']){
        const value=state.stats[key],list=samples[key],node=el(key);
        if(Number.isFinite(value)){list.push(value);if(list.length>30)list.shift()}
        node.querySelector('strong').textContent=percent(value);
        node.querySelector('.track i').style.width=(value||0)+'%';
        node.querySelector('polyline').setAttribute('points',list.map((n,i)=>((30-list.length+i)*8)+','+(62-.6*n)).join(' '));
    }
    for(const id of providers){
        const node=document.querySelector('[data-info="'+id+'"]');
        const rows=quotaRows(id),row=id==='claude'?rows.find(r=>r.label==='5시간'):rows.find(r=>r.label.endsWith('단기'))||rows[0];
        node.querySelector('strong').textContent=percent(row?.left);
        node.querySelector('small').textContent=row?remaining(row):state.usage?'미확인':'공유 꺼짐';
    }
    const s=state.sound;
    el('volume').disabled=el('mute').disabled=!Number.isFinite(s?.volume);
    if(Date.now()>volumeUntil){el('volume').value=s?.volume||0;el('level').textContent=percent(s?.volume)}
    el('mute').innerHTML=icon(s?.muted?'mute':'volume');
    el('mute').setAttribute('aria-pressed',!!s?.muted);
    if(el('detail').open&&!['library','settings','audio'].includes(detail))show(detail,true);
}
async function poll(){
    if(polling||joining||claim||document.hidden)return;
    polling=true;
    const before=saveVersion,boardBefore=boardVersion,opened=registration,layoutBefore=layoutRevision;
    try{
        const data=await api('state',joined?{}:{initial:true,link:!!inviteKey&&el('key').value===inviteKey});
        if(data.mac&&!classic){location.replace('/');return}
        if(joining||opened!==registration||boardBefore!==boardVersion||before!==saveVersion||layoutBefore!==layoutRevision)return;
        if(!saveCount)layoutRevision=data.revisions?.layout??0;
        if(!connected)el('toast').hidden=true;
        const reordered=JSON.stringify(data.favorites)!==JSON.stringify(state?.favorites);
        const boardChanged=JSON.stringify(data.boards?.[mode])!==JSON.stringify(state?.boards?.[mode])||
            data.revisions?.[mode]!==state?.revisions?.[mode]||
            JSON.stringify(data.buttons)!==JSON.stringify(state?.buttons);
        state=data;connected=true;el('app').removeAttribute('data-offline');
        if(!joined)boot();
        if(before===saveVersion&&!saveCount&&(mode!==state.mode||theme!==state.theme||!layoutKey||
            state.size!==MyDeskText.size||state.face!==MyDeskText.face)){
            MyDeskText.apply(state.size,state.face);
            mode=state.mode;theme=state.theme;renderChoice();
        }else if(boardChanged||reordered)renderBoard();
        draw();
        if(data.sampling)setTimeout(poll,0);
    }catch(e){
        if(joining||opened!==registration)return;
        if(e.status===401){
            if(joined||el('register').hidden)showPairing('이 컴퓨터에 등록할 기기를 선택하세요.');
        }else if(e.status===503&&joined){
            el('volume').disabled=el('mute').disabled=true;
            notify('PC 상태를 읽지 못했습니다. 잠시 후 다시 확인합니다.');
        }else{
            connected=false;el('app').setAttribute('data-offline','');
            if(joined)notify('연결이 끊겼습니다. 자동으로 다시 연결합니다.',true);
            else{el('hint').textContent='PC 응답이 늦어 다시 연결합니다. 같은 Wi-Fi와 PC의 무선 연결 상태를 확인하세요.';el('retry').hidden=false}
        }
    }finally{polling=false}
}
function show(id,refresh=false){
    if(!state)return;
    detail=id;let title,body;
    const row=(a,b,extra='')=>'<div class="details"><div>'+a+'<small>'+extra+'</small></div><strong>'+b+'</strong></div>';
    const edit=(state.platform==='Windows'?'<button class="editFavorites" data-desk-tools>업무 도구</button>':'')+
        '<button class="editFavorites" data-edit-screen>'+mode+'형 화면 편집</button>'+
        '<button class="editFavorites" data-edit-favorites>즐겨찾기 편집</button>';
    if(id==='library'){
        title='전체 앱';body=edit+'<div class="library">'+Object.keys(names).map(keyHTML).join('')+'</div>';
    }else if(id==='settings'){
        title='무선 연결';
        body=(state.mac?'<button class="editFavorites" id="macHome">Mac 홈으로 돌아가기</button>':'')+edit+row('컴퓨터',state.platform)+row('기기',kindName(state.kind))+row('자동 저장',mode+'형 · '+(theme==='dark'?'다크':'라이트'))+MyDeskText.picker()+
            '<p>화면을 돌리면 표시 영역에 맞춰 버튼이 재배치됩니다. 브라우저에서 홈 화면에 추가할 수 있습니다.</p><button class="cta" id="leave">이 기기 등록 해제</button>';
    }else if(id==='audio'){
        title='컴퓨터 음량';
        body='<input id="boardVolume" type="range" min="0" max="100" aria-label="컴퓨터 음량" value="'+(state.sound?.volume||0)+'">'+
            '<button class="cta" data-id="mute">음소거 전환</button>';
    }else if(id==='ram'||id==='cpu'||id==='gpu'){
        title=id.toUpperCase()+' 사용량';body=row('현재',percent(state.stats[id]))+row('최근 최고',percent(samples[id].length?Math.max(...samples[id]):null));
        if(id==='ram')body+=row('사용 / 전체',fmt(state.stats.usedGB)+' / '+fmt(state.stats.totalGB)+' GB')+
            (state.platform==='macOS'?'<p>전체 메모리에서 여유 메모리를 뺀 값입니다. 캐시를 포함할 수 있습니다.</p>':'');
        if(id!=='gpu'&&Number.isFinite(state.stats.gpu))body+=row('GPU',percent(state.stats.gpu));
    }else if(providers.includes(id)){
        title=nameOf(id);const rows=quotaRows(id);
        body=row('앱 상태',state.stats.running.includes(id)?'실행 중':'감지되지 않음')+
            (id==='claude'&&!rows.some(r=>r.label==='5시간')?row('5시간 잔여량',state.usage?'미확인':'공유 꺼짐'):'')+
            (rows.length?rows.map(r=>row(r.label+' 잔여량',percent(r.left),'초기화까지 '+remaining(r))).join('')+
            '<p>마지막 확인 '+new Date(rows[0].at*1000).toLocaleString('ko-KR')+'</p>':
            '<p>'+(state.usage?'조회 중이거나 유효한 기록이 없습니다. 컴퓨터의 로그인과 연동 상태를 확인하세요.':'컴퓨터에서 AI 잔여량 공유를 켜면 제공되는 수치가 표시됩니다.')+'</p>')+
            '<button class="cta" data-id="'+id+'">'+title+' 열기</button>';
    }else return;
    el('title').textContent=title;
    if(el('body').innerHTML!==body)el('body').innerHTML=body;
    if(id==='library')updateRunning();
    if(!refresh)el('detail').showModal();
}
async function action(id,value){
    if(!connected||actionBusy){notify(connected?'이전 요청을 처리 중입니다.':'연결 후 다시 시도하세요.');return false}
    actionBusy=true;
    try{
        const {ok}=await api('action',{id,value});
        if(!ok)notify('작업을 실행하지 못했습니다. 컴퓨터에서 앱이나 오디오 장치를 확인하세요.');
        else if(Object.hasOwn(names,id))notify(nameOf(id)+' 열기 요청 완료');
        return ok;
    }catch(error){
        notify(error.status===409?'다른 요청을 처리 중입니다. 잠시 후 다시 누르세요.':'결과를 확인할 수 없습니다. 컴퓨터를 확인하세요.');
        return false;
    }
    finally{actionBusy=false;volumeUntil=0;poll()}
}
el('settings').onclick=()=>show('settings');
el('theme').onclick=()=>change(mode,theme==='dark'?'light':'dark');
el('library').onclick=el('more').onclick=()=>show('library');
el('mute').onclick=()=>action('mute');
el('volume').oninput=e=>{volumeUntil=Date.now()+4000;el('level').textContent=e.target.value+'%'};
el('volume').onchange=e=>action('volume',Number(e.target.value));
el('body').onchange=e=>{if(e.target.id==='boardVolume')action('volume',Number(e.target.value))};
el('settings').innerHTML=icon('tune');el('more').innerHTML=icon('grid');el('close').innerHTML=icon('x');
el('close').onclick=()=>el('detail').close();
el('retry').onclick=poll;
MyDeskText.onChange(()=>{
    if(connected)change(mode,theme);
    else if(state){MyDeskText.apply(state.size,state.face);notify('다시 연결한 뒤 선택해 주세요.')}
    if(state)show('settings',true);
});
document.addEventListener('click',async event=>{
    const btn=event.target.closest('button');if(!btn)return;
    if(btn.hasAttribute('data-desk-tools')){
        if(!connected)return notify('다시 연결한 뒤 사용하세요.');
        el('detail').close();
        MyDeskTools.open({wireless:true,call:async(op,args={})=>{
            if(!connected)throw Error('PC 연결을 확인하세요.');
            const response=await api('tools',{op,args}).catch(()=>{throw Error('결과를 확인하지 못했습니다. PC 상태를 확인하세요.')});
            if(!response.ok)throw Error(response.error||'PC에서 업무 도구 설정을 확인하세요.');
            return response.data;
        }});
    }else if(btn.hasAttribute('data-edit-screen')){
        if(!connected)return notify('다시 연결한 뒤 편집하세요.');
        el('detail').close();MyDeskBoards.open(boardOptions());
    }else if(btn.id==='macHome')location.assign('/');
    else if(btn.hasAttribute('data-edit-favorites'))editFavorites();
    else if(btn.dataset.mode)change(btn.dataset.mode,theme);
    else if(btn.dataset.info)show(btn.dataset.info);
    else if(btn.dataset.id){el('detail').close();action(btn.dataset.id)}
    else if(btn.id==='leave'&&confirm('이 기기 등록을 해제할까요?\n프로필, 즐겨찾기, 화면 설정이 영구 삭제됩니다.')){
        try{await api('leave');showPairing('등록을 해제했습니다.')}catch{notify('등록을 해제하지 못했습니다.')}
    }
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll()});
window.addEventListener('pageshow',e=>{if(e.persisted)poll()});
window.addEventListener('hashchange',()=>{
    // A second scan may reuse this same tab. Start it with the new one-time key.
    if(!validLink.test(location.hash))return;
    if(joined||joining)history.replaceState(null,'','/');
    else location.reload();
});
window.addEventListener('online',poll);
el('hint').textContent='이 기기의 등록 여부를 확인하고 있습니다.';
poll();setInterval(()=>{if(joined||el('retry').hidden===false)poll()},2000);
