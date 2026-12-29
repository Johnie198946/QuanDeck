import type {Studio,StudioPlace} from './travelStudio';
import type {TripPlan} from './tripPlan';
import {plannedVisits} from './studioSchedule';
import {placeService} from './tripBookings';
import {permittedLookup,type AtlasSearch,type VisitCard} from './tripAtlas';
import type {GuidePreview} from './tripMaterials';
import {publicImageLink} from './publicImageLink';

// This is a projection of an accepted stop, never a write into the itinerary.
// In particular, pasted personal content and user pins do not start lookups.
export function visitRequest(p:StudioPlace,studio:Studio,plan:TripPlan|undefined,online:boolean){
  if(!online||p.added||p.capture||p.pinLabel||p.point.personalPin||p.profile.catalogAt||!p.turn||
    !plannedVisits(plan,p.key).length)return;
  const owner=studio.turns.find(t=>t.id===p.turn);
  if(!owner||owner.stopped||owner.dismissed||owner.dialogue)return;
  const service=placeService(p,plan);
  if(service==='stay')return;
  const {lon,lat}=p.point;
  const request:AtlasSearch={kind:'visit',question:service==='food'?p.name:p.local||p.name,area:p.region,food:service==='food'};
  if(lon!=null&&lat!=null)request.anchor=[lon,lat];
  if(permittedLookup(request))return request;
}

export function diningPage(raw:string){
  const link=publicImageLink(raw.trim());
  if(!link||/[\r\n]/.test(raw))return;
  const url=new URL(link);
  url.hash='';
  return url.href;
}
const fold=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/[\s·･・(),._–—-]/gu,'');
// A matching page is evidence about its text, not proof of ownership. Never
// promote a menu, branch or domain based solely on untrusted page markup.
export function compareDiningPage(p:StudioPlace,page:GuidePreview,known?:VisitCard['dining']){
  if(page.multiple)return '页面列出多家门店，请换成这家分店的单独页面。';
  const venue=page.venue;
  if(venue&&![p.name,p.local].some(name=>name&&fold(name)===fold(venue.name)))
    return '页面店名与行程不一致，请核对分店。';
  const address=p.profile.address?.trim();
  if(venue?.address&&address&&fold(address)!==fold(venue.address))
    return '门店地址与地点卡不一致，请核对分店。';
  const text=[page.title,page.body,venue?.description].filter(Boolean).join('\n');
  const title=venue||[p.name,p.local].some(name=>name&&fold(name).length>=3&&fold(page.title).includes(fold(name)));
  if(!title)return '未找到完整店名，无法确定这家分店。';
  const host=known&&page.pageHost===new URL(known.site).hostname?'与已核官网同域':'官网归属待核';
  const branch=venue?.address&&address?'店名与地址相符':'店名相符，分店地址待核';
  const menu=venue?.declaresMenu?'页面标注了菜单入口':
    /菜单|菜單|餐牌|价目表|メニュー|お品書き|เมนู|\b(?:food|drink|lunch|dinner|dessert)\s+menu\b/iu.test(text)?
      '正文提到菜单':'未发现可核对的菜单';
  return [host,branch,menu].join('。')+'。';
}
