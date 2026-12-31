// Shared by the embedded Windows UI and the wireless deck. Only catalog IDs are saved.
const MyDeskFavorites=(()=>{
    const style=document.createElement('style');
    style.textContent=`
    #favorites{--fav-bg:var(--well,var(--base));
      padding:14px 16px;width:min(470px,94vw);max-width:94vw;max-height:92vh;max-height:92dvh;overflow:hidden}
    #favorites[open]{display:flex;flex-direction:column;gap:10px}
    #favorites :is(.favHead,.favFoot,.favAdd,.favRow){display:flex;align-items:center;gap:6px;flex:none}
    #favorites .favHead{justify-content:space-between}
    #favorites .favHead small{font-size:13px;color:var(--mut)}
    #favorites p{margin:0;font-size:13px;line-height:1.4;word-break:keep-all}
    #favorites button,.editFavorites{color:var(--blue,var(--accent));font-weight:650;min-height:44px;padding:0 10px;border-radius:12px}
    .editFavorites{background:var(--well,var(--base));width:100%;margin:6px 0 12px}
    #favorites .favList{min-height:54px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
    #favorites .favRow{gap:0;border-bottom:1px solid var(--edge,var(--line));padding:4px 0}
    #favorites .favRow button{flex:none;width:44px;font-size:20px;color:var(--mut)}
    #favorites .favRow .favName{display:flex;justify-content:flex-start;flex:1;gap:7px;font-size:15px;
      text-align:left;min-width:0;padding:0 3px;white-space:normal;overflow-wrap:anywhere;color:var(--ink)}
    #favorites .favName svg{width:22px;height:22px;flex:none}
    #favorites button:disabled{opacity:.27;cursor:default}
    #favorites .favAdd select{width:0;min-width:0;flex:1;font:500 16px system-ui,sans-serif;
      background:var(--fav-bg);color:var(--ink);border:0;border-radius:12px;padding:0 10px;min-height:44px}
    #favorites .favFoot [data-reset-order]{margin-right:auto;padding-inline:4px;color:var(--mut);font-size:14px}
    #favorites .favFoot [data-commit]{background:var(--key,var(--blue));color:white;min-width:72px}
    #favorites .favRow [data-remove]{color:var(--clay,#e26d60)}
    #favorites .favName:hover,#favorites .favRow button:active{background:var(--fav-bg)}
    @media(max-height:480px){
      #favorites[open]{display:grid;width:min(680px,94vw);grid-template-columns:minmax(190px,39%) minmax(0,1fr);grid-template-rows:auto auto auto minmax(44px,1fr);padding:9px 12px;gap:6px 14px}
      #favorites .favHead small{display:none}
      #favorites .favHead h2{font-size:17px}
      #favorites p{font-size:12px}
      #favorites .favList{grid-column:2;grid-row:1/5;max-height:calc(92dvh - 22px)}
      #favorites .favFoot{align-self:end;gap:1px}
      #favorites .favFoot button{min-width:44px;padding-inline:5px;font-size:14px}
      #favorites .favFoot [data-commit]{min-width:52px}
    }
    @media(max-width:520px) and (max-height:480px){
      #favorites[open]{display:flex}#favorites p{display:none}
    }`;
    document.head.append(style);
    function close(){
        const modal=document.getElementById('favorites');
        const saved=modal?.open?modal.snapshot():null;
        modal?.close();modal?.remove();
        return saved;
    }
    function open(catalog,selected,slots,onSave,resume){
        if(document.getElementById('favorites'))return;
        const names=new Map(catalog.map(item=>[item.id,item]));
        const defaults=Array.from(names.keys());
        const initial=resume??selected;
        let custom=initial.length>0,draft=custom?initial.slice():defaults.slice(),busy=false;
        const modal=document.createElement('dialog');
        modal.snapshot=()=>{
            const ids=custom?draft.slice():[];
            return ids.join(',')===selected.join(',')?null:ids;
        };
        modal.id='favorites';modal.setAttribute('aria-labelledby','favTitle');
        modal.innerHTML='<div class="favHead"><h2 id="favTitle">즐겨찾기 편집</h2><small aria-live="polite"></small></div>'+
            '<p>앱 이름을 누르면 맨 앞으로 옮깁니다. 화면에 맞춰 앞에서부터 최대 '+slots+'개가 보입니다.</p>'+
            '<div class="favAdd"><select aria-label="추가할 앱"></select><button data-add>추가</button></div>'+
            '<div class="favList" role="list" aria-label="즐겨찾기 순서"></div>'+
            '<div class="favFoot"><button data-reset-order>기본 순서</button><button data-cancel>취소</button><button data-commit>저장</button></div>';
        document.body.append(modal);
        const get=s=>modal.querySelector(s);
        const list=get('.favList'),select=get('select');
        modal.onclose=()=>modal.remove();
        modal.oncancel=e=>{if(busy)e.preventDefault()};
        function render(focusId,control){
            const rest=defaults.filter(id=>!draft.includes(id));
            get('small').textContent=draft.length+' / '+defaults.length;
            select.replaceChildren(...rest.map(id=>new Option(names.get(id).label,id)));
            if(!rest.length)select.add(new Option('모든 앱이 추가됨',''));
            get('[data-add]').disabled=select.disabled=!rest.length;
            const scroll=list.scrollTop;
            list.replaceChildren(...draft.map((id,i)=>{
                const item=names.get(id),row=document.createElement('div');
                row.className='favRow';row.dataset.fav=id;row.setAttribute('role','listitem');
                for(const [act,text,desc,disabled] of [['top','','맨 앞으로',false],['up','↑','위로',!i],
                    ['down','↓','아래로',i===draft.length-1],['remove','×','제외',draft.length===1]]){
                    const button=document.createElement('button');
                    button.dataset[act]='';button.disabled=disabled;
                    button.setAttribute('aria-label',item.label+' '+desc);
                    if(act==='top'){
                        button.className='favName';button.innerHTML=item.icon;
                        button.append(document.createTextNode(item.label));
                    }else button.textContent=text;
                    row.append(button);
                }
                return row;
            }));
            list.scrollTop=scroll;
            if(focusId){
                const row=list.children[draft.indexOf(focusId)];
                const target=row?.querySelector('[data-'+control+']:enabled')||row?.querySelector('[data-top]');
                target?.focus({preventScroll:true});row?.scrollIntoView({block:'nearest'});
            }
        }
        modal.onclick=async event=>{
            const btn=event.target.closest('button');if(!btn||busy)return;
            if(btn.hasAttribute('data-cancel')){modal.close();return}
            if(btn.hasAttribute('data-commit')){
                busy=true;btn.disabled=true;
                try{await onSave(custom?draft.slice():[]);modal.close()}
                catch(error){
                    get('small').textContent='저장 실패';
                    get('p').textContent=error?.status===409?'다른 창에서 변경됨 · 초안 유지':'저장하지 못했습니다. 연결을 확인하고 다시 저장하세요.';
                    busy=false;btn.disabled=false;btn.textContent='다시 저장';
                }
                return;
            }
            if(btn.hasAttribute('data-reset-order')){
                custom=false;draft=defaults.slice();render(draft[0],'top');return;
            }
            if(btn.hasAttribute('data-add')){
                const id=select.value;
                if(!names.has(id)||draft.includes(id))return;
                custom=true;draft.unshift(id);render(id,'top');return;
            }
            const id=btn.closest('[data-fav]')?.dataset.fav,i=draft.indexOf(id);
            if(i<0)return;
            const act=Object.keys(btn.dataset)[0];
            if(act==='remove'&&draft.length>1){
                custom=true;draft.splice(i,1);render(draft[Math.min(i,draft.length-1)],'top');
            }else{
                const to=act==='up'?i-1:act==='down'?i+1:0;
                if(to<0||to>=draft.length||to===i)return;
                custom=true;draft.splice(i,1);draft.splice(to,0,id);render(id,act);
            }
        };
        render();modal.showModal();
        if(resume)get('p').textContent='저장하지 않은 즐겨찾기 순서를 복원했습니다.';
    }
    return {open,close};
})();
