import {pinnedAlias} from '../../desktop/app/travel-place-names.mjs';
import type {TripPlan} from './tripPlan';
import type {StudioPlace,TravelPhotoRef} from './travelStudio';

// A provider can add a district on a later turn. A branch name by itself,
// or proximity, is never sufficient to transfer photos, bookings or pins.
const tidy=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/[\s・]/g,'');
const region=(s:string)=>tidy(s).replace(/島/g,'岛').replace(/県/g,'县')
  .replace(/([县府都道])[^县府都道町市村]{1,8}郡/,'$1');
function addresses(s:string){
  return tidy(s).split(/[。；;:，,（）()]/).map(t=>t.replace(/^〒?\d{3}-\d{4}/,'').replace(/[‐−‑]/g,'-'));
}
// Only a suggestion to compare two sources, never permission to inherit
// another branch's pin or album. Require a common cited venue page.
export function addressCandidate(a:StudioPlace,b:StudioPlace){
  if(tidy(a.local).length<3||tidy(a.local)!==tidy(b.local)||!a.region||region(a.region)!==region(b.region))return false;
  if(!a.profile.address||!b.profile.address||sharedAddress(a,b)||sharedAlbum(a,b))return false;
  return a.sources.some(([, ,url])=>/^https:\/\/[^/]+\/[^?#/]+/i.test(url)&&b.sources.some(s=>s[2]===url));
}
// Keep source qualifications visible, but never send them to the map as
// part of a street name. A postal code alone does not identify the building.
export function streetLine(s:string){
  const first=s.split(/[。；;\n]/)[0].trim();
  return /[0-9０-９]/.test(first)&&first.length>=7&&!/待核|冲突|待确认|^〒?[\d -]+$/.test(first)?first:'';
}
export function sharedAddress(a:StudioPlace,b:StudioPlace){
  const left=a.profile.address||'',right=b.profile.address||'';
  if(!left||!right)return false;
  if(tidy(left)===tidy(right))return true;
  // Match a complete numbered address, not a substring of a house number,
  // another floor, or two tenants in an otherwise identical building.
  const parts=new Set(addresses(left).filter(s=>s.length>=9&&/\d/.test(s)));
  return addresses(right).some(s=>parts.has(s));
}
// Some tourism portals translate both the address and the URL slug. Only
// accept the same numbered article in the same section, plus the same
// credited image. Never use this for transferring coordinates or bookings.
function translatedViewpoint(a:StudioPlace,b:StudioPlace) {
  const address=a.profile.address||'',other=b.profile.address||'';
  const roman=(v:string)=>/^[\x20-\x7e]+$/.test(v)&&/[a-z]{3}/i.test(v);
  const postalOnly=(v:string)=>/^\D+\d{3}-\d{4}\s*$/.test(v);
  if(![[address,other],[other,address]].some(([en,jp])=>
    roman(en)&&postalOnly(en)&&/[県府都道].+[市区町村]/.test(jp)))return false;
  const ids=(p:StudioPlace)=>p.sources.flatMap(([, ,url])=>{
    const m=url.match(/^(https:\/\/[^/?#]+\/(?:[^/?#]+\/)*)(?:[a-z]+-[a-z0-9-]+)\/([1-9]\d+)\/?(?:[?#].*)?$/i);
    return m?[m[1]+m[2]]:[];
  });
  const left=ids(a);
  return ids(b).some(id=>left.includes(id))&&a.profile.photos.some(pic=>
    /^https:\/\//.test(pic.url)&&!!pic.page&&!!pic.credit&&
    b.profile.photos.some(p=>p.url===pic.url&&p.page===pic.page&&p.credit===pic.credit));
}
// Some Japanese venues have a romanised title in the first batch and
// Japanese script in a later one. Never identify them by proximity, a
// chain name, or a translated title alone.
function numberedSite(p:StudioPlace){
  const address=streetLine(p.profile.address||'');
  const line=addresses(address)[0];
  if(!/^[^\d]{2,}[都道府県].+[町市区村].+\d+(?:-\d+)*$/.test(line))return '';
  return line.replace(/([町市区村])大字([^\d字]{1,14})字(?=.+\d)/,'$1$2');
}
export function citedAlias(a:StudioPlace,b:StudioPlace){
  const left=a.point,right=b.point;
  if(left.personalPin||right.personalPin||a.pinLabel||b.pinLabel||
     left.placeId&&right.placeId&&left.placeId!==right.placeId||
     !a.region||region(a.region)!==region(b.region))return false;
  if(left.lat!=null&&left.lon!=null&&right.lat!=null&&right.lon!=null&&
     Math.hypot(left.lat-right.lat,left.lon-right.lon)>.002)return false;
  const site=numberedSite(a);
  if(!site||site!==numberedSite(b))return false;
  const suffix=(x:string,y:string,min:number)=>{
    const l=tidy(x),r=tidy(y);
    return Math.min(l.length,r.length)>=min&&(l.endsWith(r)||r.endsWith(l));
  };
  if(/寺院|神社/.test(a.kind)&&/寺院|神社/.test(b.kind)&&/(寺|神社)$/.test(a.name)&&
     suffix(a.name,b.name,3)&&suffix(a.local,b.local,6))
    return a.sources.some(([, ,url])=>/^https:\/\//.test(url)&&b.sources.some(s=>s[2]===url));
  // A shared municipal host is only corroboration. Require the same
  // onsen district and the establishment's romanised name in both URLs.
  const bath=(p:StudioPlace)=>/^(?:日归|日帰り|日歸)温泉$/.test(p.kind)&&
    tidy(p.name).replace(/戸/g,'户').match(/^(.{2,10}温泉).{2,}$/)?.[1];
  const district=bath(a);
  if(!district||district!==bath(b))return false;
  const municipal=(p:StudioPlace)=>p.sources.map(s=>s[2].match(/^https:\/\/((?:www\.)?(?:town|city|vill)\.[a-z0-9.-]+\.jp)\//i)?.[1]).filter(Boolean);
  const sameTown=municipal(a).some(host=>municipal(b).includes(host));
  if(!sameTown)return false;
  const slug=[a,b].map(p=>p.local.match(/\bonsen\s+([a-z]{6,})$/i)?.[1]?.toLowerCase()).find(Boolean);
  if(!slug)return false;
  return [a,b].every(p=>p.sources.some(s=>{
    try{
      const u=new URL(s[2]);
      return u.protocol==='https:'&&u.hostname.endsWith('.jp')&&
        (u.hostname+u.pathname).toLowerCase().split(/[^a-z]+/).includes(slug);
    }catch{return false}
  }));
}

// A park/overlook may be described by a neighbourhood (…大字○○地内)
// and later by a named subdistrict (…大字○○字△△). Link these albums
// only with a common non-root reference. Keep precise map pins separate.
export function sharedAlbum(a:StudioPlace,b:StudioPlace){
  if(sharedAddress(a,b)||citedAlias(a,b))return true;
  const outdoor=/(?:摄影点|摄影地|展望台|ビューポイント|观景台|观景点|公园|広場|广场|公園|景观|风景|viewpoint|lookout)/i;
  if(!outdoor.test(a.kind+' '+a.local)||!outdoor.test(b.kind+' '+b.local)||tidy(a.local).length<5||
      tidy(a.local)!==tidy(b.local)||!a.region||region(a.region)!==region(b.region))return false;
  if(a.point.lat!=null&&b.point.lat!=null&&a.point.lon!=null&&b.point.lon!=null&&
     Math.hypot(a.point.lon-b.point.lon,a.point.lat-b.point.lat)>.003)return false;
  if(translatedViewpoint(a,b))return true;
  const left=addresses(a.profile.address||'')[0],right=addresses(b.profile.address||'')[0];
  const area=left.endsWith('地内')?left:right;
  if(!/^.{2,}[県都道府].+[市町村]大字[^\d字]+地内$/.test(area))return false;
  const detailed=area===left?right:left;
  if(!detailed.startsWith(area.slice(0,-2)+'字')||/\d/.test(detailed))return false;
  return a.sources.some(([, ,url])=>/^https?:\/\/[^/]+\/[^?#/]+/.test(url)&&b.sources.some(s=>s[2]===url));
}
// An album lookup may expand a town to its full prefecture. A town
// suffix is never identity by itself. Require the very same sourced pin,
// not just two nearby photos of the same subject from different lookouts.
function expandedRegionPin(a:StudioPlace,b:StudioPlace){
  const x=a.point,y=b.point;
  if(!x.openSource||x.openSource!==y.openSource||!/^https:\/\/[^/]+\/[^/?#]+/.test(x.openSource)||
     !Number.isFinite(x.lon)||!Number.isFinite(x.lat)||x.lon!==y.lon||x.lat!==y.lat||
     x.personalPin||y.personalPin||(!x.lon&&!x.lat))return false;
  const local=tidy(a.local);
  if(local.length<4||local!==tidy(b.local)||!a.kind||tidy(a.kind)!==tidy(b.kind)||
     a.pinLabel!==b.pinLabel)return false;
  const lookout=/(?:入口|机位|摄影点|撮影地|防雪棚|展望台|观景|觀景|ビューポイント|lookout|viewpoint)/i;
  if(tidy(a.name)!==tidy(b.name)&&lookout.test(a.name+' '+b.name))return false;
  if(a.profile.address&&b.profile.address&&!sharedAddress(a,b))return false;
  const [town,full]=[region(a.region),region(b.region)].sort((l,r)=>l.length-r.length);
  return /^.{2,}[区市町村]$/.test(town)&&full.endsWith(town)&&
    /^.{1,8}[省县府都道市]$/.test(full.slice(0,-town.length));
}
export function sameVenue(a:StudioPlace,b:StudioPlace){
  if(a.key===b.key)return !a.profile.address||!b.profile.address||sharedAlbum(a,b);
  if(expandedRegionPin(a,b)||citedAlias(a,b))return true;
  if([a,b].every(p=>p.profile.catalogAt&&!p.capture&&!p.point.placeId&&!p.point.personalPin&&!p.profile.mapMarker)){
    const site=(p:StudioPlace)=>({name:p.name,region:p.region,local:p.local,kind:p.kind,source:p.point.openSource,
      x:p.point.lon??undefined,y:p.point.lat??undefined});
    if(pinnedAlias(site(a),site(b)))return true;
  }
  const title=tidy(a.local);
  return title.length>=4&&title===tidy(b.local)&&!!a.region&&region(a.region)===region(b.region)&&
    sharedAlbum(a,b);
}
// A supplemental search can refine a city into a district and translate the
// address. Collapse only an empty, unpinned suggestion. Never infer a shared
// reservation, route pin, or branch just from a common brand or hostname.
export function refinedIdea(candidates:StudioPlace[],idea:StudioPlace){
  if(idea.profile.photos.length||idea.point.lat!=null||idea.point.lon!=null||!idea.region)return;
  const name=tidy(idea.local);
  if(name.length<6||!idea.profile.address||/\d/.test(idea.profile.address))return;
  const pages=idea.sources.map(s=>s[2]).filter(url=>{
    try{
      const {protocol,pathname}=new URL(url);
      const slug=decodeURIComponent(pathname).split('/').filter(Boolean).at(-1)||'';
      return protocol==='https:'&&tidy(slug).replace(/[-_]/g,'').includes(name);
    }catch{return false}
  });
  if(!pages.length)return;
  const matches=candidates.filter(p=>{
    if(tidy(p.local)!==name||p.turn===idea.turn||!p.profile.photos.length||!p.region||
       !region(p.region).startsWith(region(idea.region))||!p.sources.some(s=>pages.includes(s[2])))return false;
    return addresses(p.profile.address||'').some(part=>part.length>=12&&part!==name&&
      !/\d/.test(part)&&tidy(idea.profile.address).includes(part));
  });
  return matches.length===1?matches[0]:undefined;
}

export function findVenue(places:StudioPlace[],place:StudioPlace){
  const exact=places.find(p=>p.key===place.key);
  if(exact&&sameVenue(exact,place))return exact;
  const scheduled=places.find(p=>p.earlierIdea?.key===place.key&&p.earlierIdea.turn===place.turn);
  if(scheduled)return scheduled;
  const matches=places.filter(p=>sameVenue(p,place));
  return matches.length===1?matches[0]:undefined;
}

// A photo subject can have a completely different name from the lookout.
// Require an explicit, bounded subject in the visit title. A mention in
// directions, notes or an alternative plan must not count as a scheduled stop.
function depicts(title:string,saved:StudioPlace){
  const text=tidy(title);
  const lead=text.match(/^(?:拍摄|拍下|拍|远眺|眺望|俯瞰)/);
  if(!lead||/(?:取消|放弃|暂缓|备选|改去|不拍|暂不|无需|待定|若|[?？])/.test(text))return false;
  const subject=text.slice(lead[0].length);
  return [saved.name,saved.local].some(alias=>{
    const key=tidy(alias);
    if(key.length<4||/(?:入口|登山口|地点|机位|出口|停车场|駐車場)$/.test(key)||!subject.startsWith(key))return false;
    return /^(?:$|[与和及、,·\/(]|(?:上行|下行)?(?:列车|火车|列車)|的?(?:雪景|夜景|晨光|日出|日落))/.test(subject.slice(key.length));
  });
}

// A saved view of a landmark and a specific camera position can refer to
// the same outing without identifying the same spot. This is a navigation
// hint only. Never borrow a pin, name, photo, ticket or booking from it.
export function relatedViewpoints(plan:TripPlan|undefined,places:StudioPlace[],saved:StudioPlace){
  const view=/(?:ビューポイント|展望台|展望所|撮影|観景|观景|摄影|机位|取景|viewpoint|overlook)/i;
  if(!plan||!saved.region)return [];
  const stem=tidy(saved.local).replace(/(?:ビューポイント|展望台|观景点|摄影点|viewpoint)$/,'');
  const namedView=view.test(saved.name+saved.kind+saved.local)&&stem.length>=4&&
    !/(?:入口|登山口|地点|机位|出口|停车场|駐車場)$/.test(stem);
  const sources=saved.sources.map(s=>s[2]).filter(url=>/^https?:\/\/[^/]+\/[^/?#]+/.test(url));
  const names=new Map(places.map(p=>[p.key,p]));
  return plan.days.flatMap(({items},day)=>items.flatMap(item=>{
    const j=item.journey;
    if(!j||j.mode!=='visit'||!j.placeKey||j.placeKey===saved.key)return [];
    const target=names.get(j.placeKey);
    if(!target||region(target.region)!==region(saved.region)||!view.test(target.kind+target.local))return [];
    if(!target.sources.some(s=>sources.includes(s[2])))return [];
    const name=tidy(target.local);
    if(!namedView||!name.startsWith(stem)){
      return depicts(item.title,saved)?[{item,day,target,label:'机位'}]:[];
    }
    const tail=name.slice(stem.length);
    const detail=tail.match(/^(?:ビューポイント|展望台|观景点|摄影点|viewpoint)?(?:[-·（(]?([a-z0-9]{1,2})(?:地点|点|机位|号)?[)）]?)?$/);
    if(!detail)return [];
    return [{item,day,target,label:detail[1]?detail[1].toUpperCase()+' 机位':'机位'}];
  }));
}

// A month is evidence of the date only. Do not infer snow from a calendar or
// from the name of a mountain, or infer a capture date from an image URL.
export function sceneHint(photo:TravelPhotoRef|undefined,intent:string){
  if(!photo||!/看雪|下雪|冰雪|拍雪|雪景|赏雪|雪国|冬季|冬天|冬日|winter|snow/i.test(intent))return '';
  const text=photo.caption||'';
  if(/积雪|積雪|雪景|雪の|雪化粧|雪中|雪地|snow/i.test(text))return '';
  const m=text.match(/(?:^|\D)(?:20\d\d\s*年\s*)?(1[0-2]|0?[1-9])\s*月/);
  if(m)return Number(m[1])+' 月参考图';
  if(/春季|夏季|秋季|紅葉|红叶|新緑|盛夏|autumn|summer|spring/i.test(text))return '其他季节参考';
  return /冬景|冬季|冬天|冬の|winter/i.test(text)?'':'雪况未核实';
}
