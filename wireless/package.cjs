'use strict';
// Only explicit application/dependency files are part of the package, never the user store or test outputs.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'..');
const [platform,output]=process.argv.slice(2);
const archiveInfo={
    'win-x64':['zip','97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'],
    'darwin-arm64':['tar.gz','a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14'],
    'darwin-x64':['tar.gz','584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272']
};
if(!Object.hasOwn(archiveInfo,platform)||!output)throw Error('Expected platform and staging directory');
const win=platform==='win-x64';
const version='node-v24.24.0-'+platform;
const [extension,expected]=archiveInfo[platform];
const runtime=path.join(root,'obj','runtimes-030');
const archive=path.join(runtime,version+'.'+extension);
const binary=win?'node.exe':'bin/node';
let runtimeDir=path.join(runtime,version);
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
if(win&&!fs.existsSync(archive)){
    // Offline rebuild with the exact two runtime files shipped in 0.4.0.
    runtimeDir=path.join(root,'dist','MyDesk','wireless','runtime');
    if(hash(path.join(runtimeDir,binary))!=='48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'||
       hash(path.join(runtimeDir,'LICENSE'))!=='64baf6633cdbe45fcb8c0cabcb9c278b325b1ff1f828b51481d4e4e2b4c8c7c6')
        throw Error('Invalid packaged runtime checksum');
}else{
    if(hash(archive)!==expected)throw Error('Invalid Node.js archive checksum');
    cp.execFileSync('tar',['-xf',archive,'-C',runtime,version+'/'+binary,version+'/LICENSE'],{windowsHide:true});
}
function put(file,source,contents){
    const name=path.join(output,file);
    fs.mkdirSync(path.dirname(name),{recursive:true});
    if(source)fs.copyFileSync(source,name);else fs.writeFileSync(name,contents);
    console.log(file);
}
for(const file of ['WIRELESS.md','ui/icons.js','ui/typography.js','ui/favorites.js','ui/board-model.js','ui/boards.js','ui/boards.css','ui/tools.js','ui/tools.css','wireless/store.cjs','wireless/server.cjs','wireless/main.cjs',
    'wireless/adapter.cjs','wireless/quota.cjs','wireless/package.json','wireless/package-lock.json',
    'wireless/public/admin.html','wireless/public/admin.js','wireless/public/admin.css',
    'wireless/public/deck.html','wireless/public/deck.js','wireless/public/deck.css','wireless/public/mark.svg']){
    put(file,path.join(root,file));
}
const deps=path.join(__dirname,'node_modules');
const declared=require('./package.json').dependencies;
for(const [name,version] of Object.entries(declared)){
    if(JSON.parse(fs.readFileSync(path.join(deps,name,'package.json'),'utf8')).version!==version)throw Error('Unexpected dependency '+name);
}
const forgeSources=fs.readdirSync(path.join(deps,'node-forge','lib')).filter(n=>/^[\w.-]+\.js$/.test(n));
for(const file of ['qrcode-generator/dist/qrcode.js','qrcode-generator/package.json','node-forge/package.json','node-forge/LICENSE',
    ...forgeSources.map(n=>'node-forge/lib/'+n)])put('wireless/node_modules/'+file,path.join(deps,file));
put('wireless/runtime/'+path.basename(binary),path.join(runtimeDir,binary));
put('wireless/runtime/LICENSE',path.join(runtimeDir,'LICENSE'));
if(win){
    put('MyDesk Wireless.cmd',null,'@echo off\r\nstart "" "%~dp0MyDesk.exe" --wireless\r\n');
}else{
    for(const name of ['wireless/mac-apps.cjs','wireless/public/mac.html','wireless/public/mac.css','wireless/public/mac.js'])
        put(name,path.join(root,name));
    put('README.md',path.join(root,'README.md'));
    put('MACBOOK.md',path.join(root,'MACBOOK.md'));
    put('THIRD-PARTY.md',path.join(root,'THIRD-PARTY.md'));
    put('MyDesk Wireless.command',null,'#!/bin/sh\nset -eu\ncd "$(dirname "$0")"\nunset NODE_OPTIONS NODE_PATH\numask 077\nexec ./wireless/runtime/node ./wireless/main.cjs\n');
    put('integrations/claude-status.cjs',path.join(root,'integrations','claude-status.cjs'));
}
