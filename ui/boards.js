// One touch editor for the USB WebView and the paired browser. No HTML comes from saved profiles.
const MyDeskBoards=(()=>{
    const M=MyDeskBoardModel;
    const palette=['기본','블루','민트','라일락','오렌지','로즈','슬레이트'];
    const symbols=['자동','별','격자','폴더','지구본','보석','문서','펜','시계','컴퓨터','재생','달력','로고','창','음량','검색','표','발표','메모'];
    const captions=['CPU','RAM','GPU','Codex','Claude 5시간','Antigravity','현재 시각','음량'];
    const audioNames=['이전 곡','재생 / 정지','다음 곡','음소거','음량 −5','음량 +5','마이크'];
    const node=(tag,cls,text)=>{
        const el=document.createElement(tag);if(cls)el.className=cls;
        if(text!==undefined)el.textContent=text;
        return el;
    };
    const option=(label,value)=>new Option(label,String(value));
    function catalog(apps,media,local=[],keys=[]){
        const entries=new Map();
        function add(id,label,symbol,group,mark=false){
            entries.set(id,{id,label,symbol,group,mark});
        }
        for(const [id,name,ic] of apps)add('app:'+id,name,ic,'앱',true);
        for(const a of local)if(M.localId(a.id))add(a.id,a.label,
            ({folder:'folder',site:'globe',exe:'windows',key:'grid'})[a.kind]||'star','내 PC 버튼',true);
        M.widgets.forEach((id,i)=>add('widget:'+id,captions[i],id==='time'?'timer':id,'위젯',i>=3&&i<6));
        M.media.forEach((id,i)=>{
            if(media.includes(['louder','quieter'].includes(id)?'volume':id))
                add('media:'+id,audioNames[i],id==='louder'?'plus':id==='quieter'?'minus':id,'미디어');
        });
        for(const [id,name,ic,group] of keys)add(id,name,ic,group);
        add('macro','연속 실행','play','구성');
        add('blank','빈칸','plus','구성');
        return entries;
    }
    const allowed=entries=>id=>entries.has(id)&&id!=='macro';
    function read(value,entries){
        try{
            const b=typeof value==='string'?JSON.parse(value):value;
            if(M.valid(b,allowed(entries)))return b;
        }catch{}
        return M.empty();
    }
    function drawTile(t,entries,editing){
        const item=entries.get(t.id);
        const missing=!item||t.steps?.some(id=>!entries.has(id));
        const name=t.label||item?.label||'등록 해제됨';
        const widget=t.id.startsWith('widget:');
        const blank=t.id==='blank'&&!editing;
        const b=node(blank?'div':'button','bdTile');
        b.dataset.size=t.size;b.dataset.color=t.color;
        if(blank){b.setAttribute('aria-hidden','true');b.classList.add('bdBlank');return b}
        b.setAttribute('aria-label',name);b.title=name;
        b.innerHTML=t.icon?icon(t.icon):item?.mark?appIcon(item.symbol):icon(item?.symbol||'x');
        b.append(node('span','bdLabel',name));
        if(missing)b.append(node('small','','PC 등록 확인'));
        else if(widget){
            b.classList.add('bdWidget');b.append(node('strong','','—'),node('small'),node('i','bdTrack'));
        }else if(t.id==='macro')b.append(node('small','',t.steps.length+'개 순서대로'));
        if(!editing&&missing)b.disabled=true;
        return b;
    }
    function fill(grid,page,entries,editor=false){
        grid.dataset.cols=page.cols;
        grid.replaceChildren(...page.items.map((t,i)=>{
            const tile=drawTile(t,entries,editor);
            tile.dataset.index=i;
            return tile;
        }));
    }
    function update(grid,page,opts){
        for(const tile of grid.children){
            const t=page.items[tile.dataset.index];
            if(!t||tile.disabled)continue;
            const [group,id]=t.id.split(':');
            if(group==='app')tile.toggleAttribute('data-running',opts.running(id));
            if(group!=='widget')continue;
            const [value,hint,level]=id==='time'?[new Date().toTimeString().slice(0,5),new Date().toLocaleDateString('ko-KR',{month:'short',day:'numeric',weekday:'short'})]:opts.reading(id);
            const out=tile.querySelector('strong'),extra=tile.querySelector('small');
            if(out.textContent!==value)out.textContent=value;
            if(extra.textContent!==(hint||''))extra.textContent=hint||'';
            tile.querySelector('i').hidden=!Number.isFinite(level);
            tile.style.setProperty('--bd-progress',Math.max(0,Math.min(100,level||0))+'%');
        }
    }
    function choices(select,board){
        select.replaceChildren(...board.pages.map((p,i)=>option(p.name,i)),option('기본 화면',-1));
        select.value=String(board.active);
    }
    let editor=null,live=null,sequence=false;
    function close(){
        const saved=editor?.open?editor.snapshot():null;
        editor?.close();editor?.remove();editor=null;live?.root.replaceChildren();live=null;
        return saved;
    }
    function refresh(){if(live)update(live.grid,live.page,live.opts)}
    function mount(root,opts){
        live=null;root.replaceChildren();
        const board=read(opts.board,opts.entries),page=board.pages[board.active];
        if(!page)return false;
        root.className='bdRoot';
        root.innerHTML='<div class="bdBar"><select aria-label="화면 프로필"></select><button class="bdEdit">'+icon('pen')+'화면 편집</button></div><div class="bdGrid"></div>';
        const grid=root.lastElementChild,select=root.querySelector('select');
        choices(select,board);
        const session=live={root,grid,opts,page};
        fill(grid,page,opts.entries);refresh();
        select.onchange=async()=>{
            select.disabled=true;
            try{await opts.save({...board,active:Number(select.value)})}
            catch(error){select.value=String(board.active);opts.notify(error?.status===409?'다른 창에서 프로필을 변경했습니다.':'프로필을 전환하지 못했습니다.')}
            finally{select.disabled=false}
        };
        root.querySelector('.bdEdit').onclick=()=>open(opts);
        let hold,origin;
        const cancel=()=>clearTimeout(hold);
        grid.onpointerdown=e=>{
            cancel();const b=e.target.closest('button');
            if(!b||e.button!==0)return;
            origin=[e.clientX,e.clientY];
            hold=setTimeout(()=>{if(live===session)open(opts,Number(b.dataset.index))},520);
        };
        grid.onpointermove=e=>{if(origin&&Math.hypot(e.clientX-origin[0],e.clientY-origin[1])>9)cancel()};
        grid.onpointerup=grid.onpointercancel=grid.onpointerleave=cancel;
        grid.oncontextmenu=e=>e.preventDefault();
        grid.onclick=async e=>{
            const b=e.target.closest('button');
            if(!b||sequence||editor||live!==session)return;
            const tile=page.items[b.dataset.index];
            if(tile.id!=='macro'){opts.run(tile.id);return}
            sequence=true;b.setAttribute('aria-busy','true');
            const context={};
            try{
                for(const [i,id] of tile.steps.entries()){
                    if(i)await new Promise(resolve=>setTimeout(resolve,480));
                    if(live!==session||editor||document.hidden)break;
                    if(await opts.run(id,true,context)===false){
                        if(live===session)opts.notify('연속 실행을 중지했습니다.');
                        break;
                    }
                }
            }finally{sequence=false;b.removeAttribute('aria-busy')}
        };
        return true;
    }
    function seed(opts,template){
        const {entries,mode}=opts;
        const apps=opts.order.map(id=>'app:'+id);
        const widgets=['cpu','ram','codex','claude','antigravity'].map(id=>'widget:'+id);
        let ids;
        if(template==='empty')ids=[];
        else if(template==='work')ids=['app:hwp','app:excel','app:ppt','app:explorer','app:note','app:calc','app:browser','app:calendar','widget:time','widget:ram'];
        else if(template==='ai')ids=['app:codex','app:claude','app:antigravity',...widgets.slice(2),'widget:cpu','widget:ram','widget:gpu'];
        else if(template==='media')ids=['media:prev','media:play','media:next','media:quieter','media:mute','media:louder','widget:volume','widget:time'];
        else ids=mode==='B'?apps.slice(0,12):mode==='C'?[...widgets,'widget:gpu',...apps.slice(0,3)]:[...widgets.slice(0,2),'widget:time',...apps.slice(0,6),'media:quieter','media:mute','media:louder'];
        return ids.filter(id=>entries.has(id)).map((id,i)=>M.make(id,0,id.startsWith('widget:')?i%3+1:0));
    }
    function open(opts,initial=0,resume){
        if(editor)return;
        const {entries,mode}=opts;
        const draft=resume?.draft??JSON.parse(JSON.stringify(read(opts.board,entries)));
        let index=resume?.index??initial,busy=false;
        const page=()=>draft.pages[draft.active];
        function create(template,title){
            draft.active=draft.pages.length;
            draft.pages.push({name:title||'내 화면 '+(draft.active+1),cols:0,items:seed(opts,template)});
            index=0;
        }
        if(!resume&&!draft.pages.length)create('base');
        const original=resume?.original??JSON.stringify(draft);
        const modal=editor=node('dialog','bdEditor');modal.setAttribute('aria-labelledby','bdTitle');
        modal.snapshot=()=>JSON.stringify(draft)===original?null:{draft,index,original};
        modal.innerHTML=
            '<div class="bdHead"><h2 id="bdTitle">'+mode+'형 화면 편집</h2><div role="status"></div>'+
            '<button data-op="cancel">취소</button><button data-op="save">저장</button></div>'+
            '<div class="bdBody"><div class="bdCanvas"><div class="bdBar">'+
            '<select aria-label="편집할 프로필" id="bdPages"></select><button data-op="new">＋ 새 화면</button></div>'+
            '<div class="bdGrid" aria-label="배치 미리보기"></div>'+
            '<div class="bdHint">버튼을 끌거나 선택해서 순서를 바꾸세요.</div></div>'+
            '<div class="bdTools"><div class="bdPair"><label>프로필 이름<input id="bdName" maxlength="24" autocomplete="off"></label>'+
            '<label>한 줄 배치<select id="bdCols"><option value="0">자동</option>'+[2,3,4,5,6].map(n=>'<option value="'+n+'">'+n+'열</option>').join('')+'</select></label></div>'+
            '<div class="bdAdd"><select id="bdType" aria-label="추가할 메뉴"></select><button data-op="add">＋ 추가</button></div>'+
            '<div class="bdInspect"><div class="bdRow"><b></b><button data-op="back" aria-label="앞으로 이동">←</button>'+
            '<button data-op="next" aria-label="뒤로 이동">→</button><button data-op="remove">빼기</button></div>'+
            '<label>버튼 이름<input id="bdLabel" maxlength="24" autocomplete="off"></label>'+
            '<div class="bdPair"><label>크기<select id="bdSize"><option value="0">기본 1×1</option><option value="1">넓게 2×1</option><option value="2">크게 2×2</option></select></label>'+
            '<label>아이콘<select id="bdIcon"></select></label></div>'+
            '<div id="bdColors" aria-label="버튼 색상"></div><div id="bdSteps"></div></div>'+
            '<details><summary>프로필 관리</summary><div class="bdPair"><button data-op="copy">복제</button><button data-op="delete">프로필 삭제</button></div>'+
            '<button data-op="default">기본 화면으로 전환</button></details>'+
            '<p>좁은 화면에서는 열 수가 줄어듭니다. 프로그램·폴더·웹사이트·단축키는 Windows 알림 영역의 MyDesk → 내 버튼 관리에서 등록하세요.</p></div></div>'+
            '<div class="bdNew" hidden><h3>새 화면 만들기</h3><div></div><button data-op="dismiss">돌아가기</button></div>';
        document.body.append(modal);
        const q=s=>modal.querySelector(s),op=s=>q('[data-op="'+s+'"]');
        const grid=q('.bdGrid'),pages=q('#bdPages'),type=q('#bdType'),tools=q('.bdTools'),info=q('[role=status]');
        const current=()=>page()?.items[index];
        const name=q('#bdName'),label=q('#bdLabel'),cols=q('#bdCols'),size=q('#bdSize'),symbol=q('#bdIcon');
        const stepEntries=Array.from(entries.values()).filter(entry=>/^(app|media|local|key):/.test(entry.id));
        function populate(s,items){
            const groups=new Map();
            for(const entry of items){
                if(!groups.has(entry.group)){
                    const group=node('optgroup');group.label=entry.group;groups.set(entry.group,group);s.append(group);
                }
                groups.get(entry.group).append(option(entry.label,entry.id));
            }
        }
        populate(type,entries.values());
        symbol.replaceChildren(...M.icons.map((id,i)=>option(symbols[i],id)));
        palette.forEach((s,i)=>{
            const b=node('button');b.dataset.color=i;b.setAttribute('aria-label',s);b.title=s;q('#bdColors').append(b);
        });
        for(const [key,title] of [['empty','빈 화면'],['base',mode+'형 추천'],['work','업무'],['ai','AI 모니터링'],['media','미디어']]){
            const b=node('button','',title);b.dataset.template=key;q('.bdNew div').append(b);
        }
        function paint(scroll=false){
            if(!page())return;
            const pos=grid.scrollTop;
            fill(grid,page(),entries,true);update(grid,page(),opts);
            const selected=grid.children[index];
            selected?.setAttribute('aria-pressed','true');
            grid.scrollTop=pos;
            if(scroll)selected?.scrollIntoView({block:'nearest'});
        }
        function inspect(){
            const t=current();
            q('.bdInspect').hidden=!t;if(!t)return;
            q('.bdRow b').textContent=(index+1)+' · '+(entries.get(t.id)?.label||'등록 해제됨');
            op('back').disabled=index===0;op('next').disabled=index===page().items.length-1;
            label.value=t.label;label.placeholder=entries.get(t.id)?.label||'버튼 이름';
            size.value=t.size;symbol.value=t.icon;
            for(const b of q('#bdColors').children)b.setAttribute('aria-pressed',Number(b.dataset.color)===t.color);
            const steps=q('#bdSteps');steps.replaceChildren();
            if(t.steps){
                steps.append(node('b','','연속 실행 순서'));
                t.steps.forEach((id,i)=>{
                    const row=node('div','bdAdd'),s=node('select');
                    s.setAttribute('aria-label','실행 '+(i+1));populate(s,stepEntries);s.value=id;
                    s.onchange=()=>{t.steps[i]=s.value;paint()};
                    const del=node('button','','빼기');del.disabled=t.steps.length<=2;
                    del.onclick=()=>{t.steps.splice(i,1);inspect();paint()};
                    row.append(s,del);steps.append(row);
                });
                const add=node('button','','＋ 동작 추가');add.disabled=t.steps.length>=5;
                add.onclick=()=>{t.steps.push(stepEntries[0].id);inspect();paint()};steps.append(add);
            }
        }
        function render(scroll=false){
            choices(pages,draft);info.textContent='';
            delete op('delete').dataset.confirm;op('delete').textContent='프로필 삭제';
            const p=page();
            op('new').disabled=op('copy').disabled=draft.pages.length>=M.maxPages;
            tools.hidden=!p;grid.hidden=!p;
            q('.bdBody').classList.toggle('bdDefault',!p);
            q('.bdHint').textContent=!p?'저장하면 기존 기본 화면이 표시됩니다. 프로필은 유지됩니다.':
                p.items.length?'길게 눌러 끌거나 화살표로 옮기세요.':'추가할 메뉴를 고르고 ＋ 추가를 누르세요.';
            if(!p){q('.bdHint').textContent='목록에서 저장한 프로필을 선택하거나 새 화면을 만드세요. 기본 화면으로 저장해도 기존 프로필은 유지됩니다.';return}
            name.value=p.name;cols.value=p.cols;
            op('add').disabled=p.items.length>=M.maxTiles;
            if(op('add').disabled)info.textContent='최대 '+M.maxTiles+'개';
            paint(scroll);inspect();
        }
        name.oninput=()=>{page().name=name.value;pages.options[draft.active].text=name.value};
        label.oninput=()=>{current().label=label.value;paint()};
        cols.onchange=()=>{page().cols=Number(cols.value);paint(true)};
        size.onchange=()=>{current().size=Number(size.value);paint(true)};
        symbol.onchange=()=>{current().icon=symbol.value;paint()};
        pages.onchange=()=>{draft.active=Number(pages.value);index=0;render(true)};
        function move(from,to){
            const list=page().items;
            if(to<0||to>=list.length||from===to)return;
            list.splice(to,0,list.splice(from,1)[0]);index=to;render(true);
        }
        let drag,ignoreClick=false;
        grid.oncontextmenu=e=>e.preventDefault();
        grid.onpointerdown=e=>{
            if(busy||e.button!==0||!e.isPrimary)return;
            ignoreClick=false;
            const b=e.target.closest('[data-index]');if(!b)return;
            grid.setPointerCapture(e.pointerId);
            drag={x:e.clientX,y:e.clientY,b,id:e.pointerId,from:Number(b.dataset.index),
                start:e.timeStamp,scroll:grid.scrollTop};
        };
        grid.onpointermove=e=>{
            if(!drag||e.pointerId!==drag.id)return;
            // Pointer and hit-test coordinates are in the original stream.
            // Translate drag distance and scroll edges to the editor's axes.
            const turn=Number(document.documentElement.dataset.turn)||0;
            const x=e.clientX-drag.x,y=e.clientY-drag.y;
            const dx=turn?turn*y:x,dy=turn?-turn*x:y;
            if(!drag.active&&Math.hypot(dx,dy)<7)return;
            if(!drag.active&&e.pointerType==='touch'&&e.timeStamp-drag.start<190&&
                Math.abs(dy)>Math.abs(dx)&&grid.scrollHeight>grid.clientHeight)drag.scrollOnly=true;
            if(drag.scrollOnly){grid.scrollTop=drag.scroll-dy;return}
            drag.active=true;
            const b=drag.b;
            b.classList.add('bdHeld');
            const box=grid.getBoundingClientRect();
            const top=turn===1?box.right-e.clientX:turn===-1?e.clientX-box.left:e.clientY-box.top;
            if(top<24)grid.scrollTop-=12;
            if(top>(turn?box.width:box.height)-24)grid.scrollTop+=12;
            b.style.transform='translate('+dx+'px,'+(dy+grid.scrollTop-drag.scroll)+'px) scale(.96)';
            drag.over?.removeAttribute('data-over');
            const over=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-index]');
            drag.over=grid.contains(over)?over:null;
            drag.over?.setAttribute('data-over','');
        };
        function finish(e){
            if(!drag||e.pointerId!==drag.id)return;
            const {active,b,from,over,scrollOnly}=drag;drag=null;
            b.style.transform='';b.classList.remove('bdHeld');over?.removeAttribute('data-over');
            if(e.type!=='pointerup'||scrollOnly)return;
            ignoreClick=true;
            if(active&&over){move(from,Number(over.dataset.index));return}
            index=from;paint();inspect();
            if(tools.scrollHeight>tools.clientHeight)tools.scrollTop=q('.bdInspect').offsetTop;
        }
        grid.onpointerup=grid.onpointercancel=grid.onlostpointercapture=finish;
        modal.oncancel=e=>{if(busy)e.preventDefault()};
        modal.onclose=()=>{if(modal===editor)editor=null;modal.remove()};
        modal.onclick=async e=>{
            const b=e.target.closest('button');if(!b||busy)return;
            const {op:act,color,template}=b.dataset;
            if(template){
                create(template,b.textContent);q('.bdNew').hidden=true;render(true);return;
            }
            if(b.hasAttribute('data-index')){
                if(!ignoreClick||!e.detail){index=Number(b.dataset.index);paint();inspect()}
                ignoreClick=false;return;
            }
            if(color!==undefined){current().color=Number(color);paint();inspect();return}
            switch(act){
                case 'cancel': modal.close();return;
                case 'new':q('.bdNew').hidden=false;return;
                case 'dismiss':q('.bdNew').hidden=true;return;
                case 'save':
                    if(!M.valid(draft,allowed(entries))){
                        info.textContent='프로필 이름과 메뉴를 확인하세요.';
                        const bad=draft.pages.findIndex(p=>!M.valid({active:0,pages:[p]},allowed(entries)));
                        if(bad>=0){draft.active=bad;index=0;render();info.textContent='이름과 메뉴가 필요합니다.'}
                        return;
                    }
                    busy=true;q('.bdBody').inert=true;b.disabled=true;info.textContent='저장 중';
                    try{await opts.save(draft);modal.close()}
                    catch(error){
                        busy=false;q('.bdBody').inert=false;b.disabled=false;
                        info.textContent=error?.status===409?'다른 창에서 변경됨 · 초안 유지':'저장 실패 · 다시 시도하세요';
                    }
                    return;
                case 'default':draft.active=-1;index=0;break;
                case 'copy':{
                    const copy=JSON.parse(JSON.stringify(page()));copy.name=copy.name.slice(0,20)+' 복사';
                    draft.active=draft.pages.push(copy)-1;index=0;break;
                }
                case 'delete':
                    if(b.dataset.confirm!=='yes'){
                        b.dataset.confirm='yes';b.textContent='삭제 확인';
                        setTimeout(()=>{delete b.dataset.confirm;b.textContent='프로필 삭제'},3000);return;
                    }
                    draft.pages.splice(draft.active,1);draft.active=Math.min(draft.active,draft.pages.length-1);index=0;break;
                case 'add':{
                    const t=M.make(type.value);
                    if(t.id==='macro')t.steps=['app:browser','app:note'];
                    index=page().items.push(t)-1;
                    break;
                }
                case 'back':move(index,index-1);return;
                case 'next':move(index,index+1);return;
                case 'remove':page().items.splice(index,1);index=Math.max(0,index-1);break;
                default:return;
            }
            render(true);
        };
        render();modal.showModal();
        if(resume)info.textContent='초안을 복원했습니다.';
    }
    return {mount,refresh,open,close,catalog,get editing(){return !!editor},get active(){return !!live}};
})();
