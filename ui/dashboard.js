const $=s=>document.querySelector(s), screenEl=$('#screen'), dialog=$('#info');
const blue='var(--blue)',green='var(--leaf)',lilac='var(--iris)',orange='var(--clay)',yellow='var(--ochre)',ink='var(--slate)';
const apps=[
 ['한글','doc',blue],['Excel','sheet',green],['PowerPoint','ppt',orange],['탐색기','folder',yellow],
 ['Codex','codex',blue],['Antigravity','antigravity',lilac],['Claude','claude',orange],['ChatGPT','chat',green],
 ['Obsidian','diamond',lilac],['화면 캡처','capture',ink],['계산기','calc',ink],['빠른 검색','search',ink],['캘린더','calendar',ink],
 ['브라우저','globe',blue],['메모장','note',yellow],['작업 관리자','pc',lilac],['클립보드','copy',green],['시계','timer',ink],['Windows 설정','tune',ink]];
const profiles=[['즐겨찾기','star'],['한글','doc'],['Excel','sheet'],['발표','ppt']];
const actions=[
 apps,
 [['모양 복사','paint'],['글자 모양','font'],['문단 모양','align'],['스타일','pen'],['표 만들기','sheet'],['찾기','search'],['저장','save'],['실행 취소','undo'],['다시 실행','redo'],['글자 확대','plus'],['글자 축소','minus'],['인쇄 화면','doc']],
 [['필터','filter'],['자동 합계','sum'],['셀 서식','sheet'],['표 만들기','grid'],['선택 붙이기','doc'],['복사','copy'],['저장','save'],['실행 취소','undo'],['다시 실행','redo'],['오늘 날짜','calendar'],['찾기','search'],['인쇄 화면','doc']],
 [['이전','left'],['다음','right'],['화면 가리기','black'],['처음부터','play'],['현재부터','ppt'],['발표 종료','x'],['펜','pen'],['흰 화면','doc'],['화살표','right'],['첫 장','prev'],['마지막 장','next'],['레이저','search']]];
const palette=[ink,blue,green,orange];

