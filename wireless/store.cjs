'use strict';
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const os=require('node:os');
const forge=require('node-forge');
const secret=()=>crypto.randomBytes(32).toString('base64url');
const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
const deviceKinds=['iphone','ipad','phone','tablet'];
const validLayout=(mode,theme)=>['A','B','C'].includes(mode)&&['light','dark'].includes(theme);
const validText=(size,face)=>[90,100,110,120].includes(size)&&['system','gothic','serif','mono'].includes(face);
const lifetime=90*86400_000;

function save(file,data){
    const tmp=file+'.'+secret()+'.tmp';
    fs.writeFileSync(tmp,JSON.stringify(data),{flag:'wx',mode:0o600});
    try{fs.renameSync(tmp,file)}finally{fs.rmSync(tmp,{force:true})}
}
function read(file,fallback){
    try{return JSON.parse(fs.readFileSync(file,'utf8'))}
    catch(e){if(e.code==='ENOENT')return fallback;throw e}
}
function privateAddress(ip){
    return typeof ip==='string'&&require('node:net').isIPv4(ip)&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
}
function networkChoices(adapters=os.networkInterfaces()){
    const choices=[];
    for(const [name,entries] of Object.entries(adapters)){
        const virtual=/vEthernet|virtual|vmware|vbox|hyper-v|wi-?fi direct|tailscale|zerotier|wireguard|vpn|^(?:utun|tun|tap|docker|bridge)\d*$/i.test(name);
        const wifi=/wi-?fi|wlan|wireless|무선/i.test(name);
        for(const entry of entries||[]){
            if(!entry||entry.internal||!privateAddress(entry.address))continue;
            choices.push({address:entry.address,name,rank:virtual?2:wifi?0:1});
        }
    }
    // A sorting hint, not a connectivity probe. Never replace the user's selected address.
    choices.sort((a,b)=>a.rank-b.rank);
    const unique=new Map();
    for(const {address,name} of choices)if(!unique.has(address))unique.set(address,{address,name});
    return [...unique.values()];
}
function interfaces(){
    return networkChoices().map(item=>item.address);
}
function interfaceName(address){
    const names=Object.entries(os.networkInterfaces()).filter(([,items])=>items?.some(item=>item.address===address));
    return names.length===1?names[0][0]:null;
}
// Only the local manager can opt in. Resolve the preferred adapter against live LAN addresses on every launch.
function startupAddress(pref,addresses,network=interfaceName){
    if(!pref?.enabled)return;
    const matching=addresses.filter(ip=>network(ip)===pref.network);
    if(matching.includes(pref.address))return pref.address;
    if(matching.length===1)return matching[0];
}
function createStore(dir){
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    const file=path.join(dir,'devices.json');
    let devices=read(file,[]);
    if(Array.isArray(devices))for(const d of devices)if(d&&!validText(d.size,d.face)){d.size=100;d.face='system'}
    if(!Array.isArray(devices)||devices.some(d=>!deviceKinds.includes(d.kind)||!validLayout(d.mode,d.theme)||
        !/^[a-f0-9]{64}$/.test(d.hash)||!Number.isSafeInteger(d.until)))throw Error('Device settings are invalid');
    const commit=list=>{save(file,list);devices=list};
    function archived(id,kind){
        return typeof id==='string'&&devices.find(d=>d.id===id&&d.kind===kind&&d.until<=Date.now());
    }
    function add(kind,token,restoreId){
        const alive=devices.filter(d=>d.until>Date.now());
        if(!deviceKinds.includes(kind)||alive.length>=12)throw Error('Device limit');
        const previous=archived(restoreId,kind);
        if(restoreId!==undefined&&!previous)throw Object.assign(Error('Expired profile not found'),{status:409});
        // Seed only the first choice from USB. Wireless never writes the USB files.
        let mode='A',theme='dark';
        if(kind==='iphone'||kind==='ipad'){
            try{
                const f=path.join(dir,'..','layout-'+kind+'.txt');
                if(fs.statSync(f).size<=64){
                    const value=fs.readFileSync(f,'utf8').trim().split('|');
                    if(value.length===4&&value[0]==='v1'&&validLayout(value[1],value[2])&&['phone','auto'].includes(value[3]))
                        [mode,theme]=value.slice(1,3);
                }
            }catch{} // A missing or unavailable USB profile keeps the wireless defaults.
        }
        const data={id:crypto.randomUUID(),kind,mode,theme,size:100,face:'system',hash:digest(token),until:Date.now()+lifetime};
        // Only copy presentation data. A previous registration stays expired.
        if(previous)for(const field of ['mode','theme','size','face','favorites','boards','mac']){
            if(previous[field]!==undefined)data[field]=structuredClone(previous[field]);
        }
        commit(devices.concat(data));
        return data;
    }
    function find(token){
        if(!token||!/^[\w-]{43}$/.test(token))return;
        const hash=digest(token);
        return devices.find(d=>d.hash===hash&&d.until>Date.now());
    }
    function update(device,key,expected,patch){
        // Existing records did not have revision counters.
        const revision=device.revisions?.[key]??0;
        if(expected!==revision)throw Object.assign(Error('Changed since editing began'),{status:409});
        commit(devices.map(d=>d===device?{...d,...patch,revisions:{...d.revisions,[key]:revision+1}}:d));
        return true;
    }
    function setLayout(device,mode,theme,size=device.size,face=device.face,revision=0){
        if(!validLayout(mode,theme)||!validText(size,face)||!devices.includes(device))return false;
        return update(device,'layout',revision,{mode,theme,size,face});
    }
    function setFavorites(device,ids,isApp,revision=0){
        if(!devices.includes(device)||!Array.isArray(ids)||ids.length>16||new Set(ids).size!==ids.length||!ids.every(isApp))return false;
        return update(device,'favorites',revision,{favorites:ids.slice()});
    }
    function setBoard(device,mode,board,available,revision=0){
        if(!devices.includes(device)||!validLayout(mode,device.theme)||
            !require('../ui/board-model.js').valid(board,available))return false;
        return update(device,mode,revision,{boards:{...device.boards,[mode]:board}});
    }
    // The Mac home is independent of existing A/B/C profiles and Windows USB settings.
    function setMac(device,patch,catalog){
        if(!devices.includes(device)||!catalog||!patch||typeof patch!=='object'||Array.isArray(patch))return false;
        const allowed=['tab','theme','favorites','browser','calendarBrowser'];
        if(!Object.keys(patch).length||Object.keys(patch).some(key=>!allowed.includes(key)))return false;
        if('tab' in patch&&![0,1,2].includes(patch.tab))return false;
        if('theme' in patch&&!['light','dark'].includes(patch.theme))return false;
        for(const key of ['browser','calendarBrowser']){
            if(key in patch&&!catalog.validBrowser(patch[key]))return false;
        }
        if('favorites' in patch){
            const ids=patch.favorites,max=['ipad','tablet'].includes(device.kind)?16:12;
            if(!Array.isArray(ids)||ids.length>max||new Set(ids).size!==ids.length||
                !ids.every(id=>catalog.permits(id)||['quick-work','quick-ai'].includes(id)))return false;
        }
        commit(devices.map(d=>d===device?{...d,mac:{...d.mac,...patch}}:d));
        return true;
    }
    const shareFile=path.join(dir,'mac-share.json');
    function restoreSharing(catalog){
        const ids=read(shareFile,null);
        if(ids!==null)catalog.allow(Array.isArray(ids)?ids:[]);
    }
    function share(ids,catalog){
        if(!catalog?.validSelection(ids))return false;
        save(shareFile,ids);catalog.allow(ids);
        return true;
    }
    const startupFile=path.join(dir,'startup.json');
    const validStartup=p=>p?.version===1&&typeof p.enabled==='boolean'&&typeof p.usage==='boolean'&&
        (!p.enabled?!p.usage:typeof p.network==='string'&&p.network.length>0&&p.network.length<=256&&
         typeof p.address==='string'&&require('node:net').isIPv4(p.address));
    function getStartup(){
        const disabled={version:1,enabled:false,usage:false};
        try{
            const pref=read(startupFile,disabled);
            if(validStartup(pref))return pref;
        }catch{} // Invalid optional settings must not prevent manual access to the local manager.
        return {...disabled,invalid:true};
    }
    function setStartup(pref){
        if(!validStartup(pref))return false;
        save(startupFile,pref);
        return true;
    }
    function revoke(id){commit(devices.filter(d=>d.id!==id))}
    function list(){return devices.filter(d=>d.until>Date.now()).map(({id,kind,mode,theme,until})=>({id,kind,mode,theme,until}))}
    function archives(){return devices.filter(d=>d.until<=Date.now()).map(({id,kind,mode,until})=>({id,kind,mode,until}))}
    return {add,find,setLayout,setFavorites,setBoard,setMac,restoreSharing,share,getStartup,setStartup,revoke,list,archives,archived};
}

