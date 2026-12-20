// Shared typography picker for the Windows WebView and the mobile dashboard.
const MyDeskText=(()=>{
    const sizes=[90,100,110,120],faces={system:'기본',gothic:'고딕',serif:'명조',mono:'고정폭'};
    const root=document.documentElement;
    const style=document.createElement('style');
    style.textContent='html[data-face=gothic] body{font-family:"Apple SD Gothic Neo","Malgun Gothic",sans-serif}'+
        'html[data-face=serif] body{font-family:"AppleMyungjo","Batang","Times New Roman",serif}'+
        'html[data-face=mono] body{font-family:ui-monospace,Menlo,Consolas,"D2Coding",monospace}'+
        'html[data-face] button,html[data-face] input,html[data-face] output{font-family:inherit}'+
        '.textOptions{padding:12px 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(116px,1fr));gap:12px;min-width:0}'+
        '.textOptions label{display:grid;gap:6px;color:var(--mut);font-size:14px;font-weight:600;min-width:0}'+
        '.textOptions select{font:500 16px system-ui,sans-serif;width:100%;min-width:0;padding:0 10px;min-height:46px;cursor:pointer;'+
        'background:var(--well,var(--tabs));border:1px solid var(--edge,var(--tabsLine));border-radius:12px;color:var(--ink)}'+
        '.textOptions select:focus-visible{outline:2px solid var(--accent,var(--blue));outline-offset:2px}'+
        '.textOptions .example{grid-column:1/-1;font-size:calc(16px * var(--type-scale,1));text-align:center}';
    document.head.append(style);
    let size=100,face='system',prepared=false;
    // Preserve the breakpoints and inherited relative sizes. Change only absolute text sizes.
    function prepare(rules){
        for(const rule of rules){
            if(rule.cssRules)prepare(rule.cssRules);
            const s=rule.style,value=s?.fontSize;
            if(!value||!value.includes('px')||value.includes('--type-scale')||rule.selectorText?.includes('pairing'))continue;
            s.setProperty('font-size','calc(('+value+') * var(--type-scale,1))',s.getPropertyPriority('font-size'));
        }
    }
    function apply(nextSize,nextFace){
        size=sizes.includes(nextSize)?nextSize:100;
        face=Object.hasOwn(faces,nextFace)?nextFace:'system';
        if(!prepared&&size!==100){
            for(const sheet of document.styleSheets)if(sheet.ownerNode!==style)prepare(sheet.cssRules);
            prepared=true;
        }
        root.style.setProperty('--type-scale',String(size/100));
        root.dataset.textSize=String(size);
        if(face==='system')delete root.dataset.face;else root.dataset.face=face;
    }
    function picker(){
        const opt=(value,label,active)=>'<option value="'+value+'"'+(active?' selected':'')+'>'+label+'</option>';
        return '<section class="textOptions"><label>글자 크기<select data-text-size aria-label="글자 크기">'+
            sizes.map(v=>opt(v,v+'%',size===v)).join('')+'</select></label><label>글꼴<select data-text-face aria-label="글꼴">'+
            Object.entries(faces).map(([v,label])=>opt(v,label,face===v)).join('')+
            '</select></label><span class="example">모니터링 · MyDesk 123</span></section>';
    }
    function onChange(callback){
        document.addEventListener('change',e=>{
            const input=e.target;
            if(!input.matches('.textOptions select'))return;
            const isSize=input.hasAttribute('data-text-size');
            apply(isSize?Number(input.value):size,isSize?face:input.value);
            callback();
            document.querySelector(isSize?'select[data-text-size]':'select[data-text-face]')?.focus({preventScroll:true});
        });
    }
    return {apply,picker,onChange,get size(){return size},get face(){return face}};
})();
