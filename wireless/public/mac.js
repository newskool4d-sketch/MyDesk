'use strict';
/* Live Mac deck. The host owns the allow-list and location of each action. */
const $=(sel,root=document)=>root.querySelector(sel);
const $$=(sel,root=document)=>Array.from(root.querySelectorAll(sel));
const paths={
  home:'M3.5 10.2 12 3l8.5 7.2V20a1 1 0 0 1-1 1H15v-7H9v7H4.5a1 1 0 0 1-1-1Z',
  bolt:'M13.6 2 3.7 13h7L10 22l10.3-11h-7.6z',
  pulse:'M2 12h4.8l3.4-9 4.1 18 3.2-9H22',
  next:'m9 6 6 6-6 6', down:'m6 9 6 6 6-6',up:'m6 15 6-6 6 6',back:'m15 6-6 6 6 6',
  pen:'m4 16 12.7-12.7a2 2 0 0 1 2.9 0l1.1 1.1a2 2 0 0 1 0 2.9L8 20l-5 1zM14.5 5.5l4 4',
  moon:'M20.9 13.3A9 9 0 0 1 10.7 3.1a9.2 9.2 0 1 0 10.2 10.2Z',
  sun:'M16.2 12a4.2 4.2 0 1 1-8.4 0 4.2 4.2 0 0 1 8.4 0ZM12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.5 1.5m11.2 11.2 1.5 1.5m0-14.2-1.5 1.5M6.4 17.6l-1.5 1.5',
  grid:'M4 3h5q1 0 1 1v5q0 1-1 1H4q-1 0-1-1V4q0-1 1-1Zm11 0h5q1 0 1 1v5q0 1-1 1h-5q-1 0-1-1V4q0-1 1-1ZM4 14h5q1 0 1 1v5q0 1-1 1H4q-1 0-1-1v-5q0-1 1-1Zm11 0h5q1 0 1 1v5q0 1-1 1h-5q-1 0-1-1v-5q0-1 1-1Z',
  time:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  sound:'M3 9h4l5-4v14l-5-4H3ZM15.6 8.2a5.3 5.3 0 0 1 0 7.6m3-10.6a9.5 9.5 0 0 1 0 13.6',
  mute:'M3 9h4l5-4v14l-5-4H3ZM16 10l5 5m0-5-5 5',
  close:'M6 6l12 12m0-12L6 18',plus:'M5 12h14M12 5v14',ok:'m4 12 5 5L20 6',
  folder:'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm0 3h18',
  cpu:'M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM9 9h6v6H9ZM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  ram:'M3 5h18q1 0 1 1v10q0 1-1 1H3q-1 0-1-1V6q0-1 1-1ZM7 9v4m5-4v4m5-4v4M5 17v3m5-3v3m4-3v3m5-3v3',
  refresh:'M20 8a9 9 0 0 0-15-2L3 9m0-5v5h5m-4 7a9 9 0 0 0 15 2l2-3m0 5v-5h-5',
  codex:'M7 7V5h10v2M8 9l3.25 3L8 15m5 0h3.5',
  find:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  copy:'M5 15H4q-1 0-1-1V4q0-1 1-1h10q1 0 1 1v1M9 8h11q1 0 1 1v11q0 1-1 1H9q-1 0-1-1V9q0-1 1-1Z',
  pc:'M5 4h14q1 0 1 1v11H4V5q0-1 1-1ZM2 19h20',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  phone:'M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2ZM11 19h2',
  pad:'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM10 17h4',
  duo:'M3 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 5v14',
  trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7'
};
const icon=name=>`<svg class="ico ic-${name}" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`;
const LOGO='<img src="/mark.svg" width="34" height="34" alt="">';
const img=id=>`<img class="app-icon icon-${id}" src="/icons/${id}" alt="" draggable="false">`;
const labels={aside:'Aside',chrome:'Chrome',browser:'Safari',kakao:'카카오톡',good:'Goodnotes',obsidian:'Obsidian',chatgpt:'ChatGPT',claude:'Claude',gemini:'Gemini',antigravity:'Antigravity',explorer:'Finder',excel:'Excel',keynote:'Keynote',note:'메모',calc:'계산기',music:'음악',settings:'시스템 설정',drive:'Google Drive',pages:'Pages',preview:'미리보기',mail:'Mail',canva:'Canva',shortcuts:'단축어',reminders:'미리 알림',clock:'시계',taskmgr:'활성 상태 보기',codex:'Codex',ppt:'PowerPoint',hwp:'한글',calendar:'캘린더'};
const addedApps={ieum:'이음 오피스',orbit:'Orbit',spectra:'SPECTRA'};
Object.assign(labels,addedApps);
const aliases={ieum:'이음오피스 IeumOffice Ieum Office',orbit:'오빗 오비트',spectra:'스펙트라 스팩트라'};
const sets={
  phone:['aside','chrome','browser','kakao','good','obsidian','chatgpt','claude','gemini',...Object.keys(addedApps)],
  pad:['aside','chrome','browser','explorer','kakao','good','obsidian','excel','chatgpt','claude','gemini','antigravity',...Object.keys(addedApps)]
};
const pages=[['home','홈'],['bolt','바로가기'],['pulse','상태']];
const actions={
  drive:['Google Drive','Chrome','drive'],downloads:['다운로드','Finder','folder'],work:['업무 시작','앱 함께 열기','bolt'],
  calendar:['Google 캘린더','시스템 기본','time'],docs:['문서','Finder','folder'],ai:['AI 작업','앱 함께 열기','bolt']
};
const groups=[['문서 작업',['ieum','explorer','excel','good','obsidian','keynote','preview']],['AI 작업',['chatgpt','claude','gemini','antigravity']],['브라우저',['aside','chrome','browser']],['기타',['orbit','spectra']]];
const attributes=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const extras=Object.fromEntries(Object.entries(actions).map(([key,[name]])=>['quick-'+key,name]));
const allNames={...labels,...extras};
const bundles={'quick-work':['explorer','excel','obsidian'],'quick-ai':['chatgpt','claude','gemini']};
const browserNames={system:'시스템 기본',aside:'Aside',chrome:'Chrome',browser:'Safari'};
const siteSettings={drive:'browser',calendar:'calendarBrowser'};
const categories=[
 ['전체',Object.keys(allNames)],
 ['브라우저',['aside','chrome','browser']],
 ['문서',['ieum','good','obsidian','excel','keynote','note','pages','preview','canva','drive','ppt','hwp']],
 ['AI',['chatgpt','claude','gemini','antigravity','codex']],
 ['웹사이트',['quick-drive','quick-calendar']],
 ['폴더',['quick-downloads','quick-docs']],
 ['기능',['quick-work','quick-ai','settings','calc','shortcuts','reminders','music','calendar','taskmgr','clock','mail']],
 ['기타',['orbit','spectra','explorer']]
];
const cap=m=>m.pad?16:12;
const known=id=>Object.hasOwn(labels,id);
const visual=id=>known(id)?img(id):shortMark(id.slice(6));
function canUse(m,id){
    if(Object.hasOwn(bundles,id))return bundles[id].every(item=>m.allowed.has(item));
    return m.allowed.has(id)&&Object.hasOwn(allNames,id);
}
const defaults=m=>sets[m.pad?'pad':'phone'].filter(id=>canUse(m,id));
const prefsFor=m=>m.data.mac.preferences;
function listFor(m,ids){return ids.filter(id=>canUse(m,id))}
const model={
    unit:$('#mac'),tab:0,group:0,theme:'dark',pad:false,category:0,query:'',browser:'system',calendarBrowser:'system',
    selected:-1,edit:null,overlay:null,notice:null,data:null,running:new Set(),allowed:new Set(),favorites:[],
    samples:{cpu:[],ram:[]},busy:false,generation:0,connected:false,volumeUntil:0
};
const percent=n=>Number.isFinite(n)?Math.round(n)+'%':'—';
const number=n=>Number.isFinite(n)?Math.round(n)+'<em>%</em>':'<span class="dash">—</span>';
const currentTime=()=>Math.floor(Date.now()/1000);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function timeLeft(item){
    if(!item.reset)return '시각 미제공';
    const mins=Math.ceil((item.reset-currentTime())/60);
    if(mins<=0)return '갱신 대기';
    const hour=Math.floor(mins/60);
    return hour>23?Math.floor(hour/24)+'일 '+hour%24+'시간':hour?hour+'시간 '+mins%60+'분':mins+'분';
}
function rows(m,id){
    if(!m.data.usage||!m.connected)return [];
    return (m.data.quotas[id]||[]).filter(row=>(row.reset??row.at+300)>currentTime());
}
function quota(m,id){
    const values=rows(m,id);
    const entry=id==='claude'?values.find(row=>row.label==='5시간'):values.find(row=>row.label==='단기')||values[0];
    const empty=!m.connected?'연결 끊김':!m.data.usage?'공유 꺼짐':'조회 대기';
    const label=entry?.label||(id==='claude'?'5시간':'');
    return {title:id==='codex'?'Codex':'Claude',label,entry,values,
       note:entry?timeLeft(entry)+(entry.reset?' 후 초기화':''):empty};
}
function updated(m){
    if(!m.connected)return '오프라인';
    if(!m.data.usage)return '공유 꺼짐';
    const last=Math.max(0,...['codex','claude'].flatMap(id=>rows(m,id).map(row=>row.at)));
    if(!last)return '자료 대기 중';
    const mins=Math.max(0,Math.floor((currentTime()-last)/60));
    return mins<1?'방금 업데이트':mins<60?mins+'분 전':Math.floor(mins/60)+'시간 전';
}
function provider(id){
  const drawing=id==='codex'?'<svg viewBox="0 0 24 24"><rect x="1.4" y="1.4" width="21.2" height="21.2" rx="6" fill="none" stroke="currentColor" stroke-width="1.95"/><path d="m7 8 4 4-4 4m6 0h4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>':
    `<svg viewBox="0 0 24 24">${Array.from({length:13},(_,i)=>`<path transform="rotate(${i*360/13-12} 12 12)" d="M10.7 12 11 ${i%3===0?2:0.9}q1.2-.9 2.1.2L13.2 12z"/>`).join('')}<circle cx="12" cy="12" r="2"/></svg>`;
  return `<span class="provider" aria-hidden="true">${drawing}</span>`;
}
function waves(id){
 const warm=id==='claude';
 const parts=Array.from({length:28},(_,i)=>{
   const y=i*2.15, p=warm?
   `M-6 ${37+y} C47 ${155-y*.42} 81 ${-15+y*1.55} 138 ${55+y*.42} S217 ${58-y*1.52} 273 ${-2+y*.6}`:
   `M-6 ${112-y*.4} C51 ${-13+y*1.4} 93 ${138-y*.36} 149 ${65-y*.69} S225 ${8+y*1.9} 270 ${-33+y*.97}`;
   return `<path d="${p}" stroke-width=".86" opacity="${.19+.42*Math.sin(Math.PI*i/28)}"/>`;
 }).join('');
 return `<svg viewBox="0 0 250 110" class="contours" preserveAspectRatio="none" aria-hidden="true">${parts}</svg>`;
}