const host=window.chrome?.webview;
const appIds='hwp excel ppt explorer codex antigravity claude chatgpt obsidian capture calc search calendar browser note taskmgr clipboard clock settings'.split(' ');
const workApps=['codex','antigravity','claude'];
const phoneApps=[...workApps,...appIds.filter(id=>!workApps.includes(id))];
const quickApps=['hwp','excel','ppt',...workApps];
const shortcuts=[
    [],
    'format font paragraph style table find save undo redo grow shrink print'.split(' '),
    'filter sum format table paste copy save undo redo date find print'.split(' '),
    'prev next black start current end pen white pointer first last laser'.split(' ')
];
const profileIds=['','hwp','excel','ppt'];
const processMap={hwp:['hwp'],excel:['excel'],ppt:['powerpnt'],codex:['codex'],antigravity:['antigravity','antigravity ide'],claude:['claude'],obsidian:['obsidian'],chatgpt:['chatgpt'],calc:['calculatorapp','calculator'],note:['notepad'],taskmgr:['taskmgr']};
const colors={RAM:'var(--ram)',CPU:'var(--cpu)',GPU:'var(--gpu)',Codex:'var(--codex)',Claude:'var(--claude)',Antigravity:'var(--gravity)'};
const modes={A:'기본형',B:'버튼 중심',C:'모니터링'};
const historyData={RAM:[],CPU:[],GPU:[]};
let config={full:false,displays:[],paths:{},bindable:[]};
let metrics={},audio=null,seen=new Set(),ai={Codex:{},Claude:{},Antigravity:{}},pending=new Set();
// spacedesk provides a Windows viewport, so iOS safe-area values are unavailable.
// Keep the same grid at native resolution and when Windows applies display scaling.
let forcePhone=false,phone=false,sideways=false;
// A fixed spacedesk stream can keep its original aspect ratio. Turn the
// dashboard within it, and size the layout using its new logical dimensions.
let turn=0,reverseTurn=false;
function sizeLayout(){
    const w=turn?innerHeight:innerWidth,h=turn?innerWidth:innerHeight;
    if(!w||!h)return false;
    const ratio=w/h;
    const phoneDisplay=forcePhone||config.layout?.device==='iphone';
    // A scaled iPhone can be narrower than the desktop breakpoint even sideways.
    const landscape=phoneDisplay?w>h:w>=736 && (h<=490 || (ratio>=1.9 && ratio<=2.32));
    const compact=landscape || phoneDisplay || w<736 || h>w*1.65;
    const scale=landscape?Math.min(w/926,h/428):compact?Math.min(w/428,h/926):Math.min(w/1194,h/834);
    // Fit the smallest usable phone grid when Windows reports fewer logical pixels.
    const minimum=landscape?Math.min(1,w/812,h/375):phoneDisplay?Math.min(1,w/360,h/748):1;
    const zoom=Math.max(minimum,scale);
    const root=document.documentElement;
    if(turn)root.dataset.turn=String(turn);
    else delete root.dataset.turn;
    root.style.setProperty('--ui-scale',zoom.toFixed(4));
    root.dataset.handset=landscape?'landscape':compact?'portrait':'';
    root.classList.toggle('phoneTall',compact&&!landscape&&h/zoom>=794);
    root.classList.toggle('phoneShort',landscape&&h/zoom<408);
    const changed=phone!==compact||sideways!==landscape;
    if(changed&&compact)window.scrollTo(0,0);
    phone=compact;
    sideways=landscape;
    return changed;
}
sizeLayout();
let mode='A',tab=0,detailKey='',alertId,autoProfile=true,currentApp='';
let moving=false,holdUntil=0,lastSample=0;
const $all=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const percent=v=>Number.isFinite(v)?Math.round(v)+'%':'—';
const fmt=v=>Number.isFinite(v)?v.toFixed(1):'—';
const unix=()=>Date.now()/1000;
const valid=(value,reset)=>Number.isFinite(reset)&&reset>unix()&&Number.isFinite(value)&&value>=0&&value<=100?value:null;
const quotaErrors={Codex:'',Claude:'',Antigravity:''};
const modelNames=[['gemini','Gemini'],['claude-gpt','Claude/GPT']];
const periods=[['rolling','단기'],['weekly','주간']];
function modelRows(q){
    const now=unix();
    if(!Number.isFinite(q.updated)||q.updated>now+60||q.updated+86400<=now)return [];
    return (Array.isArray(q.quotas)?q.quotas:[]).filter(row=>row&&
        modelNames.some(([id])=>id===row.group)&&periods.some(([id])=>id===row.period)&&
        Number.isFinite(row.remaining)&&row.remaining>=0&&row.remaining<=100&&
        (row.reset==null||Number.isFinite(row.reset)&&row.reset>now));
}
function modelState(){
    const q=ai.Antigravity,rows=modelRows(q),err=quotaErrors.Antigravity;
    const cached=rows.length>0&&!!q.cached;
    const label=pending.has('antigravity')?'조회 중':cached?'이전 값':rows.length?ago(q.updated):
        q.updated?'갱신 필요':err?'기록 없음':'조회 대기';
    return {rows,err,cached,label,updated:q.updated,source:q.source};
}
function saveModels(value){
    const prev=ai.Antigravity;
    const next={updated:value.updated,source:value.source,quotas:modelRows(value)};
    quotaErrors.Antigravity=String(value.reason||'');
    ai.Antigravity=next.quotas.length===0&&value.reason&&modelRows(prev).length?
        {...prev,cached:true}:next;
    scheduleExpiry();
}
let codexNotice='',cooldownTimer,expiryTimer;
const blockedUntil={};
function refreshControl(id){
    const busy=pending.has(id);
    const wait=Math.max(0,Math.ceil((blockedUntil[id]||0)-unix()));
    const text=busy?'조회 중…':wait?wait+'초 후 다시 조회':'지금 한도 조회';
    return `<button class="action" data-limits="${id}" ${busy||wait?'disabled':''}>${text}</button>`;
}
function saveQuota(key,value){
    const old=ai[key],next={};
    quotaErrors[key]=String(value.reason||'');
    // A successful weekly-only response is authoritative. Do not resurrect
    // a previous short window from an older plan or account.
    const weeklyOnly=!value.reason&&valid(value.weekLeft,value.weekReset)!==null&&shortValue(key,value)===null;
    for(const slot of ['short','week']){
        if(slot==='short'&&weeklyOnly)continue;
        const left=slot+'Left',reset=slot+'Reset',updated=slot+'Updated';
        const fresh=(slot==='short'?shortValue(key,value):valid(value[left],value[reset]))!==null;
        const source=fresh?value:old;
        if((slot==='short'?shortValue(key,source):valid(source[left],source[reset]))===null)continue;
        next[left]=source[left];next[reset]=source[reset];
        next[updated]=fresh?value.updated:old[updated];
        next[slot+'Cached']=!fresh;
        if(slot==='short')next.shortMinutes=source.shortMinutes;
    }
    next.source=value.source||((next.shortCached||next.weekCached)?old.source:'');
    ai[key]=next;
    scheduleExpiry();
}
function scheduleExpiry(){
    clearTimeout(expiryTimer);
    const times=Object.values(ai).flatMap(q=>[q.shortReset,q.weekReset]).filter(t=>t>unix());
    if(ai.Claude.shortReset===null&&ai.Claude.shortUpdated+300>unix())times.push(ai.Claude.shortUpdated+300);
    const model=ai.Antigravity;
    for(const row of modelRows(model)){
        if(row.reset)times.push(row.reset);
        times.push(model.updated+86400);
    }
    if(times.length)expiryTimer=setTimeout(()=>{updateData();scheduleExpiry()},Math.min(2147483647,Math.ceil((Math.min(...times)-unix())*1000)+5));
}
function shortValue(key,q){
    const captured=q.shortUpdated??q.updated;
    if(key==='Claude'&&q.shortReset===null&&Number.isFinite(captured)&&captured<=unix()+60)
        return valid(q.shortLeft,captured+300);
    return valid(q.shortLeft,q.shortReset);
}
function quotaState(key){
    const q=ai[key],a=shortValue(key,q),b=valid(q.weekLeft,q.weekReset);
    const data=a!==null||b!==null,err=quotaErrors[key],busy=pending.has(key.toLowerCase());
    const cached=(a!==null&&q.shortCached)||(b!==null&&q.weekCached);
    const updated=Math.max(a===null?0:q.shortUpdated||0,b===null?0:q.weekUpdated||0);
    const label=busy?'조회 중':cached?'이전 값':data?ago(updated):
        key==='Claude'&&/연동/.test(err)?'연동 필요':err?'조회 실패':q.shortReset||q.weekReset?'갱신 필요':'조회 대기';
    return {a,b,data,label,updated,err,cached};
}
function checkedAt(t){
    if(!t)return '확인 기록 없음';
    return new Date(t*1000).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'})+' ('+ago(t)+')';
}
const clock=()=>new Date().toTimeString().slice(0,5);
function ago(timestamp){
    if(!timestamp)return '미조회';
    const seconds=Math.max(0,Math.floor(unix()-timestamp)),min=Math.floor(seconds/60);
    return seconds<10?'방금':min===0?seconds+'초 전':min<60?min+'분 전':min<1440?Math.floor(min/60)+'시간 전':Math.floor(min/1440)+'일 전';
}
function shortLabel(q){
    let n=q.shortMinutes;
    return !n?'단기':n%60===0?n/60+'시간':n+'분';
}
function send(type,id='',extra={}){
    if(type==='work'&&turn)extra={...extra,turn:String(turn)};
    if(host)host.postMessage({type,id,...extra});
    else toast('Windows에서 MyDesk.exe를 실행하세요.');
}
const toolCalls=new Map();
let toolSerial=0;
function callTool(id,args={}){
    return new Promise((resolve,reject)=>{
        const request=String(++toolSerial);
        const timer=setTimeout(()=>{
            toolCalls.delete(request);
            reject(Error('결과를 확인하지 못했습니다. PC에서 상태를 확인하세요.'));
        },12000);
        toolCalls.set(request,{resolve,reject,timer});
        send('tools',id,{args,request,revision:config.layout?.revision});
    });
}
function toast(text,duration=2700){
    const t=$('#toast');
    t.textContent=text;t.hidden=false;clearTimeout(alertId);
    alertId=setTimeout(()=>t.hidden=true,duration);
}
function themeButton(){
    const dark=document.documentElement.dataset.theme==='dark';
    const label=dark?'라이트 모드로 전환':'다크 모드로 전환';
    return `<button class="tool themeTool" data-theme-switch aria-label="${label}" title="${label}">${icon(dark?'sun':'moon')}</button>`;
}
function applyTheme(theme){
    if(theme!=='dark'&&theme!=='light'||theme===document.documentElement.dataset.theme)return;
    document.documentElement.dataset.theme=theme;
    const previous=$('.themeTool'),focused=previous===document.activeElement;
    previous.outerHTML=themeButton();
    if(focused)$('.themeTool').focus({preventScroll:true});
}
// Only the native host can identify an extended USB iPhone. A forced layout is visual only.
let orientationTimer,rotationHintShown=false;
const rotationHint='아이폰을 돌린 뒤 오른쪽 위 ‘회전’ 버튼을 누르세요.';
function hideRotationHint(){
    if($('#toast').textContent===rotationHint)$('#toast').hidden=true;
}
function nextOrientation(windows=false){
    if(config.layout?.device!=='iphone'||!['landscape','portrait'].includes(config.phoneOrientation))return '';
    if(windows)return config.windowsRotation===false?'':config.phoneOrientation==='landscape'?'portrait':'landscape';
    return config.full?(sideways?'portrait':'landscape'):'';
}
function turnDashboard(flip){
    hideRotationHint();
    if(dialog.open)dialog.close();
    if(flip)reverseTurn=!reverseTurn;
    const angle=config.phoneOrientation==='landscape'?-1:1;
    turn=turn&&!flip?0:reverseTurn?-angle:angle;
    sizeLayout();
    render();
}
function orientationButton(inSettings=false){
    const target=nextOrientation();
    if(!target&&config.usbOffer){
        const label=esc('USB 화면에 열기 · '+config.usbOffer);
        return '<button class="'+(inSettings?'row entry':'tool')+' orientationTool" data-attach-usb aria-label="'+label+'" title="'+label+'"><span>'+(inSettings?label:'USB')+'</span></button>';
    }
    if(!target)return '';
    const portrait=target==='portrait';
    const label=portrait?'세로로 전환':'가로로 전환';
    const shape=portrait?'x="7" y="7" width="10" height="15"':'x="3" y="9" width="18" height="12"';
    const glyph=`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <rect ${shape} rx="2"/><path d="M4 6a10 10 0 0 1 15 0m0-4v4h-4"/></svg>`;
    return `<button class="${inSettings?'row entry':'tool'} orientationTool" data-orientation="${target}"
        aria-label="${inSettings?label:'회전, '+label}" title="${label}" ${orientationTimer?'disabled':''}>${inSettings?'<span>'+label+'</span>'+glyph:glyph+'<span>회전</span>'}</button>`;
}
function finishOrientation(message){
    clearTimeout(orientationTimer);
    orientationTimer=null;
    $all('[data-orientation],[data-win-orientation]').forEach(b=>b.disabled=false);
    if(message)toast(message);
}
function head(){
    const rotate=orientationButton();
    return `<header${rotate?' class="withRotation"':''}>
     <button class="brand" data-detail="library" aria-haspopup="dialog" aria-label="MyDesk 전체 앱" title="전체 앱">${icon('logo')}${rotate&&!sideways?'':'MyDesk<span>전체 앱</span>'+icon('down','chev')}</button>
     <nav class="layout" aria-label="배치">${Object.entries(modes).map(([key,name])=>
       `<button data-mode="${key}" aria-label="${key} ${name}" title="${key} ${name}" aria-pressed="${mode===key}"><b>${key}</b><span>${name}</span></button>`).join('')}</nav>
     <div class="headgroup"><span class="time">${clock()}</span>
     ${themeButton()}${rotate}
     <button class="tool screenTool" aria-label="전체화면 전환" title="전체화면 전환 (F11)" data-action="fullscreen">${icon(config.full?'collapse':'expand')}</button>
     <button class="tool" data-detail="pc" aria-label="화면과 앱 설정" title="화면과 앱 설정">${icon('tune')}</button></div>
    </header>`;
}
function trace(key){
    const samples=historyData[key];
    const color=colors[key];
    if(!samples.length||!Number.isFinite(samples.at(-1)))return '<span class="trace"></span>';
    // Keep each sample at its measured height, with a fixed 0–100% scale.
    const points=samples.map((v,i)=>[(300*(30-samples.length+i)/29).toFixed(1),(100-Math.max(0,Math.min(100,v))).toFixed(1)]);
    const path=points.map(([x,y],i)=>i?`C${(x-7.5).toFixed(1)},${points[i-1][1]} ${(x-2.8).toFixed(1)},${y} ${x},${y}`:`M${x},${y}`).join(' ');
    return `<span class="trace" aria-hidden="true" style="--level:${points.at(-1)[1]}%;--signal:${color}">
      <svg class="spark" viewBox="0 0 300 100" preserveAspectRatio="none">
        <defs><linearGradient id="tint-${key}" x1="0" y1="0" x2="0" y2="1">
          <stop stop-color="${color}" stop-opacity=".24"/><stop offset="1" stop-color="${color}" stop-opacity=".01"/>
        </linearGradient></defs>
        <path class="guides" d="M0 0H300M0 50H300M0 100H300" fill="none"/>
        <path d="${path} V100 H${points[0][0]} Z" fill="url(#tint-${key})"/>
        <path class="signal" d="${path}" fill="none" stroke="${color}" stroke-linejoin="round" stroke-linecap="round"/>
      </svg>
    </span>`;
}
function meter(key,small=false){
    const value=metrics[key.toLowerCase()],big=key==='RAM'&&!small;
    const description=Number.isFinite(metrics.totalGB)?fmt(metrics.usedGB)+' / '+fmt(metrics.totalGB)+' GB':'';
    return `<button class="panel ${big?'ram':'meter'}" data-detail="${key}">
        <span class="row"><span class="metric-label" style="--signal:${colors[key]}">${icon(key.toLowerCase())}${key}</span>
        ${small?`<b style="color:${colors[key]}">${percent(value)}</b>`:icon('right','chev')}</span>
        ${small?'':`<span class="row"><span class="num">${percent(value).replace('%','<small>%</small>')}</span>${big?`<span class="mut">${description}</span>`:''}</span>`}
        ${trace(key)}</button>`;
}
function bar(v){
    return `<span class="bar"><i style="width:${Number.isFinite(v)?Math.max(0,Math.min(100,v)):0}%"></i></span>`;
}
// Use the provider's absolute deadline. Refreshing a reading is independent of its reset.
function resetLabel(deadline,now){
    const seconds=Math.ceil(deadline-now);
    if(seconds<=0)return '';
    if(seconds<60)return seconds+'초';
    const minutes=Math.ceil(seconds/60),hours=Math.floor(minutes/60),days=Math.floor(hours/24);
    if(days)return days+'일 '+String(hours%24).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
    return hours?hours+'시간 '+minutes%60+'분':minutes+'분';
}
function resetTime(deadline){
    if(!Number.isFinite(deadline))
        return '<span class="resetTime unknown" aria-label="초기화 시각 미제공">미제공</span>';
    const label=resetLabel(deadline,unix());
    if(!label)return '';
    return `<span class="resetTime" data-reset="${deadline}" role="timer" aria-label="초기화까지 ${label}">
        <svg class="resetDial" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 6a6 6 0 1 1 .8 5M2 2.6V6h3.4M8 4.7V8l2.1 1.4"/></svg><span>${label}</span></span>`;
}
function tickResets(){
    const now=unix();
    for(const timer of $all('.resetTime[data-reset]')){
        const label=resetLabel(Number(timer.dataset.reset),now);
        if(!label){updateData();scheduleExpiry();return;}
        if(timer.lastElementChild.textContent!==label){
            timer.lastElementChild.textContent=label;
            timer.setAttribute('aria-label','초기화까지 '+label);
        }
    }
}
// A missing period never contributes a zero or a reset time.
function quotaValue(v,period,reset,showPeriod=false){
    const hint=showPeriod?'<small aria-hidden="true">'+period+'</small> ':'';
    if(!Number.isFinite(v))return '<span class="periodCell absent" aria-label="'+period+' 미확인"><span>'+hint+'—</span></span>';
    const number=v>0&&v<1?'&lt;1%':v>99&&v<100?'&gt;99%':percent(v);
    return `<span class="periodCell"><span class="spoken">${period} 잔여 </span><strong>${hint}${number}</strong>
        <span class="level" aria-hidden="true"><i style="--portion:${v/100}"></i></span>${resetTime(reset)}</span>`;
}
function quotaHeader(){
    return '<span class="matrixTop"><span>잔여량 · 초기화</span><span>단기</span><span>주간</span></span>';
}
function quota(key,wide=false){
    const id=key.toLowerCase(),models=key==='Antigravity';
    const q=ai[key],state=models?modelState():quotaState(key);
    const {a,b,label,err,cached,updated}=state;
    const title=`<span class="title">${icon(id)}${key}</span>`;
    const age=`<span class="measured${cached?' old':''}" title="${esc(err||checkedAt(updated))}">${label}</span>`;
    const start=`<button class="ai${models?' models':''}" data-detail="${key}" aria-haspopup="dialog" style="--accent:${colors[key]}">`;
    if(models){
        const head=`<span class="modelHead">${title}${age}</span>`;
        const lines=modelNames.map(([group,name])=>{
            const values=periods.map(([period,caption])=>{
                const row=state.rows.find(r=>r.group===group&&r.period===period);
                return quotaValue(row?.remaining,caption,row?.reset);
            }).join('');
            return `<span class="modelLine" data-model="${group}"><span>${name}</span>${values}</span>`;
        }).join('');
        return start+head+(wide?quotaHeader():'')+lines+'</button>';
    }
    if(wide){
        const compact=mode==='B';
        const content=[[a,key==='Claude'?'5시간':compact?'단기':shortLabel(q),q.shortReset],[b,'주간',q.weekReset]]
            .filter(([v,p])=>v!==null||key==='Claude'&&p==='5시간')
            .map(([v,p,reset])=>v===null?'<span class="quota"><span class="periodName">5시간</span><strong>—</strong><span class="resetTime">미확인</span></span>':
                `<span class="quota"><span class="periodName">${p}${compact?'':' 잔여'}</span>
                <strong>${percent(v)}</strong>${resetTime(reset)}${compact?'':bar(v)}</span>`).join('');
        return start+`<span class="modelHead">${title}${age}</span>
            <span class="wideNumbers">${content||'—'}</span></button>`;
    }
    return start+`<span class="service">${title}${age}</span>${quotaValue(a,key==='Claude'?'5시간':shortLabel(q),q.shortReset,key==='Claude')}${quotaValue(b,'주간',q.weekReset)}</button>`;
}
function matrix(){
    return `<div class="matrix">${quotaHeader()}${quota('Codex')}${quota('Claude')}${quota('Antigravity')}</div>`;
}
function status(){
    return phone?`<div class="phoneMeter">${meter('RAM',true)}${meter('CPU',true)}</div>${matrix()}`:
        `<aside class="side">${meter('RAM')}<div class="duo">${meter('CPU')}${meter('GPU')}</div>${matrix()}</aside>`;
}
function strip(){
    const system=['RAM','CPU'].map(key=>
        `<button class="reading" data-detail="${key}" style="--accent:${colors[key]}">
          <span>${key}</span><b>${percent(metrics[key.toLowerCase()])}</b></button>`).join('');
    return `<div class="panel strip">${system}${quota('Codex',true)}${quota('Claude',true)}${quota('Antigravity',true)}</div>`;
}
function VariantC(){
    const limits=phone?matrix():`<div class="wideAI">${quota('Codex',true)}${quota('Claude',true)}${quota('Antigravity',true)}</div>`;
    return `<div class="stack"><div class="monitor">${meter('RAM')}${phone?'<div class="duo">':''}${meter('CPU')}${meter('GPU')}${phone?'</div>':''}</div>${limits}${grid(true)}</div>`;
}
function tabs(){return `<nav class="tabs" aria-label="작업 선택">${profiles.map(([t,ic],n)=>`<button data-tab="${n}" aria-pressed="${n===tab}">${icon(ic)}${t}</button>`).join('')}</nav>`}

