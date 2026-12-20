// The editor and the paired host accept only references to catalog entries.
const MyDeskBoardModel=(()=>{
    const icons=['','star','grid','folder','globe','diamond','doc','pen','timer','pc','play','calendar','logo','windows','volume','search','sheet','ppt','note'];
    const widgets=['cpu','ram','gpu','codex','claude','antigravity','time','volume'];
    const media=['prev','play','next','mute','quieter','louder','mic'];
    const maxPages=5,maxTiles=32;
    const localId=id=>/^local:[a-f0-9]{32}$/.test(id);
    const fields=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k));
    const name=s=>typeof s==='string'&&s.length<=24&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s);
    const index=(n,max)=>Number.isInteger(n)&&n>=0&&n<max;
    function valid(board,available){
        const action=id=>typeof id==='string'&&id.length<=40&&(localId(id)||available(id));
        function tile(t){
            if(!fields(t,['id','size','color','icon','label','steps'])||!index(t.size,3)||!index(t.color,7)||
                !icons.includes(t.icon)||!name(t.label))return false;
            if(t.id==='macro')return Array.isArray(t.steps)&&t.steps.length>=2&&t.steps.length<=5&&
                t.steps.every(id=>action(id)&&!id.startsWith('widget:')&&id!=='blank'&&id!=='macro');
            return t.steps===undefined&&(t.id==='blank'||action(t.id));
        }
        return fields(board,['active','pages'])&&Array.isArray(board.pages)&&board.pages.length<=maxPages&&
            (board.active===-1||index(board.active,board.pages.length))&&board.pages.every(p=>
                fields(p,['name','cols','items'])&&name(p.name)&&p.name.trim()&&[0,2,3,4,5,6].includes(p.cols)&&
                Array.isArray(p.items)&&p.items.length>0&&p.items.length<=maxTiles&&p.items.every(tile)&&p.items.some(t=>t.id!=='blank'));
    }
    const empty=()=>({active:-1,pages:[]});
    const make=(id,size=0,color=0)=>({id,size,color,label:'',icon:''});
    return {valid,icons,widgets,media,maxPages,maxTiles,localId,make,empty};
})();
if(typeof module!=='undefined')module.exports=MyDeskBoardModel;