function quotaContents(m,id,detail=false){
    const q=quota(m,id);
    return `${waves(id)}
      <span class="limit-title">${provider(id)}${detail?'':q.title}<span class="period">${q.label}${detail?' 잔여량':''}</span></span>
      <strong class="limit-value">${number(q.entry?.left)}</strong>
      <span class="track"><span class="fill" style="--amount:${q.entry?.left??0}%"></span></span>
      <span class="limit-note">${icon('time')}<span class="quota-time">${q.note}</span>${detail?'':icon('next')}</span>`;
}
function quotaCard(m,id){
    return `<button class="limit-card ${id}" data-op="quota" data-id="${id}">${quotaContents(m,id)}</button>`;
}
let chartId=0;
function spark(m,id){
    const values=m.samples[id];
    if(!m.connected||values.length<2)return '';
    const key='plot-'+id+'-'+(++chartId);
    const path=values.map((y,i)=>(i?'L':'M')+(i*225/(values.length-1)).toFixed(1)+' '+(80-.78*y).toFixed(1)).join(' ');
    return `<svg class="chart" viewBox="0 0 225 82" aria-hidden="true" preserveAspectRatio="none">
        <defs><linearGradient id="${key}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="currentColor" stop-opacity=".33"/><stop offset="100%" stop-color="currentColor" stop-opacity=".02"/></linearGradient></defs>
        <path d="${path} L225 82 H0Z" fill="url(#${key})"/><path d="${path}" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" fill="none"/></svg>`;
}
function metricContents(m,id){
    return `<span class="metric-name">${icon(id)}${id==='cpu'?'CPU':'메모리'}</span><strong class="metric-value">${number(m.connected?m.data.stats[id]:null)}</strong>${spark(m,id)}`;
}
function metric(m,id){
    return `<button class="panel metric ${id}" data-op="metric" data-id="${id}">${metricContents(m,id)}</button>`;
}
function tile(m,id){
 return `<button class="app-tile panel" data-id="${id}" data-op="app" aria-label="${labels[id]} 열기${m.running.has(id)?', 실행 중':''}">${img(id)}<span class="app-name">${labels[id]}</span><i class="live" ${m.running.has(id)?'':'hidden'}></i></button>`;
}
function shortMark(id){
 const key=actions[id][2];
 return `<span class="short-mark ${key==='bolt'?'launch':''}">${key==='drive'?(model.allowed.has('drive')?img('drive'):icon('folder')):icon(key)}</span>`;
}
function quick(m,id){
 const [name]=actions[id];
 return `<button data-op="quick" data-id="${id}" class="panel quick-btn">${shortMark(id)}<span class="quick-name"><strong>${name}</strong><small>${actionHint(m,id)}</small></span></button>`;
}

