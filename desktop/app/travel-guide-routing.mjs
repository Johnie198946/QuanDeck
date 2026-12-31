// Public guide-only records have no venue membership. The bundled vocabulary
// can choose an approved detail key, never supply the answer, URL, or a pin.
import links from './travel-guide-links.json' with {type:'json'};
import {alreadySeen,publicVenuePage,visitNotes} from './travel-catalog.mjs';
import {areaOf,freshPlace,queryAreas} from './travel-query.mjs';
import {guideAreaLabel} from './travel-place-names.mjs';
import {guidePaused as paused,guideRoute,venueIdentity} from './travel-place-keys.mjs';

const byKey=new Map(links.map(row=>[row.guide,row]));
const scope=new Set(links.flatMap(r=>r.region.split('·').slice(1)));
export function pausedTarget(term,gate){
  const row=links.find(r=>r.forms.includes(term)&&paused(r));
  if(row&&gate.includesKey(row.guide))return {keys:[row.guide],named:true};
}
// A lake or railway may simultaneously be a named subject and the
// geographical scope for other places. Include its own card in page zero.
export function mainSubject(city,gate){
  if(!['八甲田山','奥入濑溪流','十和田湖','五能线','白神山地','田泽湖','乳头温泉乡','岩木山'].includes(city))return;
  return gate.approved('name',city);
}
function covers(row,city,nearby){
  const parts=row.region.split('·');
  return parts.includes(city)||city==='乳头温泉乡'&&parts.includes('乳头温泉')||
    city==='田泽湖'&&parts.includes('乳头温泉')||nearby&&parts.includes(city+'周边');
}
export function guideLookup(subject,gate){
  const route=guideRoute(subject);
  if(route&&gate.includesKey?.(route.guide))return route.guide;
}

export function guideKeys({city,labels=[],stay=false,nearby=false,extra=false},gate,seen){
  if(!scope.has(city))return [];
  return links.filter(r=>(!extra||r.kind)&&(!stay||r.stay)&&covers(r,city,nearby)&&
    labels.every(label=>r.topics.includes(label))&&!paused(r)&&gate.includesKey(r.guide)&&
    (!seen||!alreadySeen({name:r.forms[0],region:r.region,local:''},seen))).map(r=>r.guide);
}

// The Agent's inn command denotes an onsen inn. It never widens to a
// generic hotel search, a bathhouse, a restaurant, rates or availability.
export function hasGuideInns(city,directory,seen){
  // The existing prefecture-wide Akita publication supplies the two
  // independently reviewed Tsurunoyu listings and their own photos.
  // Preserve it on the first request. More can use the wider guide index.
  if(city==='秋田'&&directory&&!seen?.length)return false;
  return links.some(r=>r.stay&&r.topics.includes('onsen')&&covers(r,city,false));
}

// Only the dedicated public search field accepts this narrow grammar.
// An unknown qualifier must not produce an unfiltered city page.
export function lodgingPlan(q,area,gate){
  const line=q.normalize('NFKC').trim().replace(/^(?:请|帮我)?(?:推荐一下|推荐|查一下|找一下|找|查|搜|看看)/u,'')
    .replace(/[?？!！。]+$/u,'').replace(/旅館/gu,'旅馆').replace(/溫泉/gu,'温泉');
  if(!/旅馆|住宿|酒店|民宿|温泉宿|住哪|汤宿|旅店|ryokan|hotels?/iu.test(line))return;
  const cities=queryAreas(line);
  if(!cities.length)cities.push(areaOf(area));
  if(!cities.some(city=>scope.has(city)))return;
  const m=line.match(/^(.*?)(周边|附近|一带)?(?:的|の|有哪[些家]|有什么|有哪些|推荐几家)?\s*(温泉|泡汤|溫泉)?(旅馆|酒店|民宿|住宿|住哪(?:里|家)?|旅店|汤宿|温泉宿|ryokan|hotels?)(?:推荐|攻略|有哪些|哪家好)?$/iu);
  if(!m||cities.length>4||!cities.every(city=>scope.has(city)))return {keys:[]};
  // 十和田湖 is a single public name. It can also appear on either side
  // of a conjunction, e.g. 十和田湖和田泽湖.
  const areas=m[1]?m[1].split(/、|,|(?<!十)和|与|及/u).map(guideAreaLabel):cities;
  if(areas.length!==cities.length||!areas.every((city,i)=>city===cities[i]))return {keys:[]};
  const labels=m[3]||/汤宿|温泉宿/u.test(m[4])?['onsen']:[];
  const groups=cities.map(city=>guideKeys({city,labels,stay:true,nearby:!!m[2]},gate).filter(key=>{
    const link=byKey.get(key);
    if(m[4]==='民宿')return link.forms.some(s=>/民宿|pension/iu.test(s));
    return true;
  }));
  const keys=new Set();
  for(let i=0;i<Math.max(...groups.map(g=>g.length));i++)for(const group of groups)if(group[i])keys.add(group[i]);
  return {keys:[...keys],guideList:true,city:cities.join('、'),labels};
}

// Topic page zero and three supplemental keys share one round trip.
// Subsequent guide groups use their own page zero. Resume ordinary
// pagination at its original page without re-reading its first page.
export function guidePage(spec,page){
  if(spec.guideList){
    const start=page*4;
    return {keys:spec.keys.slice(start,start+4),offset:0,more:start+4<spec.keys.length};
  }
  const extra=spec.extra??[];
  if(!extra.length)return {keys:spec.keys,offset:page};
  if(!page)return {keys:[...spec.keys,...extra.slice(0,3)],offset:0,more:extra.length>3};
  const batches=Math.ceil((extra.length-3)/4);
  if(page<=batches){
    const start=3+(page-1)*4;
    return {keys:extra.slice(start,start+4),offset:0,more:true};
  }
  return {keys:spec.keys,offset:page-batches};
}

// Bind the live row to ALL three reviewed identity fields, including
// the source. Two inns may use the same association page.
export function guideCard(group,key,gate,seen,named){
  const link=byKey.get(key);
  if(!link)return;
  if(group.length!==1)return null;
  const [row]=group;
  if(!freshPlace(row)||row.region!==link.region||row.name!==link.forms[0]||
    gate.approved('guide',venueIdentity(row))!==key||publicVenuePage(row.source)!==row.source)return null;
  if(!link.kind)return;
  const notes=visitNotes(row.guide);
  if(row.point||row.photo||row.kind||!notes||seen&&alreadySeen(row,seen)||!named&&paused(link))return null;
  const {name,local,region,source,recorded}=row;
  const split=notes.activity.indexOf('。')+1;
  const reason=split>=5?notes.activity.slice(0,split):notes.activity;
  const play=paused(link)?notes.caution:notes.activity.slice(split)||notes.activity;
  return {key,name,local:local===name?local:'',region,source,recorded,kind:link.kind,reason,play,photo:null,atlas:1};
}
