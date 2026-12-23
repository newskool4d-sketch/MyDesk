'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const app='/Applications',sys='/System/Applications',core='/System/Library/CoreServices';
// Only these bundles can be launched. Never resolve an executable or argument supplied by a client.
const bundles={
    aside:['Aside','app'],chrome:['Google Chrome','app'],browser:['Safari','AppIconUpdated'],
    explorer:['Finder','Finder',core],kakao:['KakaoTalk'],good:['Goodnotes'],obsidian:['Obsidian','icon'],
    excel:['Microsoft Excel','Excel_macOS'],chatgpt:['ChatGPT','electron'],claude:['Claude','electron'],
    gemini:['Gemini'],antigravity:['Antigravity','icon'],ieum:['IeumOffice','icon'],
    orbit:['Orbit'],spectra:['SPECTRA','icon',app,'spectra-native'],drive:['Google Drive','drive_fs'],
    keynote:['Keynote'],note:['Notes','AppIcon',sys],calc:['Calculator','AppIcon',sys],
    music:['Music','AppIcon',sys],settings:['System Settings','Settings',sys],pages:['Pages'],
    preview:['Preview','AppIcon',sys],mail:['Mail','ApplicationIcon',sys],canva:['Canva','icon'],
    shortcuts:['Shortcuts','AppIcon',sys],reminders:['Reminders','AppIcon',sys],
    taskmgr:['Activity Monitor','AppIcon',sys+'/Utilities'],calendar:['Calendar','AppIcon',sys],
    clock:['Clock','AppIcon',sys],codex:['Codex','electron'],ppt:['Microsoft PowerPoint','PPT3'],
    hwp:['Hancom Office Hanword']
};
const sites={'quick-drive':'https://drive.google.com/','quick-calendar':'https://calendar.google.com/'};
const folders={'quick-downloads':'Downloads','quick-docs':'Documents'};
const browsers=['system','aside','chrome','browser'];
const names={chrome:'Chrome',browser:'Safari',kakao:'카카오톡',excel:'Excel',ieum:'이음 오피스',
    note:'메모',calc:'계산기',music:'음악',settings:'시스템 설정',preview:'미리보기',shortcuts:'단축어',
    reminders:'미리 알림',taskmgr:'활성 상태 보기',calendar:'캘린더',clock:'시계',ppt:'PowerPoint',hwp:'한글',
    'quick-drive':'Google Drive 웹','quick-calendar':'Google 캘린더 웹','quick-downloads':'다운로드 폴더','quick-docs':'문서 폴더'};
const orbit=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="orb" x2=".8" y2="1"><stop stop-color="#5d86ff"/><stop offset=".48" stop-color="#4055bd"/><stop offset="1" stop-color="#222759"/></linearGradient></defs><rect x="13" y="13" width="102" height="102" rx="24" fill="url(#orb)" stroke="#b0c5ff" stroke-opacity=".45"/><g color="#f1f5ff" fill="none" stroke="currentColor" stroke-width="1.65" transform="translate(16 16) scale(4)"><circle cx="12" cy="12" r="6"/><ellipse cx="12" cy="12" rx="11" ry="4" transform="rotate(-40 12 12)"/><circle cx="18.7" cy="5.3" r="1.5" fill="currentColor" stroke="none"/></g></svg>');
function pngResource(file){
    try{
        const st=fs.lstatSync(file);
        if(!st.isFile()||st.size>16*1024*1024)return;
        const data=fs.readFileSync(file),images=new Map();
        if(data.toString('ascii',0,4)!=='icns')return;
        for(let i=8;i+8<=data.length;){
            const n=data.readUInt32BE(i+4);
            if(n<8||i+n>data.length)return;
            if(n>32&&n<=524288&&data.readUInt32BE(i+8)===0x89504e47&&data.readUInt32BE(i+12)===0x0d0a1a0a)
                images.set(data.toString('ascii',i,i+4),data.subarray(i+8,i+n));
            i+=n;
        }
        for(const size of ['ic07','ic13','ic08','ic12'])if(images.has(size))return Buffer.from(images.get(size));
    }catch{} // A missing icon must not disable the launcher.
}
function createMacCatalog({exists=fs.existsSync,home=os.homedir()}={}){
    const available=new Map(),icons=new Map();
    for(const [key,[name,icon='AppIcon',root=app,processName=name]] of Object.entries(bundles)){
        const file=path.join(root,name+'.app');
        if(exists(path.join(file,'Contents','Info.plist')))available.set(key,{file,processName,icon,label:names[key]||name});
    }
    for(const id of Object.keys(sites))available.set(id,{label:names[id]});
    for(const [id,dir] of Object.entries(folders)){
        const folder=path.join(home,dir);
        if(exists(folder))available.set(id,{folder,label:names[id]});
    }
    let allowed=new Set(available.keys());
    const permits=id=>typeof id==='string'&&allowed.has(id)&&available.has(id);
    const isApp=id=>permits(id)&&!!available.get(id).file;
    const validBrowser=id=>browsers.includes(id)&&(id==='system'||isApp(id));
    return {
        permits,isApp,validBrowser,
        ids:()=>[...available.keys()].filter(permits),
        options:()=>Array.from(available,([id,{label}])=>({id,label,enabled:permits(id)})),
        validSelection:ids=>Array.isArray(ids)&&new Set(ids).size===ids.length&&ids.every(id=>available.has(id)),
        allow(ids){allowed=new Set(ids.filter(id=>available.has(id)))},
        running(processes){
            return [...available].filter(([id,info])=>isApp(id)&&processes.has(info.processName.toLowerCase())).map(([id])=>id);
        },
        icon(id){
            if(!isApp(id))return;
            if(!icons.has(id)){
                const {file,icon,label}=available.get(id);
                const png=id==='orbit'?null:pngResource(path.join(file,'Contents','Resources',icon+'.icns'));
                const fallback=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="10" y="10" width="80" height="80" rx="18" fill="#4167ce"/><text x="50" y="64" font-size="38" text-anchor="middle" fill="white">'+label.slice(0,1)+'</text></svg>');
                icons.set(id,png?{type:'image/png',data:png}:{type:'image/svg+xml',data:id==='orbit'?orbit:fallback});
            }
            return icons.get(id);
        },
        args(id,browser='system'){
            if(!permits(id))return;
            const entry=available.get(id);
            if(entry.file)return exists(path.join(entry.file,'Contents','Info.plist'))?[entry.file]:undefined;
            if(entry.folder)return exists(entry.folder)?[entry.folder]:undefined;
            if(!Object.hasOwn(sites,id)||!validBrowser(browser))return;
            if(browser==='system')return [sites[id]];
            const target=available.get(browser).file;
            if(exists(path.join(target,'Contents','Info.plist')))return ['-a',target,sites[id]];
        }
    };
}
module.exports={createMacCatalog};