function favoriteSlots(quick){
    return quick?(phone?3:6):phone?(mode==='A'&&!tab?9:12):mode==='A'?12:18;
}
function editFavorites(resume){
    const order=phone?phoneApps:appIds;
    const catalog=order.map(id=>{
        const [label,ic]=apps[appIds.indexOf(id)];
        return {id,label,icon:appIcon(ic)};
    });
    const {revision,favorites}=config.layout||{};
    dialog.close();
    MyDeskFavorites.open(catalog,favorites?favorites.split(','):[],favoriteSlots(mode==='C'),
        ids=>saveEditor('favorites',ids.join(','),revision),resume);
}
function grid(quick=false){
    const count=favoriteSlots(quick);
    const saved=config.layout?.favorites;
    const ids=(quick||!tab)&&saved?saved.split(','):quick?(phone?workApps:quickApps):phone&&tab===0?phoneApps:appIds;
    const list=quick||!tab?ids.map(id=>apps[appIds.indexOf(id)]):actions[tab].concat(apps.slice(0,6));
    const cols=phone?(sideways&&count===12?4:3):quick||mode==='B'?6:4;
    return `<div class="grid ${quick?'quick':''}" style="--cols:${cols};--rows:${count/cols}">
        ${list.slice(0,count).map(([text,ic,col],n)=>{
            const launch=quick||tab===0||n>=12;
            const id=launch?ids[n>=12&&tab?n-12:n]:shortcuts[tab][n];
            const work=launch&&workApps.includes(id);
            return `<button class="key" data-${launch?'launch':'shortcut'}="${id}" ${work?`data-work="${id}" aria-label="${text} 작업창 보기" title="${text} 작업창 보기"`:''} style="--accent:${col||palette[tab]}">
             ${work?icon('windows','taskBadge'):''}${launch?`<span class="lamp" aria-label="프로세스 실행 중" ${seen.has(id)?'':'hidden'}></span>`:''}${launch?appIcon(ic):icon(ic)}<span>${text}</span></button>`
        }).join('')}</div>`;
}
function sound(){
    const enabled=audio&&Number.isFinite(audio.volume);
    const volume=enabled?audio.volume:0;
    const muted=!!audio?.muted;
    const mic=audio?.micMuted;
    const title=muted?'음소거 해제':'스피커 음소거';
    return `<div class="media panel">
        <button class="before" data-media="prev" aria-label="이전 곡">${icon('prev')}</button>
        <button class="play" data-media="play" aria-label="재생 또는 일시정지">${icon('play')}</button>
        <button class="transport" data-media="next" aria-label="다음 곡">${icon('next')}</button><div class="sep"></div>
        <div class="volume"><button data-media="mute" class="${muted?'mute':''}" aria-label="${title}" aria-pressed="${muted}" ${enabled?'':'disabled'}>${icon(muted?'mute':'volume')}</button>
        <input type="range" aria-label="PC 음량" min="0" max="100" value="${volume}" style="--fill:${volume}%" ${enabled?'':'disabled'}><output>${enabled?volume+'%':'—'}</output></div>
        <div class="sep"></div><button class="mic ${mic?'mute':''}" data-media="mic" aria-label="마이크 음소거" aria-pressed="${!!mic}" ${typeof mic==='boolean'?'':'disabled'}>${icon(mic?'offmic':'mic')}</button></div>`;
}
function VariantA(){
    const info=status();
    const controls=tabs()+grid()+sound();
    if(sideways)return `<div class="content"><aside class="signals">${info}</aside><section class="deck">${controls}</section></div>`;
    return `<div class="content">${phone?'':info}<section class="deck">${phone?info:''}${controls}</section></div>`;
}
function VariantB(){return sideways?VariantA():`<div class="stack">${strip()}${tabs()}${grid()}${sound()}</div>`}