function actionHint(m,id){
    if(Object.hasOwn(siteSettings,id)){
        const selected=m[siteSettings[id]];
        return selected==='system'||m.allowed.has(selected)?browserNames[selected]:'다시 선택';
    }
    const bundle=bundles['quick-'+id];
    return bundle?'앱 '+bundle.length+'개 열기':actions[id][1];
}
function sound(m){
    return `<div class="panel sound"><button class="sound-btn" data-op="mute" aria-label="음소거">${icon('sound')}</button>
      <input aria-label="맥북 음량" type="range" min="0" max="100" disabled><output>—</output>
      <button data-op="library" aria-label="전체 메뉴" class="menu-btn">${icon('grid')}</button></div>`;
}
function drawSound(m,preview){
    const box=$('.sound',m.unit);
    if(!box||(!preview&&Date.now()<m.volumeUntil))return;
    const sound=preview||m.data.sound;
    const valid=m.connected&&Number.isFinite(sound?.volume);
    const input=$('input',box),btn=$('.sound-btn',box);
    input.disabled=btn.disabled=!valid;
    if(!preview)input.value=valid?sound.volume:0;
    input.style.setProperty('--amount',(!valid||sound.muted?0:sound.volume)+'%');
    $('output',box).textContent=valid?(sound.muted?'음소거':sound.volume+'%'):'—';
    btn.innerHTML=icon(valid&&sound.muted?'mute':'sound');
    btn.setAttribute('aria-pressed',String(valid&&sound.muted));
}
function mast(m){
 const theme=m.theme==='dark'?'sun':'moon';
 return `<div class="mast">
   <h1 class="brand">${LOGO}MyDesk</h1>
   <button class="host" data-op="host" aria-label="MacBook 연결 상태와 화면 설정"><i class="online"></i>MacBook${icon('down')}</button>
   <nav class="tabs" role="tablist" aria-label="화면">${pages.map(([ic,n],i)=>`<button data-op="tab" data-id="${i}" role="tab" aria-selected="${m.tab===i}">${icon(ic)}${n}</button>`).join('')}</nav>
   <div class="commands"><button data-op="theme" class="round theme-button" aria-label="테마 전환">${icon(theme)}</button><button data-op="edit" class="action-btn">${icon('pen')}편집</button></div>
 </div>`;
}
function title(name,option=''){
 return `<div class="title-row"><h2>${name}</h2>${option}</div>`;
}
const menuButton=`<button class="link" data-op="library">전체 메뉴${icon('next')}</button>`;

function limits(m){
    return `<section class="group limits">${title('AI 잔여량',`<span class="ago">${icon('refresh')} <span class="stamp">${updated(m)}</span></span>`)}
       <div class="limit-grid">${quotaCard(m,'codex')}${quotaCard(m,'claude')}</div></section>`;
}
function meters(m){
 return `<section class="group meters">${title('Mac 상태',`<button class="link" data-op="tab" data-id="2">자세히${icon('next')}</button>`)}<div class="meter-grid">${metric(m,'cpu')}${metric(m,'ram')}</div></section>`;
}
function home(m){
 return `<div class="page home">
   <div class="stack primary">
     <section class="group launchers">${title('즐겨찾기',menuButton)}
       <div class="tile-grid">${m.favorites.map(id=>asTile(m,id)).join('')}${m.favorites.length<cap(m)?`<button class="app-tile empty" data-op="add-home" aria-label="즐겨찾기 추가">${icon('plus')}<span class="app-name">추가</span></button>`:''}</div>
     </section>
     <section class="group quick">${title('빠른 실행',`<button class="link" data-op="tab" data-id="1">더 보기${icon('next')}</button>`)}
       <div class="quick-grid">${['work','drive','downloads'].filter(id=>canUse(m,'quick-'+id)).map(id=>quick(m,id)).join('')}</div>
     </section>
   </div>
   <div class="stack monitor">${limits(m)}${meters(m)}${sound(m)}</div>
 </div>`;
}