// Per-address TLS identity. Do not modify the system trust store or install a CA.
function identity(dir,address){
    if(!require('node:net').isIPv4(address))throw Error('IPv4 required');
    const file=path.join(dir,'tls-'+address+'.json');
    let pair=read(file,null);
    if(!pair||Date.parse(new crypto.X509Certificate(pair.cert).validTo)<Date.now()+86400_000){
        const pki=forge.pki;
        const keys=crypto.generateKeyPairSync('rsa',{modulusLength:2048,
            publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs1',format:'pem'}});
        const cert=pki.createCertificate();
        cert.publicKey=pki.publicKeyFromPem(keys.publicKey);
        cert.serialNumber='01'+crypto.randomBytes(15).toString('hex');
        cert.validity.notBefore=new Date(Date.now()-300_000);
        cert.validity.notAfter=new Date(Date.now()+180*86400_000);
        const name=[{name:'commonName',value:'MyDesk Local'}];
        cert.setSubject(name);cert.setIssuer(name);
        cert.setExtensions([{name:'basicConstraints',cA:false},{name:'keyUsage',digitalSignature:true,keyEncipherment:true},
            {name:'extKeyUsage',serverAuth:true},{name:'subjectAltName',altNames:[{type:7,ip:address}]}]);
        cert.sign(pki.privateKeyFromPem(keys.privateKey),forge.md.sha256.create());
        pair={cert:pki.certificateToPem(cert),key:keys.privateKey};
        save(file,pair);
    }
    return {cert:pair.cert,key:pair.key,fingerprint:new crypto.X509Certificate(pair.cert).fingerprint256};
}
module.exports={createStore,identity,interfaces,networkChoices,interfaceName,startupAddress,privateAddress,secret,digest,deviceKinds,lifetime};