let boardRequest=0,boardPending,stepPending,usbDisconnected=false;
// Drafts stay in this WebView and use the destination's current revision only after reconnect.
const usbDrafts=new Map();
const draftKey=()=>config.layout?.device+':'+mode;
function stopStep(){
    if(!stepPending)return;
    clearTimeout(stepPending.timer);stepPending.resolve(false);stepPending=null;
}
function leaveLayout(){
    MyDeskTools.close();
    for(const job of toolCalls.values()){
        clearTimeout(job.timer);job.reject(Error('연결이 변경됐습니다.'));
    }
    toolCalls.clear();
    stopStep();
    const board=MyDeskBoards.close(),favorites=MyDeskFavorites.close();
    if((board||favorites)&&['iphone','ipad'].includes(config.layout?.device))
        usbDrafts.set(draftKey(),{board,favorites});
    if(boardPending){
        clearTimeout(boardPending.timer);boardPending.reject();boardPending=null;
    }
}
function restoreEditor(){
    const key=draftKey(),saved=usbDrafts.get(key);
    if(!saved)return;
    usbDrafts.delete(key);
    if(saved.board)MyDeskBoards.open(boardOptions(),0,saved.board);
    else editFavorites(saved.favorites);
}
function saveEditor(type,id,revision,extra={}){
    return new Promise((resolve,reject)=>{
        if(!host||!revision||boardPending||usbDisconnected||revision!==config.layout?.revision)return reject();
        const request=String(++boardRequest);
        boardPending={type:type+'Saved',request,resolve,reject,timer:setTimeout(()=>{
            boardPending=null;reject();
        },6000)};
        send(type,id,{revision,...extra,request});
    });
}
function boardAction(type,id,extra,wait,context){
    if(!wait){send(type,id,extra);return}
    if(!host||stepPending||usbDisconnected)return false;
    return new Promise(resolve=>{
        const step=String(++boardRequest);
        stepPending={step,resolve,context,timer:setTimeout(stopStep,7000)};
        send(type,id,{...extra,step});
    });
}
function boardOptions(){
    const {revision,boards,favorites}=config.layout||{};
    const selected=mode;
    const entries=MyDeskBoards.catalog(appIds.map((id,i)=>[id,apps[i][0],apps[i][1]]),
        ['prev','play','next','mute','mic','volume'],config.buttons,
        shortcuts.flatMap((ids,i)=>ids.map((id,n)=>['key:'+profileIds[i]+':'+id,profiles[i][0]+' '+actions[i][n][0],actions[i][n][1],profiles[i][0]+' 단축키'])));
    for(const id of workApps){
        const entry=entries.get('app:'+id);
        entries.set('work:'+id,{...entry,id:'work:'+id,group:'AI 작업창',label:entry.label+' 작업창'});
    }
    return {mode,entries,order:favorites?favorites.split(','):phone?phoneApps:appIds,
        board:boards?.[mode],running:id=>seen.has(id),notify:toast,
        reading(id){
            if(workApps.includes(id)){
                let value,deadline,label;
                if(id==='antigravity'){
                    const s=modelState(),r=s.rows.find(r=>r.period==='rolling')||s.rows[0];
                    value=r?.remaining;deadline=r?.reset;label=s.label;
                }else{
                    const name=id==='codex'?'Codex':'Claude',s=quotaState(name);
                    const weekly=id==='codex'&&s.a===null&&s.b!==null;
                    value=weekly?s.b:s.a;deadline=weekly?ai[name].weekReset:ai[name].shortReset;label=s.label;
                }
                return [percent(value),Number.isFinite(value)?deadline?resetLabel(deadline,unix()):'시각 미제공':label,value];
            }
            const n=id==='volume'?audio?.volume:metrics[id];
            return [percent(n),id==='volume'&&audio?.muted?'음소거':id==='ram'&&Number.isFinite(metrics.usedGB)?fmt(metrics.usedGB)+' GB':'',n];
        },
        run(key,wait=false,context){
            if(wait&&(revision!==config.layout?.revision||selected!==mode))return false;
            const [group,id,cmd]=key.split(':');
            if(group==='widget'){
                if(id==='time')return showDetail('pc');
                if(id==='volume')return showDetail('audio');
                showDetail(workApps.includes(id)?apps[appIds.indexOf(id)][0]:id.toUpperCase());
                if(workApps.includes(id)&&!pending.has(id))send('check',id);
            }else if(group==='media'){
                if(id==='quieter'||id==='louder'){
                    const volume=context?.volume??audio?.volume;
                    if(!Number.isFinite(volume)){toast('음량을 확인할 수 없습니다.');return false}
                    const value=String(Math.max(0,Math.min(100,volume+(id==='louder'?5:-5))));
                    return boardAction('media','volume',{value},wait,context);
                }
                return boardAction('media',id,{value:'0'},wait);
            }else if(group==='app')return boardAction('launch',id,{},wait);
            else if(group==='work')send('work',id);
            else if(group==='key')return boardAction('shortcut',cmd,{profile:id},wait);
            else if(group==='local')return boardAction('personal',key,{},wait);
        },
        save(board){
            return saveEditor('board',selected,revision,{data:JSON.stringify(board)});
        }
    };
}
function editBoard(){
    dialog.close();
    MyDeskBoards.open(boardOptions());
}
function render(){
    screenEl.className=phone?'phone':'pad';
    const custom=document.createElement('section');
    if(MyDeskBoards.mount(custom,boardOptions())){
        screenEl.innerHTML=head();
        screenEl.append(custom);
    }else screenEl.innerHTML=head()+({A:VariantA,B:VariantB,C:VariantC}[mode])();
}
// Never replace an active key or slider when a background sample arrives.
function updateData(){
    if(usbDisconnected)return;
    if(MyDeskBoards.active){
        MyDeskBoards.refresh();
        if(dialog.open&&['RAM','CPU','GPU','Codex','Claude','Antigravity'].includes(detailKey))showDetail(detailKey,true);
        return;
    }
    const set=(el,html)=>{
        const row=document.createElement('template');
        row.innerHTML=html.trim();
        const content=row.content.firstElementChild;
        if(content.innerHTML!==el.innerHTML)el.innerHTML=content.innerHTML;
    };
    if(mode==='B'&&!sideways){
        const parts=document.createElement('template');
        parts.innerHTML=strip();
        for(const node of parts.content.querySelectorAll('[data-detail]'))
            set($('.strip [data-detail="'+node.dataset.detail+'"]'),node.outerHTML);
    }
    else {
        $all('.meter,.ram').forEach(b=>set(b,meter(b.dataset.detail,!!b.closest('.phoneMeter'))));
        $all('.ai').forEach(b=>set(b,quota(b.dataset.detail,mode==='C'&&!phone)));
    }
    $all('.key .lamp').forEach(el=>el.hidden=!seen.has(el.closest('.key').dataset.launch));
    const media=$('.media');
    if(media&&!moving&&Date.now()>=holdUntil&&!media.contains(document.activeElement))set(media,sound());
    else if(media&&!moving&&Date.now()>=holdUntil){
        const focus=document.activeElement;
        const name=focus?.dataset.media;
        if(focus?.tagName!=='INPUT'){
            set(media,sound());
            if(name)media.querySelector('[data-media="'+name+'"]')?.focus({preventScroll:true});
        }
    }
    if(dialog.open&&['RAM','CPU','GPU','Codex','Claude','Antigravity'].includes(detailKey))showDetail(detailKey,true);
}
function saveLayout(){
    // The host associates this revision with a physical display, never a screen index from JS.
    if(config.layout)send('layout',mode,{revision:config.layout.revision,
        theme:document.documentElement.dataset.theme,shape:forcePhone?'phone':'auto'});
}
function setMode(key){
    if(!modes[key]||key===mode)return;
    stopStep();
    mode=key;
    render();
    saveLayout();
    $('#toast').hidden=true;
    restoreEditor();
}
function showDetail(k,refresh=false){
    const line=(a,b)=>`<div class="row entry"><span>${esc(a)}</span><b>${esc(b)}</b></div>`;
    const option=(a,attr,extra='')=>`<button class="row entry" ${attr}><span>${esc(a)}</span>${extra||icon('right','chev')}</button>`;
    let title=k,body='';
    if(k==='library'){
        title='전체 앱';
        body=option('업무 도구','data-desk-tools')+option(mode+'형 화면 편집','data-edit-screen')+option('즐겨찾기 편집','data-edit-favorites')+'<div class="library">'+apps.map(([text,ic,color],n)=>{
            const id=appIds[n];
            const attr=workApps.includes(id)?`data-work="${id}" aria-label="${text} 작업창 보기"`:`data-launch="${id}"`;
            return `<button ${attr} style="--accent:${color}">${appIcon(ic)}${text}</button>`;
        }).join('')+'</div>';
    }else if(k==='pc'){
        title='화면과 앱 설정';
        const device={iphone:'아이폰',ipad:'아이패드'}[config.layout?.device];
        const current=config.displays.find(d=>d.current);
        const usbScreen=(device||forcePhone)&&current&&!current.primary&&current.width&&current.height;
        const winTarget=nextOrientation(true);
        body=(device?line('배치와 테마 자동 저장',device+' · '+mode+'형'):'')+
            orientationButton(true)+
            (turn?option('상하 반전','data-action="flip"'):'')+
            option('업무 도구','data-desk-tools')+
            (usbScreen?line('Windows 화면',(current.width>current.height?'가로':'세로')+' · '+current.width+' × '+current.height)+
                (winTarget?option('Windows 화면도 '+(winTarget==='portrait'?'세로':'가로')+'로 전환','data-win-orientation="'+winTarget+'"'+(orientationTimer?' disabled':'')):'')+
                (config.full?option('현재 화면에 다시 맞추기','data-action="refit"'):'')+
                (nextOrientation()?'<p>'+rotationHint+' MyDesk의 배치와 크기가 함께 바뀝니다. 검은 여백이 보이면 spacedesk Viewer의 자동 회전을 끄고 화면이 꽉 차는 방향에서 다시 연결하세요.</p>':
                '<p>위 방향이 기기와 다르면 화면 회전 잠금을 풀고 spacedesk Viewer의 Settings → Rotation에서 Auto rotation을 켜세요.</p>'):'')+
            option(mode+'형 화면 편집','data-edit-screen')+option('내 버튼 관리','data-action="buttons"')+
            option('즐겨찾기 편집','data-edit-favorites')+MyDeskText.picker()+
            option(config.full?'창으로 돌아가기':'전체화면','data-action="fullscreen"','F11')+
            option('현재 화면 배치','data-action="phone"',forcePhone?'아이폰 고정':'자동')+
            option('활성 앱에 따라 전환','data-action="auto"',autoProfile?'켜짐':'꺼짐')+
            option('앱 실행 경로','data-detail="apps"')+
            '<div class="metric-label">선택한 화면에서 전체화면으로 열기</div>'+
            config.displays.map(d=>option('화면 '+(d.index+1)+(d.primary?' (기본)':''),'data-display="'+d.index+'"',
            `<span>${d.width} × ${d.height}${d.current?' (현재)':''}</span>`)).join('')+
            '<p>Windows에서 확장 화면을 선택하세요. 기기를 자동으로 감지하지 못한 경우 현재 화면 배치를 눌러 아이폰으로 고정할 수 있습니다.</p>'+
            option('작업 표시줄 알림 영역으로 숨기기','data-action="tray"')+
            '<p>좌우 방향키로 배치를 바꿀 수 있습니다. '+(device?'다시 연결하면 이 기기의 마지막 배치와 테마를 불러옵니다.':'USB 기기가 확인되면 아이폰과 아이패드의 배치와 테마를 따로 저장합니다.')+'</p>';
    }else if(k==='audio'){
        title='컴퓨터 음량';
        body='<input type="range" min="0" max="100" aria-label="컴퓨터 음량" value="'+(audio?.volume||0)+'"><output>'+percent(audio?.volume)+'</output>'+option('음소거 전환','data-media="mute"');
    }else if(k==='apps'){
        title='앱 실행 경로';
        body=option('화면 설정으로','data-detail="pc"')+
            '<p>버튼을 눌러 신뢰하는 프로그램의 EXE 파일을 선택하세요. 기본값으로 되돌려도 프로그램 파일은 유지됩니다.</p>'+
            config.bindable.map(id=>`<div class="row appRow">
            <button data-bind="${esc(id)}">${esc(apps[appIds.indexOf(id)][0])}<span>${esc(config.paths[id]||'자동 찾기')}</span></button>
            ${config.paths[id]?`<button class="reset" data-unbind="${id}">기본값</button>`:''}</div>`).join('');
    }else if(k==='RAM'){
        title='RAM 사용량';
        body=`<div class="detailnum">${fmt(metrics.usedGB)} <span class="mut">/ ${fmt(metrics.totalGB)} GB 사용 중</span></div>`+
          line('사용 가능',fmt(metrics.availableGB)+' GB')+
          '<div class="metric-label">메모리를 많이 쓰는 앱</div>'+
          (metrics.processes?.map(p=>`<div class="row entry" style="--accent:var(--mint)">
            <span class="app" title="${esc(p.name)}">${esc(p.name)}</span>${bar(100*p.mb/Math.max(1,metrics.processes[0].mb))}
            <span class="value">${p.mb>=1024?fmt(p.mb/1024)+' GB':Math.round(p.mb)+' MB'}</span></div>`).join('')||'<p>프로세스 집계 중</p>')+
          '<p>같은 이름의 프로세스를 합친 작업 집합 기준입니다. 공유 메모리는 중복될 수 있습니다.</p>';
    }else if(k==='CPU'||k==='GPU'){
        const values=historyData[k];
        title=k+' 사용률';
        body=`<div class="detailnum">${percent(metrics[k.toLowerCase()])}</div>`+
            (k==='CPU'?line('논리 프로세서',metrics.cores||'—'):'')+
            (values.length?line('최근 최고',percent(Math.max(...values)))+line('최근 평균',percent(values.reduce((a,b)=>a+b,0)/values.length))+'<p>최근 수집한 최대 30개 표본 기준입니다.</p>':'<p>측정을 기다리고 있습니다. Windows에서 값을 제공하지 않으면 — 로 표시합니다.</p>');
    }else if(k==='Antigravity'){
        const {rows,updated,source,err,label,cached}=modelState();
        title='Antigravity 잔여량';
        const measured=source==='Antigravity CLI'?'Antigravity CLI':source==='SPECTRA CLI'?'SPECTRA CLI':'SPECTRA';
        const counts=modelNames.map(([group,name])=>{
            const cells=periods.map(([period,caption])=>{
                const row=rows.find(v=>v.group===group&&v.period===period);
                const reset=row?.reset;
                const when=reset?new Date(reset*1000).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
                const left=row?Number(row.remaining.toFixed(2))+'%':'—';
                return `<div class="modelDetail"><span>${caption}</span><strong>${left}</strong>
                    <span>${when?esc(when)+' 초기화':row?'초기화 시각 미제공':'확인할 수 없음'}</span></div>`;
            }).join('');
            return `<section class="bucket"><h3>${name}</h3>${cells}</section>`;
        }).join('');
        body=line('조회 상태',label)+(updated?line(measured,checkedAt(updated)):'')+
            (rows.length?counts:'')+(err?`<p class="notice">${esc(err)}</p>`:'')+
            (cached?'<p>저장된 이전 수치입니다. 초기화된 구간은 표시하지 않습니다.</p>':'')+
            '<p>약 1분마다 Antigravity CLI로 조회합니다. SPECTRA에 더 최신 기록이 있으면 바로 반영합니다.</p>'+
            refreshControl('antigravity')+
            option('Antigravity 작업창 보기','data-work="antigravity"');
    }else if(ai[k]){
        const q=ai[k],id=k.toLowerCase();
        const {a,b,err,label,updated,cached}=quotaState(k);
        title=k+' 사용 한도';
        body=line('프로세스',seen.has(id)?'실행 중':'감지되지 않음')+
            line('조회 상태',label)+
            (a===null&&b!==null&&k!=='Claude'?'':line((k==='Claude'?'5시간':shortLabel(q))+' 잔여',a===null?'미확인':percent(a)))+
            (a!==null?line((k==='Claude'?'5시간 한도':'단기')+' 초기화까지',q.shortReset===null?'시각 미제공':resetLabel(q.shortReset,unix()))+(q.shortCached?line('단기 이전 값 확인',checkedAt(q.shortUpdated)):''):'')+
            line('주간 잔여',b===null?'미확인':percent(b))+
            (b!==null?line('주간 초기화까지',resetLabel(q.weekReset,unix()))+(q.weekCached?line('주간 이전 값 확인',checkedAt(q.weekUpdated)):''):'')+
            (!cached||updated&&(q.shortCached!==q.weekCached)?line('마지막 확인',checkedAt(updated)):'')+
            (err?`<p class="notice">${esc(err)}</p>`:'')+
            (id==='codex'&&codexNotice?`<p class="notice" role="status">${esc(codexNotice)}</p>`:'')+
            (k==='Codex'?'<p>약 1분마다 Codex에서 직접 조회합니다. 계정이 제공하는 구간만 표시합니다.</p>':
            '<p>약 2분마다 SPECTRA로 Claude 한도를 조회합니다. Claude Code 상태 표시줄에서 새 기록이 들어오면 바로 반영합니다.</p>')+
            refreshControl(id)+
            option(k+' 열기','data-launch="'+id+'"');
    }else return;
    if(refresh&&detailKey===k&&dialog.open){
        if($('#details').innerHTML!==body){
            const active=document.activeElement;
            const at=active?.dataset.limits?'[data-limits]':active?.dataset.launch?'[data-launch]':active?.dataset.work?'[data-work]':'';
            $('#details').innerHTML=body;
            if(at)dialog.querySelector(at)?.focus({preventScroll:true});
        }
        return;
    }
    if(detailKey==='RAM'&&k!=='RAM')send('details');
    detailKey=k;
    dialog.innerHTML=`<div class="lead row"><h2 id="title">${esc(title)}</h2><button class="close" aria-label="닫기" data-close>${icon('x')}</button></div><div id="details">${body}</div>`;
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
    if(k==='RAM')send('details',k);
}
function handleMessage({data:m}){
    switch(m.type){
        case 'toolsResult': {
            const job=toolCalls.get(m.request);
            if(!job)break;
            clearTimeout(job.timer);toolCalls.delete(m.request);
            if(m.ok)job.resolve(m.data);
            else job.reject(Error(m.error||'업무 도구를 실행하지 못했습니다.'));
            break;
        }
        case 'disconnected':
            if(['iphone','ipad'].includes(config.layout?.device)){
                usbDisconnected=true;
                leaveLayout();
            }
            break;
        case 'stepResult':
            if(stepPending&&m.step===stepPending.step){
                const {timer,resolve,context}=stepPending;
                clearTimeout(timer);stepPending=null;
                const ok=m.ok===true&&(!context||(Number.isFinite(m.volume)&&m.volume>=0&&m.volume<=100));
                if(ok&&context)context.volume=m.volume;
                resolve(ok);
            }
            break;
        case 'favoritesSaved':
        case 'boardSaved':
            if(boardPending&&m.type===boardPending.type&&m.request===boardPending.request){
                clearTimeout(boardPending.timer);
                if(m.ok===true){boardPending.resolve();toast(m.type==='boardSaved'?'화면을 저장했습니다.':'즐겨찾기를 저장했습니다.')}
                else boardPending.reject();
                boardPending=null;
            }
            break;
        case 'orientationResult':finishOrientation(m.message);break;
        case 'config': {
            const changed=m.layout && (usbDisconnected||m.layout.revision!==config.layout?.revision || m.layout.device!==config.layout?.device);
            const offered=m.usbOffer!==config.usbOffer;
            const rotated=m.phoneOrientation!==config.phoneOrientation||m.full!==config.full||offered;
            const moved=config.displays.find(d=>d.current)?.index!==m.displays.find(d=>d.current)?.index;
            const resetTurn=turn&&(rotated||moved||changed||!m.full||m.layout?.device!=='iphone');
            if(resetTurn)turn=0;
            const reordered=m.layout?.favorites!==config.layout?.favorites||
                m.layout?.boards?.[mode]!==config.layout?.boards?.[mode]||
                JSON.stringify(m.buttons)!==JSON.stringify(config.buttons);
            if(changed)leaveLayout();
            usbDisconnected=false;
            config=m;
            if(m.layout)MyDeskText.apply(m.layout.size,m.layout.face);
            if(changed){
                finishOrientation();
                if(dialog.open)dialog.close();
                moving=false;
                tab=0;
                mode=Object.hasOwn(modes,m.layout.mode)?m.layout.mode:'A';
                forcePhone=m.layout.forcePhone===true;
            }else if(!m.layout&&moved)forcePhone=false;
            applyTheme(m.theme);
            if(sizeLayout()||changed||reordered||rotated||resetTurn||moved)render();
            if(changed)restoreEditor();
            $('.screenTool').innerHTML=icon(config.full?'collapse':'expand');
            if(!m.phoneOrientation||changed)rotationHintShown=false;
            if(!nextOrientation())hideRotationHint();
            else if(!rotationHintShown&&!dialog.open){
                rotationHintShown=true;
                toast(rotationHint,5000);
            }
            if(offered&&m.usbOffer&&!dialog.open)toast('오른쪽 위 USB 버튼으로 '+m.usbOffer+' 화면을 확인하세요.',6500);
            if(dialog.open&&['pc','apps'].includes(detailKey))showDetail(detailKey,true);
            break;
        }
        case 'sample':
            metrics=m.fields||{};audio=m.sound;lastSample=Date.now();
            const names=new Set((metrics.running||[]).map(n=>n.toLowerCase()));
            seen=new Set(Object.keys(processMap).filter(key=>processMap[key].some(n=>names.has(n))));
            for(const [key,line] of Object.entries(historyData)){
                const v=metrics[key.toLowerCase()];
                if(Number.isFinite(v))line.push(v);else line.length=0;
                if(line.length>30)line.shift();
            }
            updateData();
            break;
        case 'foreground':
            currentApp=m.profile;
            if(autoProfile&&!MyDeskBoards.active&&!MyDeskBoards.editing&&currentApp&&profileIds.includes(currentApp)&&!dialog.open&&tab!==profileIds.indexOf(currentApp)&&!moving){
                tab=profileIds.indexOf(currentApp);if(mode!=='C')render();
            }
            break;
        case 'cooldown':
            if(workApps.includes(m.id)&&Number.isFinite(m.seconds)){
                blockedUntil[m.id]=unix()+Math.min(1800,Math.max(0,m.seconds));
                updateData();
            }
            break;
        case 'pending':delete blockedUntil[m.id];if(m.id==='codex')codexNotice='';pending.add(m.id);updateData();break;
        case 'limits':
            if(!workApps.includes(m.id))break;
            pending.delete(m.id);
            delete blockedUntil[m.id];
            if(m.id==='codex')codexNotice='';
            if(m.id==='antigravity')saveModels(m.value||{});
            else saveQuota(m.id==='codex'?'Codex':'Claude',m.value||{});
            updateData();break;
        case 'launched':
            if(autoProfile&&!MyDeskBoards.active&&profileIds.includes(m.id)&&mode!=='C'){tab=profileIds.indexOf(m.id);render()}
            toast(m.message);break;
        case 'notice':
            if(detailKey==='Codex'&&dialog.open&&/Codex.*초/.test(m.message)){
                codexNotice=m.message;clearTimeout(cooldownTimer);
                cooldownTimer=setTimeout(()=>{codexNotice='';updateData()},5000);
                showDetail('Codex',true);break;
            }
            if(dialog.open){
                dialog.querySelector('.feedback')?.remove();
                let p=document.createElement('p');p.className='feedback notice';p.textContent=m.message;$('#details').prepend(p);
                dialog.scrollTop=0;
            }else toast(m.message);
            break;
    }
}
dialog.addEventListener('close',()=>{
    if(detailKey==='RAM')send('details');
    if(detailKey==='library')dialog.replaceChildren();
    detailKey='';
});
MyDeskText.onChange(()=>{
    if(config.layout)send('typography',String(MyDeskText.size),{revision:config.layout.revision,face:MyDeskText.face});
    showDetail('pc',true);
});
document.addEventListener('click',event=>{
    const el=event.target.closest('button');
    if(!el){
        if(event.target===dialog&&event.target.closest('dialog')&&
            (event.clientX<dialog.getBoundingClientRect().left||event.clientX>dialog.getBoundingClientRect().right||
             event.clientY<dialog.getBoundingClientRect().top||event.clientY>dialog.getBoundingClientRect().bottom))dialog.close();
        return;
    }
    const d=el.dataset;
    if('themeSwitch' in d){
        const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';
        applyTheme(theme);
        if(config.layout)saveLayout();
        else send('theme',theme);
    }
    else if('attachUsb' in d&&config.usbOffer){
        if(dialog.open)dialog.close();
        send('usb','',{offer:config.usbOffer});
    }
    else if('deskTools' in d){
        dialog.close();
        MyDeskTools.open({wireless:false,call:callTool,work:id=>send('work',id)});
    }
    else if('editScreen' in d)editBoard();
    else if('editFavorites' in d)editFavorites();
    else if(d.mode)setMode(d.mode);
    else if(d.detail){
        showDetail(d.detail);
        const provider=d.detail.toLowerCase();
        if(d.detail==='pc')send('configure');
        else if(workApps.includes(provider)&&!pending.has(provider))send('check',provider);
    }
    else if(d.bind)send('bind',d.bind);
    else if(d.unbind)send('unbind',d.unbind);
    else if(d.limits)send('limits',d.limits);
    else if(d.action==='phone'){
        forcePhone=!forcePhone;
        saveLayout();
        if(sizeLayout())render();
        showDetail('pc',true);
    }
    else if(d.orientation){
        if(orientationTimer||d.orientation!==nextOrientation())return;
        turnDashboard(false);
    }
    else if(d.action==='flip'){
        if(turn&&!orientationTimer&&nextOrientation())turnDashboard(true);
    }
    else if(d.winOrientation){
        if(orientationTimer||d.winOrientation!==nextOrientation(true))return;
        if(dialog.open)dialog.close();
        $all('[data-orientation],[data-win-orientation]').forEach(b=>b.disabled=true);
        orientationTimer=setTimeout(()=>finishOrientation('화면 방향을 확인하지 못했습니다. USB 연결을 확인하세요.'),8000);
        send('orientation',d.winOrientation,{revision:config.layout.revision});
    }
    else if(d.action==='refit'){
        dialog.close();
        send('refit');
        window.scrollTo(0,0);
        sizeLayout();
        render();
    }
    else if(d.action==='auto'){autoProfile=!autoProfile;showDetail('pc',true)}
    else if(d.action||d.display!=null){dialog.close();send(d.action||'display',d.display)}
    else if('close' in d)dialog.close();
    else if(d.tab!=null){tab=+d.tab;render()}
    else if(d.work){dialog.close();send('work',d.work)}
    else if(d.launch){dialog.close();send('launch',d.launch)}
    else if(d.shortcut)send('shortcut',d.shortcut,{profile:profileIds[tab]});
    else if(d.media)send('media',d.media,{value:'0'});
});
document.addEventListener('pointerdown',e=>{if(e.target.type==='range')moving=true});
for(const evt of ['pointerup','pointercancel','blur'])window.addEventListener(evt,()=>{moving=false});
document.addEventListener('input',e=>{
    if(e.target.type!=='range')return;
    holdUntil=Date.now()+750;
    e.target.style.setProperty('--fill',e.target.value+'%');$('output').textContent=e.target.value+'%';
    send('media','volume',{value:e.target.value});
});
document.addEventListener('change',e=>{if(e.target.type==='range')e.target.blur()});
document.addEventListener('keydown',e=>{
    if(MyDeskBoards.editing||MyDeskTools.active)return;
    if(e.key==='F11'){e.preventDefault();dialog.close();send('fullscreen');return}
    if(dialog.open||$('#favorites')||e.target.matches('input,select,textarea,[contenteditable]')||e.altKey||e.metaKey||e.ctrlKey)return;
    if(e.key==='Escape'){e.preventDefault();send('escape');return}
    if(['ArrowLeft','ArrowRight'].includes(e.key)){
        e.preventDefault();setMode('ABC'[('ABC'.indexOf(mode)+(e.key==='ArrowRight'?1:2))%3]);
    }
});
window.addEventListener('resize',()=>{
    if(sizeLayout())render();
});
setInterval(()=>{
    $('.time').textContent=clock();
    tickResets();
    MyDeskBoards.refresh();
    const id=detailKey.toLowerCase();
    if(dialog.open&&blockedUntil[id]){
        if(blockedUntil[id]<=unix())delete blockedUntil[id];
        showDetail(detailKey,true);
    }
    if(lastSample&&Date.now()-lastSample>10000){
        metrics={};audio=null;seen.clear();lastSample=0;
        for(const line of Object.values(historyData))line.length=0;
        updateData();
    }
},1000);
render();
if(host){host.addEventListener('message',handleMessage);send('ready')}
else toast('MyDesk.exe에서 실행하세요.');