function render(m){
    const u=m.unit;
    u.className='unit '+(m.pad?'pad':'phone');
    u.dataset.theme=document.documentElement.dataset.theme=m.theme;
    $('meta[name="theme-color"]').content=m.theme==='dark'?'#0d111b':'#f3f6fb';
    u.innerHTML=(m.edit?editor(m):'<div class="workspace">'+mast(m)+(m.tab===0?home(m):m.tab===1?shortcuts(m):statePage(m))+'</div>')+
        '<div class="layer" hidden></div><div class="toast" role="status" hidden></div>';
    drawSound(m);
    if(m.overlay)sheet(m);
}
function asTile(m,id){
 return known(id)?tile(m,id):`<button class="panel app-tile" data-op="quick" data-id="${id.slice(6)}">${visual(id)}<span class="app-name">${allNames[id]}</span></button>`;
}
function shortLine(m,id){
 return `<button class="choose-web panel" data-op="browser" data-id="${id}">${shortMark(id)}<span class="line-copy"><b>${actions[id][0]} 열기</b><small>이 사이트에 사용할 브라우저</small></span><span class="picked">${actionHint(m,id)}</span>${icon('next')}</button>`;
}
function shortcuts(m){
  const [name,group]=groups[m.group],ids=listFor(m,group);
  const sites=Object.keys(siteSettings).filter(id=>canUse(m,'quick-'+id));
  return `<div class="page shortcut-page">
    <div class="stack group-left">
      ${title('작업별 앱',menuButton)}
      <div class="pills" role="group" aria-label="앱 그룹">${groups.map(([n],i)=>`<button data-op="group" data-id="${i}" aria-pressed="${i===m.group}">${n}</button>`).join('')}</div>
      <div class="tile-grid">${ids.map(id=>tile(m,id)).join('')||'<p class="empty-result">이 분류에 공유한 앱이 없습니다.</p>'}</div>
      <button class="bundle solid"${dis(!ids.length)} data-op="bundle">${icon('bolt')}${name} 앱 ${ids.length}개 함께 열기</button>
    </div>
    <div class="stack group-right">
      ${title('빠른 실행')}
      <div class="quick-grid">${['work','ai','drive','calendar','downloads','docs'].filter(id=>canUse(m,'quick-'+id)).map(id=>quick(m,id)).join('')}</div>
      ${sites.length?title('브라우저 설정')+sites.map(id=>shortLine(m,id)).join(''):''}
    </div>
  </div>`;
}
function statePage(m){
  const running=Array.from(m.running);
  return `<div class="page state-page">
    <div class="stack group-left">
      ${limits(m)}
      <div class="info">
        ${title('실행 중인 앱',menuButton)}
        <div class="tile-grid running-apps">${running.map(id=>tile(m,id)).join('')}</div>
      </div>
    </div>
    <div class="stack group-right">
      ${title('Mac 상태',`<span class="ago"><i class="online"></i><span class="link-state">연결됨</span></span>`)}
      <div class="meter-grid">${metric(m,'cpu')}${metric(m,'ram')}</div>
      ${title('MacBook 스피커')+sound(m)}
      <div class="sub-note">등록 기기에 공유한 앱 중 실행 중인 항목을 표시합니다.</div>
    </div>
  </div>`;
}
function editCell(m,i){
 const id=m.edit[i],focus=m.selected===i;
 return id?`<button data-op="select" data-id="${i}" class="app-tile panel" aria-label="${i+1}번 ${allNames[id]}" aria-pressed="${focus}">${visual(id)}<span class="app-name">${allNames[id]}</span>${focus?`<i class="selected-mark">${icon('ok')}</i>`:''}</button>`:
  `<button data-op="empty" aria-label="${i+1}번에 버튼 추가" class="app-tile empty" aria-pressed="${m.selected===m.edit.length&&i===m.edit.length}">${icon('plus')}<span class="app-name">추가</span></button>`;
}
const dis=flag=>flag?' disabled':'';
function editBoard(m){
 const chosen=m.edit[m.selected],p=m.selected;
 const focus=chosen?allNames[chosen]:'새 버튼';
 const toolbar=`<div class="editbar" role="group" aria-label="선택한 버튼 편집">
   <button data-op="move" data-id="-1"${dis(p===0||!chosen)}>${icon('back')}앞으로</button>
   <button data-op="move" data-id="1"${dis(p>=m.edit.length-1)}>뒤로${icon('next')}</button>
   <button class="exclude" data-op="remove"${dis(!chosen||m.edit.length<=1)}>${icon('trash')}제외</button>
   ${m.pad?'':`<button data-op="replace" class="replace">${icon('grid')}${chosen?'바꾸기':'추가'}</button>`}
 </div>`;
 return `<div class="editor-pane">
   ${title('홈 화면',`<span class="count">${m.edit.length} / ${cap(m)}</span>`)}
   <div class="tile-grid editor-grid">${Array.from({length:cap(m)},(_,i)=>editCell(m,i)).join('')}</div>
   <div class="edit-focus"><span>${p+1}번</span><b>${focus}</b>${m.pad?toolbar:''}</div>
   ${m.pad?'':toolbar}
   <div class="edit-foot"><span>버튼을 끌어 순서를 바꿀 수 있습니다.</span><button class="link" data-op="defaults">기본 배치</button></div>
 </div>`;
}
function catalogRows(m,editing){
 const terms=m.query.normalize('NFC').trim().toLowerCase().split(/\s+/);
 const ids=listFor(m,categories[m.category][1]).filter(id=>terms.every(term=>(allNames[id]+' '+id+' '+(aliases[id]||'')+' '+(actions[id.slice(6)]?.[1]||'')).toLowerCase().includes(term)));
 const existing=editing?m.edit:m.favorites;
 if(!ids.length)return '<p class="empty-result">일치하는 항목이 없습니다.</p>';
 return ids.map(id=>{
   const i=existing.indexOf(id),on=editing&&i===m.selected,quickId=id.startsWith('quick-')?id.slice(6):'';
   const info=quickId?(actionHint(m,quickId)):m.running.has(id)?'실행 중':'';
   const label=editing?(on?'선택됨':i>=0?'자리 교환':m.selected===m.edit.length?'추가':'교체'):'열기';
   return `<button class="entry" data-op="${editing?'pick':'launch'}" data-id="${id}"${dis(editing&&m.selected===m.edit.length&&i>=0)}>
     ${visual(id)}<span class="line-copy"><b>${allNames[id]}</b>${info?`<small>${info}</small>`:''}</span>
     <span class="entry-op">${on?icon('ok'):label}</span>
   </button>`;
 }).join('');
}
function library(m,editing){
 return `<div class="catalog">
   <label class="search">${icon('find')}<input type="search" aria-label="메뉴 검색" placeholder="앱, 웹사이트, 기능 검색" autocomplete="off" value="${attributes(m.query)}"></label>
   <div class="pills cats" role="group" aria-label="메뉴 종류">${categories.map(([c],i)=>`<button data-op="category" data-id="${i}" aria-pressed="${m.category===i}">${c}</button>`).join('')}</div>
   <div class="results scroll">${catalogRows(m,editing)}</div>
 </div>`;
}
function editor(m){
 return `<div class="workspace editing">
  <div class="edit-head"><button data-op="cancel" class="quiet">취소</button><h2>즐겨찾기 편집</h2><button class="solid" data-op="save">저장</button></div>
  <div class="edit-content">
    ${editBoard(m)}
    ${m.pad?`<aside class="side-catalog panel"><div class="select-title"><h2>버튼 선택</h2><span>${m.selected+1}번에 넣기</span></div>${library(m,true)}</aside>`:''}
  </div>
 </div>`;
}
// Sheets
function summaryLine(label,value){
 return `<div class="summary-line"><span>${label}</span><b>${value}</b></div>`;
}
function sheet(m){
 const box=$('.layer',m.unit),which=m.overlay,id=m.detail;
 $('.workspace',m.unit).inert=!!which;
 if(!which){box.hidden=true;box.innerHTML='';return}
 let name='',content='';
 if(which==='library'||which==='replace'){
   name=which==='library'?'전체 메뉴':m.edit[m.selected]?allNames[m.edit[m.selected]]+' 바꾸기':'버튼 추가';
   content=library(m,which==='replace');

 }else if(which==='browser'){
   const selected=m[siteSettings[id]];
   name=actions[id][0]+' 열기';
   content='<p class="helper">이 기기에서 바로가기를 누르면 맥북에서 선택한 브라우저로 열립니다.</p>'+
      Object.entries(browserNames).filter(([key])=>key==='system'||m.allowed.has(key)).map(([key,label])=>`<button class="entry" data-op="set-browser" data-id="${key}" aria-pressed="${key===selected}">${key==='system'?icon('pc'):img(key)}<span class="line-copy"><b>${label}</b></span>${key===selected?icon('ok'):''}</button>`).join('');
 }else if(which==='quota'||which==='metric'){
   name=which==='quota'?quota(m,id).title+' 잔여량':id==='cpu'?'CPU 사용량':'메모리 사용량';
   content=`<div class="readings">${readings(m,id)}</div>`;
 }else if(which==='host'){
   name='연결 및 화면';
   content=`<div class="host-info">${icon('pc')}<strong>MacBook</strong><span class="ago"><i class="online"></i><span class="link-state">${m.connected?'연결됨':'연결 끊김'}</span></span></div>
    ${summaryLine('현재 화면',m.pad?'태블릿':'휴대폰')}
    <button class="entry" data-op="theme">${icon(m.theme==='dark'?'sun':'moon')}<span class="line-copy"><b>${m.theme==='dark'?'라이트':'다크'} 모드로 전환</b></span>${icon('next')}</button>
    <button class="entry" data-op="edit">${icon('pen')}<span class="line-copy"><b>즐겨찾기 편집</b></span>${icon('next')}</button>
    ${MyDeskText.picker()}
    <a class="classic-link" href="/deck.html">${icon('grid')}기존 화면 · A/B/C 프로필${icon('next')}</a>
    <button class="entry" data-op="leave"><span class="line-copy"><b>이 기기 등록 해제</b></span>${icon('next')}</button>`;
 }
 box.hidden=false;
 box.innerHTML=`<section class="sheet ${which==='library'||which==='replace'?'tall':''}" role="dialog" aria-modal="true" aria-label="${name}">
   <div class="sheet-head"><h2>${name}</h2><button data-op="close" class="round" aria-label="닫기">${icon('close')}</button></div>
   ${content}</section>`;
 $('.sheet-head button',box).focus({preventScroll:true});
}
function overlay(m,name,id){
 const u=m.unit;
 if(!m.overlay&&name)m.lastFocus=document.activeElement;
 m.overlay=name;m.detail=id;m.category=0;m.query='';
 sheet(m);
 if(!name&&m.lastFocus?.isConnected)m.lastFocus.focus({preventScroll:true});
}

