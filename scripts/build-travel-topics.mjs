// Run on the reviewed public export only. No venue data is distributed to the client.
import {writeFileSync,readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {articleAlias,interests,textKey,themes} from '../desktop/app/travel-query.mjs';
import {venueTopic} from '../desktop/app/travel-topics.mjs';
import {publicKey,filterKey,mark,spelling,venueIdentity} from '../desktop/app/travel-place-keys.mjs';

const scenic=/山间|山谷|村落|村里|村内|山村|小村|村庄|温泉村|溪谷|山里|林间|河谷|分散|田野|山脚|小镇|小巷|静谧|僻静|偏远/u;
const nounHints={
  temple:/神社|寺庙|寺院|神庙|古寺|佛寺/,
  food:/餐厅|餐馆|小吃|美食|料理|食堂|咖啡|甜点|小摊/,
  museum:/博物馆|博物院/,art:/美术馆|画廊|艺术馆|艺术展|艺术中心/,
  garden:/园林|花园|庭园|公园|庭院/,hiking:/步道|徒步|登山/,
  snow:/积雪|雪岭|白雪|玩雪|雪景|冬雪|赏雪|雪山|雪地|滑雪|雪场|雪后|雪中/,
  shortwalk:/站前广场|车站旁|车站直连|站内|车站相接|站前的街景|车站紧邻/,
  rail:/铁路摄影|只见线|只见站|拍火车|行车机位|铁道摄影|桥上.{0,8}列车|列车.{0,8}构图/,photo:/摄影|取景|拍摄|机位|拍照/,
};
function fitsTheme(row,label,text){
  // A mention such as “禁止露营” or “离开景区” is not a designation.
  if(row.tags?.includes(label))return true;
  if(['camp','hotspot','scenic','nature'].includes(label))return false;
  if(label==='onsen')return row.kind==='温泉'&&!/瀑布|地狱|喷气口|长廊|观赏泉/.test(row.name+row.play);
  const re=nounHints[label]??themes.find(([name])=>name===label)?.[1];
  return !!re&&text.search(re)!==-1;
}

function distance([x,y],[u,v]){
  const rad=Math.PI/180;
  const h=Math.sin((y-v)*rad/2)**2+Math.cos(y*rad)*Math.cos(v*rad)*Math.sin((x-u)*rad/2)**2;
  return 12742*Math.asin(Math.sqrt(Math.min(1,h)));
}
function combinations(values,from=0,chosen=[]){
  const groups=[chosen];
  if(chosen.length<3)for(let i=from;i<values.length;i++)groups.push(...combinations(values,i+1,[...chosen,values[i]]));
  return groups;
}

export function buildTopics(venues){
  const allowed=new Set(),hints=new Set(),groups=new Map();
  function index(key,row,score=0,diverse=false){
    if(!groups.has(key))groups.set(key,{diverse,entries:new Map()});
    const list=groups.get(key).entries;
    if(!list.has(row.id)||list.get(row.id).score<score)list.set(row.id,{row,score});
  }
  function allow(kind,value){
    const key=publicKey(kind,value);
    allowed.add(key.slice(0,32));
    return key;
  }
  const themesToCheck=[...themes.map(([id])=>id).filter(t=>t!=='lunar'),'shortwalk'];
  const shared=new Set(),paths=new Set();
  const mapped=venues.filter(r=>r.point&&!r.guideOnly);
  for(const row of venues){
    if(row.guideOnly)continue;
    const {path}=spelling(row);
    if(paths.has(path))shared.add(path);
    paths.add(path);
  }
  for(const row of venues){
    if(row.guide)index(allow('guide',venueIdentity(row)),row);
    if(row.guideOnly)continue;
    if(!row.point&&row.guide)allow('area',venueIdentity(row));
    const {names,path}=spelling(row);
    // Never infer a whole list of camps from a single press release.
    if(!shared.has(path))index(allow('source',path),row);
    for(const alias of row.aliases??[]){
      const value=textKey(alias);
      if(value.length>=2&&value.length<=96)names.add(value);
    }
    for(const value of names){
      index(allow('name',value),row);
      let sum=0;
      for(let i=0;i<value.length;i++)sum=mark(sum,value.charCodeAt(i));
      hints.add(sum);
      for(let i=2;i<Math.min(value.length,7);i++)index(allow('start',value.slice(0,i)),row,-value.length);
    }
    // Never send a map viewport or the user's location. Only public places
    // may act as centres. The UI applies the smaller radius after receipt.
    if(row.point&&!shared.has(path)){
      const near=allow('near',path);
      const close=mapped.filter(p=>p.id!==row.id).map(p=>({p,km:distance(row.point,p.point)}))
        .filter(({km})=>km<=50).sort((a,b)=>a.km-b.km);
      for(const {p,km} of close.slice(0,24))index(near,p,-km);
    }
    const text=[row.kind,row.name,row.play,row.reason].join('·');
    const labels=themesToCheck.filter(t=>fitsTheme(row,t,text));
    const quiet=row.tags?row.tags.includes('quiet'):scenic.test(text);
    const calm=Number(/村里|村内|温泉村|分散|小村|溪谷|僻静/.test(text))*4+
      Number(/山里|山间|林间|山谷|河谷/.test(text))*2;
    for(const tags of combinations(labels)){
      const score=Number(tags.some(t=>interests[t]===row.kind||row.name.includes(interests[t])))+
        Number(tags.includes('rail')&&/机位|列车|拍摄/.test(row.play));
      for(const city of new Set(['',...row.region.split('·')])){
        if(row.tags&&city&&!tags.includes('shortwalk')){
          const weight=tags.length?score:Number(row.tags.includes('scenic'))*3+
            Number(row.tags.includes('hotspot'))*2+Number(!!row.point);
          index(venueTopic(city,tags),row,weight,true);
        }
        if(tags.length)index(filterKey({city,labels:tags}),row,score,true);
        if(quiet)index(filterKey({city,labels:tags,secluded:true}),row,calm+score,true);
      }
    }
  }
  const entries=[];
  for(const [key,{diverse,entries:list}] of groups){
    const areas=new Set(),first=[],more=[];
    for(const {row} of [...list.values()].sort((a,b)=>b.score-a.score||a.row.id.localeCompare(b.row.id,'en'))){
      (diverse&&areas.has(row.region)?more:first).push(row);
      areas.add(row.region);
    }
    for(const [i,row] of [...first,...more].slice(0,192).entries())entries.push([key,row.id,1000000-i]);
  }
  return {entries,permits:{allowed:[...allowed].sort(),hints:[...hints].sort((a,b)=>a-b)}};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [file,target,permitsFile]=process.argv.slice(2);
  const {venues}=JSON.parse(readFileSync(file,'utf8'));
  const {entries,permits}=buildTopics(venues);
  writeFileSync(target,JSON.stringify(entries)+'\n');
  writeFileSync(permitsFile,JSON.stringify(permits)+'\n');
  console.log({venues:venues.length,topics:new Set(entries.map(([k])=>k)).size,memberships:entries.length,permits:permits.allowed.length});
}
