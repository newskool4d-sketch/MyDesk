// One modal and one active session. Only IDs from the host catalog are sent by QR.
const MyDeskTools=(()=>{
    const pages={windows:'창 관리',ai:'AI 관제',phrases:'문구함',sets:'업무 세트',numbers:'키패드'};
    const providers={codex:'Codex',claude:'Claude',antigravity:'Antigravity'};
    const positions={'':'기본 위치',left:'왼쪽',right:'오른쪽',maximize:'최대화'};
    const commands={focus:'앞으로',restore:'원래 크기',minimize:'최소화',maximize:'최대화',
        left:'왼쪽 절반',right:'오른쪽 절반',nextMonitor:'다른 모니터'};
    const keys=[['7','7'],['8','8'],['9','9'],['div','÷'],['back','⌫'],
        ['4','4'],['5','5'],['6','6'],['mul','×'],['percent','%'],
        ['1','1'],['2','2'],['3','3'],['minus','−'],['tab','Tab'],
        ['0','0'],['00','00'],['dot','.'],['plus','＋'],['enter','Enter'],
        ['000','000'],['left','←'],['up','↑'],['down','↓'],['right','→']];
    const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const button=(attr,label,cls='')=>'<button type="button" class="'+cls+'" '+attr+'>'+escape(label)+'</button>';
    const tool=(id,label,cls='')=>button('data-tool="'+id+'"',label,cls);
    const option=(id,label,picked)=>'<option value="'+escape(id)+'"'+(id===picked?' selected':'')+'>'+escape(label)+'</option>';
    const note=text=>'<p>'+escape(text)+'</p>';
    const drafts={}; // Unsaved local edits only, never synced with the paired client.
    let current;
    function close(){current?.close()}
    function open(opts){
        if(current)return;
        const {wireless,call}=opts;
        const modal=document.createElement('dialog');
        modal.id='mdTools';modal.dataset.wireless=String(!!wireless);
        modal.setAttribute('aria-labelledby','mdToolsTitle');
        modal.innerHTML='<div class="mdHead"><h2 id="mdToolsTitle">업무 도구</h2>'+
            (wireless?'':tool('enable','QR 설정','mdSoft'))+tool('refresh','새로고침')+tool('close','닫기')+'</div>'+
            '<div class="mdPages" role="group" aria-label="도구 선택">'+Object.entries(pages).map(([id,name])=>
                button('data-page="'+id+'"',name)).join('')+'</div><div class="mdBody"></div><div class="mdStatus" role="status"></div>';
        const q=s=>modal.querySelector(s),body=q('.mdBody'),status=q('.mdStatus');
        let page=Object.hasOwn(pages,opts.page)?opts.page:'windows',catalog,windows=[],target='',ticket=0;
        let busy=false,queued=[],typing=false,nextKey=0,confirmAction=null,editing=null,timer,audio,lastAI,notify=false;
        const alive=()=>current===session;
        const session=current={close(){
            if(!alive())return;
            current=null;ticket++;queued=[];clearTimeout(timer);
            if(audio)audio.close().catch(()=>{});
            modal.close();modal.remove();opts.close?.();
        }};
        function tell(text='',error=false){
            status.classList.toggle('mdError',error);status.textContent=text;
        }
        function error(e){tell(e?.message||'요청을 처리하지 못했습니다. PC 연결을 확인하세요.',true)}
        function lock(on){
            busy=on;body.inert=on;
            for(const b of modal.querySelectorAll('.mdPages button,.mdHead button:not([data-tool=close])'))b.disabled=on;
        }
        function show(html){
            body.innerHTML='<div class="mdStack">'+html+'</div>';body.scrollTop=0;
        }
        const canEdit=()=>!wireless&&['phrases','sets'].includes(page);
        const targetWindow=()=>windows.find(w=>w.id===target);
        function picker(){
            const hint=page==='numbers'?'Excel 또는 계산기를':page==='phrases'?'한글, Excel, PowerPoint 또는 메모장을':'조작할 창을';
            const prompt=page==='windows'?'조작할 창 선택':'입력할 창 선택';
            return '<label class="mdPicker"><span>대상 창</span><select data-window aria-label="대상 창" '+(windows.length?'':'disabled')+'>'+
                option('',windows.length?prompt:'선택할 창 없음',target)+windows.map(w=>option(w.id,w.label,target)).join('')+
                '</select></label>'+(windows.length?'':note('PC에서 '+hint+' 열고 새로고침을 누르세요.'));
        }
        function syncTarget(){
            for(const b of body.querySelectorAll('[data-key],[data-action-id],[data-insert-id]'))b.disabled=!targetWindow();
        }
        function description(item){
            if(page==='phrases')return item.text;
            return item.steps.map(s=>(catalog.apps.find(a=>a.id===s.app)?.label||'등록 확인')+
                (s.position?' ('+positions[s.position]+')':'')).join(' → ');
        }
        function library(){
            const phrase=page==='phrases',items=catalog[page];
            return (phrase?picker():'')+'<div class="mdRow mdSpread"><h3>'+(phrase?'저장한 문구':'업무 세트')+'</h3>'+
                (canEdit()?tool('add',phrase?'＋ 새 문구':'＋ 새 세트','mdStrong'):'')+'</div>'+
                (canEdit()&&drafts[page]?tool('resume','편집 중인 내용 이어서 작성'):'')+
                (!items.length?note(wireless?'공유된 항목이 없습니다. PC에서 이 항목의 QR 공유를 켜세요.':
                    phrase?'날짜, 기호, 자주 쓰는 문구를 추가하세요.':'함께 열 앱과 폴더를 2~5개로 묶어 보세요.'):'')+
                '<div class="mdList">'+items.map(item=>{
                    const id=escape(item.id);
                    return '<section class="mdCard"><div class="mdRow"><b class="mdFlex">'+escape(item.name)+'</b>'+
                        (!wireless&&item.share?'<span class="mdBadge">QR 공유</span>':'')+'</div>'+note(description(item))+
                        '<div class="mdRow">'+button('data-'+(phrase?'insert':'run')+'-id="'+id+'"',phrase?'입력':'실행','mdStrong')+
                        (canEdit()?button('data-edit-id="'+id+'"','편집'):'')+'</div></section>';
                }).join('')+'</div>';
        }
        function render(){
            clearTimeout(timer);confirmAction=null;editing=null;
            if(wireless&&!catalog.enabled){
                show('<section class="mdCard"><h3>PC의 허용이 필요합니다</h3>'+note('PC 또는 USB 화면에서 업무 도구를 열고 QR 설정에서 허용한 뒤 새로고침을 누르세요.')+'</section>');return;
            }
            if(page==='windows')show(picker()+'<div class="mdGrid">'+Object.entries(commands).map(([id,name])=>
                button('data-action-id="'+id+'"',name,id==='focus'?'mdStrong':'')).join('')+'</div>');
            if(page==='numbers')show(picker()+'<div class="mdKeys">'+keys.map(([id,name])=>
                button('data-key="'+id+'"'+(id==='back'?' aria-label="한 글자 삭제"':''),name,id==='enter'?'mdStrong':isNaN(+id)?'mdOp':'')).join('')+'</div>');
            if(page==='ai'){
                show('<div class="mdRow mdSpread"><small class="mdFlex">이 화면에서 승인·입력 등 대기 또는 응답 종료가 늘면 알립니다.</small>'+
                    tool('sound',notify?'알림음 켜짐':'알림음 꺼짐')+'</div><div class="mdStack mdAI"></div>'+
                    note('응답 종료는 성공 여부와 다를 수 있습니다. 상태를 읽을 수 없는 작업은 미확인으로 표시합니다.'));
                q('[data-tool=sound]').setAttribute('aria-pressed',String(notify));
                pollAI(ticket);
            }
            if(page==='phrases'||page==='sets')show(library());
            syncTarget();
        }
        function chime(){
            if(!audio||!notify||document.hidden)return;
            const osc=audio.createOscillator(),gain=audio.createGain(),t=audio.currentTime;
            osc.frequency.value=740;gain.gain.setValueAtTime(.055,t);gain.gain.exponentialRampToValueAtTime(.001,t+.16);
            osc.connect(gain);gain.connect(audio.destination);osc.start(t);osc.stop(t+.17);
        }
        async function pollAI(id){
            const area=q('.mdAI');
            if(!area)return;
            try{
                if(document.hidden)return;
                const rows=await call('ai',{});
                if(!alive()||id!==ticket||!area.isConnected)return;
                const alerts=[];
                area.innerHTML=Object.entries(providers).map(([app,title])=>{
                    const now=rows.find(a=>a.id===app),prev=lastAI?.find(a=>a.id===app);
                    if(prev&&now)for(const [key,label] of [['waiting','대기'],['ended','응답 종료']])
                        if(now[key]>prev[key])alerts.push(title+' '+label);
                    return '<section class="mdCard"><div class="mdRow"><h3 class="mdFlex">'+title+'</h3>'+
                        '<small>'+(now?'창 '+Number(now.windows)+'개':'상태 미확인')+'</small>'+
                        (!wireless&&opts.work?button('data-work-id="'+app+'"','작업창 열기','mdSoft'):'')+'</div>'+
                        '<div class="mdCounts">'+Object.entries({running:'작업 중',waiting:'대기',ended:'응답 종료',unknown:'미확인'}).map(([key,label])=>
                            '<div class="mdCount'+(key==='waiting'&&now?.waiting?' mdAttention':'')+'"><small>'+label+'</small><strong>'+
                            (now&&Number.isFinite(now[key])?now[key]:'—')+'</strong></div>').join('')+'</div></section>';
                }).join('');
                lastAI=rows;
                if(alerts.length){tell(alerts.join(' · '));chime()}
                else if(status.classList.contains('mdError'))tell();
            }catch(e){if(id===ticket&&area.isConnected){area.replaceChildren();error(e)}}
            finally{if(id===ticket&&area.isConnected)timer=setTimeout(()=>pollAI(id),5000)}
        }
        async function load(next){
            clearTimeout(timer);const id=++ticket;lastAI=null;target='';page=next;confirmAction=null;editing=null;
            tell();show(note('PC에서 불러오는 중…'));
            for(const b of modal.querySelectorAll('[data-page]'))b.setAttribute('aria-pressed',String(b.dataset.page===page));
            try{
                const data=await call('catalog',{});
                if(!alive()||id!==ticket)return;
                catalog=data;
                if(!wireless)q('[data-tool=enable]').textContent=data.enabled?'QR 허용됨':'QR 설정';
                if((!wireless||data.enabled)&&['windows','numbers','phrases'].includes(page)){
                    const list=await call('windows',{});
                    if(!alive()||id!==ticket)return;
                    windows=list.filter(w=>page==='windows'||(page==='numbers'?['excel','calc']:['hwp','excel','ppt','note']).includes(w.app));
                }
                render();
            }catch(e){
                if(alive()&&id===ticket){show(note('PC 연결과 업무 도구 사용 권한을 확인하고 새로고침을 누르세요.'));error(e)}
            }
        }
        function edit(item){
            if(!canEdit())return;
            const phrase=page==='phrases',apps=catalog.apps;
            if(!phrase&&!apps.length){tell('사용할 수 있는 앱이 없습니다.',true);return}
            const draft=editing=drafts[page]=item?JSON.parse(JSON.stringify(item)):
                {id:'',name:'',share:false,...(phrase?{text:''}:{steps:[0,1].map(i=>({app:(apps[i]||apps[0]).id,position:''}))})};
            const steps=()=>draft.steps.map((s,i)=>'<div class="mdSteps">'+
                '<select data-step-app="'+i+'" aria-label="동작 '+(i+1)+'">'+
                (apps.some(a=>a.id===s.app)?'':option('','등록 확인',''))+
                apps.map(a=>option(a.id,a.label,s.app)).join('')+'</select>'+
                '<select data-position="'+i+'" aria-label="창 배치 '+(i+1)+'" '+(s.app.startsWith('local:')?'disabled':'')+'>'+
                Object.entries(positions).map(([id,label])=>option(id,label,s.position)).join('')+'</select>'+
                button('data-drop="'+i+'" '+(draft.steps.length===2?'disabled':''),'빼기')+'</div>').join('');
            show('<label>이름<input name="name" maxlength="24" autocomplete="off"></label>'+
                (phrase?'<label>문구<input name="text" maxlength="500" autocomplete="off" placeholder="예) {날짜} 기준으로 작성했습니다."></label>'+
                    '<div class="mdTokens">'+['{날짜}','{요일}','□','○','❍','※','⇒'].map(token=>button('data-token="'+token+'"',token)).join('')+'</div>'+
                    note('한 줄에 500자까지 입력합니다. 날짜와 요일은 사용할 때 바뀝니다.'):
                    '<h3>실행 순서</h3>'+steps()+button('data-tool="addStep" '+(draft.steps.length>=5?'disabled':''),'＋ 동작 추가')+
                    note('폴더와 사이트는 내 버튼 관리에 먼저 등록하세요. 새 창을 하나로 구분할 수 있을 때만 배치합니다.'))+
                '<label class="mdCheck"><input type="checkbox" name="share">등록된 모든 QR 기기에 공유</label>'+
                note(phrase?'공유하면 등록된 기기에서 문구를 보고 사용할 수 있습니다. 민감한 내용은 등록하지 마세요.':'공유하려는 내 버튼은 PC에서 무선 실행을 허용하세요.')+
                '<div class="mdRow">'+tool('save','저장','mdStrong')+tool('cancel','취소')+(draft.id?tool('remove','삭제','mdDanger'):'')+'</div>');
            q('[name=name]').value=draft.name;q('[name=share]').checked=draft.share;
            if(phrase)q('[name=text]').value=draft.text;
        }
        function ask(title,text,action){
            clearTimeout(timer);ticket++;tell();confirmAction=action;
            show('<section class="mdCard"><h3>'+escape(title)+'</h3>'+note(text)+
                '<div class="mdRow">'+tool('confirm','확인','mdStrong')+tool('cancel','취소')+'</div></section>');
            q('[data-tool=cancel]').focus();
        }
        async function perform(op,args,message,update=false){
            lock(true);tell('처리 중…');
            try{
                const data=await call(op,args);
                if(!alive())return;
                if(update){
                    if(op!=='enable')delete drafts[page];
                    catalog=data;q('[data-tool=enable]').textContent=catalog.enabled?'QR 허용됨':'QR 설정';
                }
                if(update||confirmAction)render();
                tell(data?.message||message);
            }catch(e){
                if(!alive())return;
                if(confirmAction){confirmAction=null;if(editing)edit(editing);else render()}
                error(e);
            }finally{if(alive())lock(false)}
        }
        async function number(key){
            if(!targetWindow()||queued.length>=30){tell('입력 대기 중입니다. 잠시 후 다시 누르세요.',true);return}
            queued.push({id:target,key});
            if(typing)return;
            typing=true;tell();q('[data-window]').disabled=true;
            try{
                while(queued.length&&alive()){
                    const delay=nextKey-performance.now();
                    if(delay>0)await new Promise(resolve=>setTimeout(resolve,delay));
                    if(!alive())return;
                    await call('number',queued.shift());
                    nextKey=performance.now()+150;
                }
            }catch(e){queued=[];error(e)}
            finally{typing=false;if(alive()&&q('[data-window]'))q('[data-window]').disabled=false}
        }
        function change(event){
            const el=event.target,d=el.dataset;
            if('window' in d){target=el.value;syncTarget();tell()}
            if(!editing)return;
            if(el.name==='name'||el.name==='text')editing[el.name]=el.value;
            if(el.name==='share')editing.share=el.checked;
            if('stepApp' in d){
                const step=editing.steps[d.stepApp];step.app=el.value;
                if(step.app.startsWith('local:'))step.position='';
                const position=q('[data-position="'+d.stepApp+'"]');
                position.value=step.position;position.disabled=step.app.startsWith('local:');
            }
            if('position' in d)editing.steps[d.position].position=el.value;
        }
        modal.addEventListener('change',change);modal.addEventListener('input',change);
        modal.addEventListener('keydown',event=>event.stopPropagation());
        modal.addEventListener('cancel',e=>{e.preventDefault();close()});
        modal.addEventListener('click',async event=>{
            event.stopPropagation();
            const b=event.target.closest('button');if(!b||b.disabled)return;
            const d=b.dataset,op=d.tool,phrase=page==='phrases';
            if(op==='close'){close();return}
            if(busy)return;
            if(d.key){number(d.key);return}
            if(typing){tell('키 입력이 끝난 뒤 이동하세요.');return}
            if(d.page||op==='refresh'){load(d.page||page);return}
            if(!catalog)return;
            if(op==='confirm'){if(confirmAction)await confirmAction();return}
            if(op==='cancel'){
                if(confirmAction){confirmAction=null;if(editing)edit(editing);else render()}
                else{delete drafts[page];render()}
                tell();return;
            }
            if(op==='enable'&&!wireless){
                const enabled=!catalog.enabled;
                ask(enabled?'QR 업무 도구를 허용할까요?':'QR 업무 도구를 끌까요?',
                    enabled?'모든 등록된 QR 기기에서 창 조작과 숫자 입력, AI 상태 집계, 공유한 문구와 업무 세트 사용을 허용합니다.':'모든 QR 기기의 업무 도구 사용을 중단합니다. 저장한 항목은 유지됩니다.',
                    ()=>perform('enable',{enabled},enabled?'QR 사용을 허용했습니다.':'QR 사용을 중단했습니다.',true));return;
            }
            if(d.actionId&&targetWindow()){await perform('window',{id:target,action:d.actionId},'창을 조정했습니다.');return}
            if(d.workId&&!wireless){close();opts.work?.(d.workId);return}
            if(op==='sound'){
                try{
                    if(!audio)audio=new (window.AudioContext||window.webkitAudioContext)();
                    if(!notify)await audio.resume();
                    notify=!notify;b.textContent=notify?'알림음 켜짐':'알림음 꺼짐';b.setAttribute('aria-pressed',String(notify));chime();
                }catch{tell('이 기기에서는 알림음을 재생할 수 없습니다.',true)}
                return;
            }
            if(d.insertId||d.runId){
                const item=catalog[page].find(i=>i.id===(d.insertId||d.runId));
                if(!item||phrase&&!targetWindow())return;
                ask(phrase?targetWindow().label+'에 입력할까요?':'업무 세트 ‘'+item.name+'’ 실행을 확인해 주세요.',description(item),
                    ()=>phrase?perform('insert',{id:target,phrase:item.id},'문구를 입력했습니다.'):perform('run',{id:item.id},'업무 세트를 실행했습니다.'));
                return;
            }
            if(!canEdit())return;
            if(op==='add'||op==='resume'||d.editId){
                if(drafts[page]&&op!=='resume'){tell('편집 중인 내용을 먼저 저장하거나 취소하세요.');return}
                tell();edit(op==='resume'?drafts[page]:catalog[page].find(i=>i.id===d.editId));return;
            }
            if(!editing)return;
            if(d.token){
                const input=q('[name=text]');
                if(input.value.length-input.selectionEnd+input.selectionStart+d.token.length>500)return;
                input.setRangeText(d.token,input.selectionStart,input.selectionEnd,'end');input.focus();editing.text=input.value;
            }
            if(op==='addStep'){editing.steps.push({app:catalog.apps[0].id,position:''});edit(editing)}
            if(d.drop!==undefined){editing.steps.splice(Number(d.drop),1);edit(editing)}
            if(op==='remove'){
                const id=editing.id;
                ask('저장한 항목을 삭제할까요?',editing.name+' · 공유한 기기에서도 사라집니다.',
                    ()=>perform(phrase?'deletePhrase':'deleteSet',{id},'삭제했습니다.',true));
            }
            if(op==='save'){
                if(!editing.name.trim()||phrase&&!editing.text.trim()){tell('이름과 내용을 입력하세요.',true);return}
                await perform(phrase?'savePhrase':'saveSet',editing,'저장했습니다.',true);
            }
        });
        document.body.append(modal);modal.showModal();
        return load(page);
    }
    return {open,close,get active(){return !!current}};
})();