function readings(m,id){
    if(id==='cpu'||id==='ram'){
        const list=m.samples[id],s=m.data.stats;
        return `<div class="metric panel ${id}">${metricContents(m,id)}</div>`+
            summaryLine('최근 최고',list.length?percent(Math.max(...list)):'—')+
            (id==='ram'&&Number.isFinite(s.usedGB)&&Number.isFinite(s.totalGB)?
            summaryLine('사용 중 / 전체',s.usedGB.toFixed(1)+' GB / '+s.totalGB.toFixed(1)+' GB')+
            '<p class="helper">전체 메모리에서 여유 메모리를 뺀 값으로 캐시가 포함됩니다.</p>':'');
    }
    const q=quota(m,id);
    let content=`<div class="detail-quota ${id}">${quotaContents(m,id,true)}</div>`;
    for(const row of q.values)if(row!==q.entry)
        content+=summaryLine(row.label+' 잔여량',percent(row.left))+summaryLine(row.label+' 초기화까지',timeLeft(row));
    if(q.entry)content+=summaryLine('마지막 확인',new Date(q.entry.at*1000).toLocaleString('ko-KR'));
    else content+='<p class="helper">'+(!m.connected?'연결이 끊겼습니다.':!m.data.usage?'맥북 관리 화면에서 AI 잔여량과 초기화 시각 공유를 켜세요.':'유효한 기록을 기다리고 있습니다. 로그인 상태와 사용량 연동을 확인하세요.')+'</p>';
    return content;
}

