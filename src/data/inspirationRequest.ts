import type {StudioPlace} from './travelStudio';
import {sceneHint} from './placeContinuity';

function missingSeason(place:StudioPlace,seed:string){
  return /摄影|观景|観景|ビューポイント|拍摄|雪|风景|户外|公园|viewpoint|outdoor/i.test(place.kind+' '+place.local)
    &&place.profile.photos.length>0&&place.profile.photos.every(p=>!!sceneHint(p,seed));
}

// The suggested keyword in the web search box is not a selection. A batch
// follows the visible scope until a person selects a place or types a query.
export function inspirationRequest(places:StudioPlace[],seed:string,favorites:string[],focus?:StudioPlace,entry?:string){
  const query=entry?.trim();
  if(!focus&&query)return {label:'帮我找实景',question:'请根据我的想法和灵感，查找符合「'+query+'」的地点和实景。'};
  const needs=places.filter(p=>p.profile.photos.length<5||missingSeason(p,seed));
  const order=(place:StudioPlace)=>(place.profile.photos.length===0?0:missingSeason(place,seed)?10:20)
    +(favorites.includes(place.key)?0:5)+Math.min(4,place.profile.photos.length);
  const scope=focus?[focus]:needs.sort((a,b)=>order(a)-order(b)).slice(0,4);
  if(!scope.length)return {label:'帮我找实景',question:'根据我的想法和收集的灵感，再查找合适的新地点和当季实景。'};
  const targets=scope.map(p=>p.region+' '+p.local+(p.profile.photos.length?'（已有 '+p.profile.photos.length+' 张'+
    (missingSeason(p,seed)?'，缺冬景':'')+'）':'（缺图）')).join('、');
  return {label:focus?'帮我找实景':'补实景 · '+scope.length+' 处',question:'只为这些地点补实景，按原名和地区更新原卡片。'+targets+
    '。请优先查当地官方相册和有明确出处的实拍，每处争取 5 至 8 张不同角度的当季照片。不要换地点、用示意图或臆测季节。'};
}
