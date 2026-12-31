import {additionalTopics} from './travel-sources.mjs';
import {interests,publicAreas} from './travel-query.mjs';
import {publicVenuePage} from './travel-catalog.mjs';
import {placeTopic} from './travel-open-places.mjs';
import {samePlace} from './travel-fusion.mjs';

// Google is a live, separately attributed view. No row or photo enters
// recalled(), a note, model prompt, cloud publication, map pin or export.
const subjects={...interests,...additionalTopics,all:'景点',inn:'温泉旅馆',dining:'餐厅',food:'餐厅'};
export function googleQuery(group){
  const city=group.city??group.cities?.[0],topic=placeTopic(group);
  if(!city||group.cities?.length>1||!Object.hasOwn(subjects,topic))return;
  const area=publicAreas(city).find(p=>p.city===city);
  if(!area)return;
  const region=[...new Set([area.country,city])].join('·');
  return {city,region,query:region.replace('·',' ')+' '+subjects[topic]};
}

const label=(s,n)=>typeof s==='string'&&s.trim()&&s.length<=n&&!/[\p{C}<>]/u.test(s);
const prices=new Map([
  ['PRICE_LEVEL_FREE','免费'],['PRICE_LEVEL_INEXPENSIVE','价格较低'],['PRICE_LEVEL_MODERATE','价格适中'],
  ['PRICE_LEVEL_EXPENSIVE','价格较高'],['PRICE_LEVEL_VERY_EXPENSIVE','价格很高']
]);
const closures=new Map([['CLOSED_TEMPORARILY','暂停营业'],['CLOSED_PERMANENTLY','已永久停业'],['FUTURE_OPENING','尚未开业']]);
function displayFields(row){
  const closed=closures.get(row.status);
  const score=Number.isFinite(row.rating)&&row.rating>=1&&row.rating<=5?
    row.rating.toFixed(1)+' / 5'+(Number.isSafeInteger(row.count)&&row.count>0?'（'+row.count+' 条评价）':''):'';
  const live=closed??(typeof row.openNow==='boolean'?(row.openNow?'查询时营业中':'查询时未营业'):'');
  const details=[label(row.category,56)&&row.category,score,prices.get(row.price),live,
    row.accessible===true&&'有无障碍入口'].filter(Boolean).join(' · ');
  const hours=!closed&&Array.isArray(row.hours)&&row.hours.length===7&&row.hours.every(s=>label(s,180))&&row.hours;
  return {...details&&{details},...hours&&{hours}};
}
function candidate(row,region){
  if(!row||typeof row.placeId!=='string'||!/^[a-zA-Z0-9_-]{5,255}$/.test(row.placeId)||!label(row.label,120)||
    row.address&&!label(row.address,320)||!Array.isArray(row.attributions)||row.attributions.length>12)return;
  const attributions=[];
  for(const attr of row.attributions){
    if(!label(attr?.provider,120))return;
    const href=attr.providerUri&&publicVenuePage(attr.providerUri);
    if(attr.providerUri&&!href)return;
    attributions.push({provider:attr.provider,...href&&{href}});
  }
  if(!Number.isFinite(row.lon)||!Number.isFinite(row.lat)||Math.abs(row.lon)>180||Math.abs(row.lat)>90)return;
  const link=new URL('https://www.google.com/maps/search/');
  link.search=new URLSearchParams({api:'1',query:row.label,query_place_id:row.placeId}).toString();
  return {name:row.label,region,address:row.address||'',point:[row.lon,row.lat],
    data:{label:row.label,address:row.address||'',url:link.href,attributions,...displayFields(row)}};
}

export function googleView(emit){
  const items=new Map();
  let status,partial;
  function publish(cards){
    if(!status)return;
    const rows=[...items.values()];
    const paired=rows.map(row=>{
      const hits=cards.filter(c=>c.point&&samePlace(c,row));
      // A matching distance alone is not enough, even inside the same mall.
      if(hits.length!==1||rows.filter(r=>samePlace(hits[0],r)).length!==1)return row.data;
      return {...row.data,matched:true};
    });
    emit({status:items.size?'hit':status,items:paired,...items.size&&partial&&{partial}});
  }
  function add(region,result,cards){
    const {rows=[],issue}=result;
    if(issue)partial=issue;
    if(!Array.isArray(rows)||rows.length>5)partial='unavailable';
    for(const row of Array.isArray(rows)&&rows.length<=5?rows:[]){
      const entry=candidate(row,region);
      if(entry&&!items.has(row.placeId))items.set(row.placeId,entry);
    }
    status=partial||'empty';
    publish(cards);
  }
  return {add,publish,get size(){return items.size}};
}