function notify(m,info,failed=false){
    const toast=$('.toast',m.unit);
    if(!toast){m.unit.textContent=info;return}
    clearTimeout(m.notice);toast.hidden=false;toast.toggleAttribute('data-failed',failed);
    toast.innerHTML=icon(failed?'close':'ok')+'<span>'+attributes(info)+'</span>';
    if(m.connected)m.notice=setTimeout(()=>{toast.hidden=true},failed?3600:2100);
}
function edit(m,index=0){
 m.overlay=null;m.query='';m.category=0;m.selected=index;m.edit=m.favorites.slice();render(m);
}

async function finish(m,save){
    if(save){
        if(m.edit.some(id=>!canUse(m,id)))return notify(m,'공유가 해제된 버튼을 교체하거나 제외하세요.',true);
        if(!await savePreferences(m,{favorites:m.edit.slice(),tab:0}))return;
    }
    m.overlay=null;m.edit=null;m.selected=-1;m.query='';m.category=0;
    render(m);
    if(save)notify(m,'이 기기의 즐겨찾기를 저장했습니다.');
}
function refreshEdit(m,all=false){
 const u=m.unit;
 $('.editor-pane',u).outerHTML=editBoard(m);
 if(m.pad){
   $('.select-title span',u).textContent=(m.selected+1)+'번에 넣기';
   if(all)$('.catalog',u).outerHTML=library(m,true);
   else $('.results',u).innerHTML=catalogRows(m,true);
 }
}
function reorder(m,from,to){
 if(to<0||from<0||from>=m.edit.length||to>=m.edit.length)return;
 const [id]=m.edit.splice(from,1);
 m.edit.splice(to,0,id);m.selected=to;refreshEdit(m);
}
function choose(m,id){
 const old=m.edit.indexOf(id),s=m.selected;
 if(old>=0&&s>=m.edit.length)return;
 if(old>=0)m.edit[old]=m.edit[s];
 m.edit[s]=id;
 if(m.overlay)overlay(m,null);
 refreshEdit(m);
}

async function api(op,b={}){
    const abort=new AbortController();
    const timeout=setTimeout(()=>abort.abort(),8500);
    try{
        const response=await fetch('/api/'+op,{method:'POST',headers:{'Content-Type':'application/json','X-MyDesk':'1'},
            cache:'no-store',body:JSON.stringify(b),signal:abort.signal});
        if(!response.ok){
            if(response.status===401)location.replace('/');
            throw Object.assign(Error('request failed'),{status:response.status});
        }
        return await response.json();
    }finally{clearTimeout(timeout)}
}
function configure(m){
    const prefs=prefsFor(m);
    m.pad=['ipad','tablet'].includes(m.data.kind);
    m.allowed=new Set(m.data.mac.available);
    m.tab=[0,1,2].includes(prefs.tab)?prefs.tab:0;
    m.theme=(prefs.theme||m.data.theme)==='light'?'light':'dark';
    m.browser=Object.hasOwn(browserNames,prefs.browser)?prefs.browser:m.allowed.has('chrome')?'chrome':'system';
    m.calendarBrowser=Object.hasOwn(browserNames,prefs.calendarBrowser)?prefs.calendarBrowser:'system';
    const saved=Array.isArray(prefs.favorites)&&prefs.favorites.length?prefs.favorites:defaults(m);
    m.favorites=listFor(m,saved).slice(0,cap(m));
}
async function savePreferences(m,patch){
    if(m.saving)return false;
    if(!m.connected){notify(m,'다시 연결한 뒤 저장하세요.',true);return false}
    m.saving=true;m.generation++;
    try{
        await api('macprefs',patch);
        Object.assign(prefsFor(m),patch);
        configure(m);return true;
    }catch{
        notify(m,'저장하지 못했습니다. 연결 상태를 확인하세요.',true);
        return false;
    }finally{m.saving=false;m.generation++}
}
async function setTab(m,tab){
    if(await savePreferences(m,{tab}))render(m);
}
async function run(m,ids,value){
    if(m.busy){notify(m,'이전 요청을 처리 중입니다.',true);return}
    if(!m.connected){notify(m,'맥북에 다시 연결한 뒤 실행하세요.',true);return}
    if(!ids.length)return;
    for(const [site,key] of Object.entries(siteSettings)){
        if(ids.includes('quick-'+site)&&m[key]!=='system'&&!m.allowed.has(m[key])){
            overlay(m,'browser',site);return;
        }
    }
    m.busy=true;
    if(m.overlay)overlay(m,null);
    let completed=0;
    try{
        for(const id of ids){
            if(completed>0)await delay(210);
            if(!m.connected||document.hidden)throw Error('interrupted');
            const response=await api('action',{id,value});
            if(!response.ok){
                notify(m,(allNames[id]||'음량 조절')+' 실행 실패 · 맥북의 앱과 권한을 확인하세요.',true);
                return;
            }
            completed++;
        }
        if(ids.length>1)notify(m,completed+'개 앱 열기 요청 완료');
        else if(allNames[ids[0]])notify(m,allNames[ids[0]]+' 열기 요청 완료');
    }catch(e){
        notify(m,e.status===400?'맥북에서 허용한 버튼인지 확인하세요.':
            (completed?completed+'개 앱 실행 후 ':'')+'요청 결과를 확인할 수 없습니다. 맥북을 확인하세요.',true);
    }finally{
        m.busy=false;m.volumeUntil=0;
        poll();
    }
}
function launch(m,id){
    if(!canUse(m,id))return notify(m,'맥북에서 공유가 해제된 항목입니다.',true);
    return run(m,Object.hasOwn(bundles,id)?bundles[id]:[id]);
}
async function onAction(m,op,id){
    if(m.saving)return;
    const u=m.unit,num=Number(id);
    switch(op){
    case 'tab':await setTab(m,num);break;
    case 'group':m.group=num;render(m);break;
    case 'app':case 'launch':await launch(m,id);break;
    case 'quick':await launch(m,'quick-'+id);break;
    case 'bundle':await run(m,listFor(m,groups[m.group][1]));break;
    case 'theme':
        if(await savePreferences(m,{theme:m.theme==='dark'?'light':'dark'}))render(m);
        break;
    case 'browser':case 'host':case 'library':case 'quota':case 'metric':case 'replace':overlay(m,op,id);break;
    case 'set-browser':
        if(await savePreferences(m,{[siteSettings[m.detail]]:id})){
            m.overlay=null;render(m);notify(m,actions[m.detail][0]+' · '+browserNames[id]);
        }
        break;
    case 'mute':await run(m,['mute']);break;
    case 'leave':
        if(confirm('이 기기의 등록과 저장한 프로필을 모두 삭제할까요?')){
            try{await api('leave');location.replace('/')}catch{notify(m,'등록을 해제하지 못했습니다.',true)}
        }
        break;
  case 'close':overlay(m,null);break;
  case 'edit':edit(m);break;
  case 'add-home':edit(m,m.favorites.length);if(!m.pad)overlay(m,'replace');break;
  case 'save':finish(m,true);break;
  case 'cancel':finish(m,false);break;
  case 'select':m.selected=num;refreshEdit(m);break;
  case 'move':reorder(m,m.selected,m.selected+num);break;
  case 'remove':
    if(m.edit.length>0&&m.edit[m.selected]){m.edit.splice(m.selected,1);m.selected=Math.max(0,Math.min(m.selected,m.edit.length-1));refreshEdit(m)}
    break;
  case 'defaults':m.edit=defaults(m);m.selected=0;m.category=0;m.query='';refreshEdit(m,true);break;
  case 'empty':
    m.selected=m.edit.length;refreshEdit(m);
    if(!m.pad)overlay(m,'replace');break;
  case 'pick':choose(m,id);break;
  case 'category':
    m.category=num;
    $$('.cats button',u).forEach((e,i)=>e.setAttribute('aria-pressed',String(i===num)));
    $('.results',u).innerHTML=catalogRows(m,!!m.edit);$('.results',u).scrollTop=0;break;
 }
}
function bind(m){
 const u=m.unit;
 let down,hold,skipUntil=0;
 u.addEventListener('change',e=>{
  if(e.target.type==='range')run(m,['volume'],Number(e.target.value));
 });
 u.addEventListener('click',e=>{
  if(Date.now()<skipUntil&&e.detail>0)return;
  if(e.target.matches('.layer')){overlay(m,null);return}
  const btn=e.target.closest('[data-op]');if(!btn||btn.disabled)return;
  onAction(m,btn.dataset.op,btn.dataset.id);
 });
 u.addEventListener('input',e=>{
  if(e.target.type==='range'){m.volumeUntil=Date.now()+3500;drawSound(m,{volume:Number(e.target.value),muted:false})}
  if(e.target.type==='search'){
   m.query=e.target.value;
   $('.results',u).innerHTML=catalogRows(m,!!m.edit);
   $('.results',u).scrollTop=0;
  }
 });
 u.addEventListener('keydown',async e=>{
  if(m.saving)return;
  if(e.key==='Escape'){if(m.overlay)overlay(m,null);else if(m.edit)finish(m,false)}
  if(e.key==='Tab'&&m.overlay){
   const tabbable=$$('.sheet button:not(:disabled),.sheet input,.sheet a,.sheet select',u);
   if(e.shiftKey&&e.target===tabbable[0]){e.preventDefault();tabbable.at(-1).focus()}
   if(!e.shiftKey&&e.target===tabbable.at(-1)){e.preventDefault();tabbable[0].focus()}
  }
  if(e.target.getAttribute('role')==='tab'&&['ArrowLeft','ArrowRight'].includes(e.key)){
   e.preventDefault();await setTab(m,(m.tab+(e.key==='ArrowRight'?1:2))%3);
   $('[aria-selected=true]',u).focus();
  }
 });
 u.addEventListener('contextmenu',e=>{if(e.target.closest('.app-tile'))e.preventDefault()});
 u.addEventListener('pointerdown',e=>{
  const el=e.target.closest('.home .app-tile,.editor-grid [data-op="select"]');
  if(m.saving||!el||e.button!==0||!e.isPrimary)return;
  const i=[...el.parentElement.children].indexOf(el);
  down={el,i,x:e.clientX,y:e.clientY,moving:false,pointer:e.pointerId};
  if(!m.edit){
   hold=setTimeout(()=>{if(!down||m.saving)return;down=null;skipUntil=Date.now()+400;edit(m,i)},480);
  }
 });
 u.addEventListener('pointermove',e=>{
  if(m.saving||!down||e.pointerId!==down.pointer)return;
  const dx=e.clientX-down.x,dy=e.clientY-down.y;
  if(Math.hypot(dx,dy)<7&&!down.moving)return;
  clearTimeout(hold);if(!m.edit){down=null;return}
  if(!down.moving){down.moving=true;down.el.setPointerCapture(e.pointerId);down.el.classList.add('dragging')}
  const factor=u.getBoundingClientRect().width/u.offsetWidth;
  down.el.style.transform=`translate(${dx/factor}px,${dy/factor}px) scale(1.04)`;
  down.target=null;
  for(const tile of $$('.editor-grid [data-op="select"]',u)){
   if(tile===down.el)continue;
   const r=tile.getBoundingClientRect(),hit=e.clientX>=r.left&&e.clientX<r.right&&e.clientY>=r.top&&e.clientY<r.bottom;
   tile.classList.toggle('target',hit);if(hit)down.target=Number(tile.dataset.id);
  }
 });
 const stop=e=>{
  clearTimeout(hold);
  if(!down)return;
  if(down.moving){
   skipUntil=Date.now()+250;
   if(e.type==='pointerup'&&down.target!=null)reorder(m,down.i,down.target);
   else refreshEdit(m);
  }
  down=null;
 };
 u.addEventListener('pointerup',stop);u.addEventListener('pointercancel',stop);
 u.addEventListener('pointerleave',()=>{if(!down?.moving){clearTimeout(hold);down=null}});
}

function refresh(m){
    const u=m.unit;
    u.toggleAttribute('data-offline',!m.connected);
    for(const state of $$('.link-state',u))state.textContent=m.connected?'연결됨':'연결 끊김';
    if(m.edit)return;
    for(const node of $$('[data-op=app]',u)){
        const id=node.dataset.id,running=m.connected&&m.running.has(id);
        $('.live',node).hidden=!running;
        node.setAttribute('aria-label',labels[id]+' 열기'+(running?', 실행 중':''));
    }
    const running=$('.running-apps',u);
    if(running){
        const keys=m.connected?[...m.running]:[];
        if(keys.join()!==$$('.app-tile',running).map(btn=>btn.dataset.id).join())
            running.innerHTML=keys.map(id=>tile(m,id)).join('');
    }
    const stamp=$('.stamp',u);
    if(stamp)stamp.textContent=updated(m);
    for(const btn of $$('[data-op=quota]',u)){
        const id=btn.dataset.id,q=quota(m,id);
        const key=[q.label,q.note,q.entry?.left].join('|');
        if(btn.dataset.reading!==key){
            btn.innerHTML=quotaContents(m,id);
            btn.dataset.reading=key;
            btn.classList.toggle('missing',!q.entry);
        }
    }
    for(const btn of $$('[data-op=metric]',u))btn.innerHTML=metricContents(m,btn.dataset.id);
    if(m.overlay==='quota'||m.overlay==='metric')$('.readings',u).innerHTML=readings(m,m.detail);
    drawSound(m);
}
let polling=false;
async function poll(){
    const m=model;
    if(polling||document.hidden||m.saving)return;
    polling=true;
    const start=m.generation;
    try{
        const data=await api('state');
        if(!data.mac){location.replace('/deck.html');return}
        if(m.generation!==start||m.saving)return;
        const old=m.data;
        const changed=!old||JSON.stringify(data.mac)!==JSON.stringify(old.mac)||old.theme!==data.theme;
        m.data=data;
        if(!m.connected&&old)$('.toast',m.unit).hidden=true;
        m.connected=true;
        configure(m);
        m.running=new Set(data.stats.running.filter(id=>known(id)&&m.allowed.has(id)));
        for(const id of ['cpu','ram']){
            if(Number.isFinite(data.stats[id]))m.samples[id].push(data.stats[id]);
            if(m.samples[id].length>36)m.samples[id].shift();
        }
        MyDeskText.apply(data.size,data.face);
        if(changed){
            if(old&&m.edit){
                m.edit=listFor(m,m.edit);
                m.selected=Math.min(m.selected,Math.max(0,m.edit.length-1));
                m.overlay=null;
            }
            render(m);
        }
        refresh(m);
    }catch(e){
        if(e.status===401)return;
        m.connected=false;
        if(m.data)refresh(m);
        notify(m,'연결이 끊겼습니다. 자동으로 다시 연결합니다.',true);
    }finally{polling=false}
}
MyDeskText.onChange(async()=>{
    const m=model;
    if(!m.data||m.saving)return;
    m.generation++;m.saving=true;
    try{
        const {mode,theme}=m.data;
        const {revision}=await api('layout',{mode,theme,size:MyDeskText.size,face:MyDeskText.face,
            revision:m.data.revisions?.layout??0});
        m.data.revisions={...m.data.revisions,layout:revision};
        m.data.size=MyDeskText.size;m.data.face=MyDeskText.face;
    }catch{
        MyDeskText.apply(m.data.size,m.data.face);
        if(m.overlay)sheet(m);
        notify(m,'화면 설정을 저장하지 못했습니다.',true);
    }finally{m.generation++;m.saving=false}
});
bind(model);
document.addEventListener('visibilitychange',poll);
window.addEventListener('online',poll);
window.addEventListener('pageshow',poll);
poll();
setInterval(poll,2000);
