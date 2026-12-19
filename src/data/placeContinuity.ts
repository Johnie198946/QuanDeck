import type {StudioPlace,TravelPhotoRef} from './travelStudio';

// A provider can add a district on a later turn. A branch name by itself,
// or proximity, is never sufficient to transfer photos, bookings or pins.
const tidy=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/[\s・]/g,'');
const region=(s:string)=>tidy(s).replace(/島/g,'岛').replace(/県/g,'县')
  .replace(/([县府都道])[^县府都道町市村]{1,8}郡/,'$1');
function addresses(s:string){
  return tidy(s).split(/[。；;:，,（）()]/).map(t=>t.replace(/^〒?\d{3}-\d{4}/,'').replace(/[‐−‑]/g,'-'));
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
// A park/overlook may be described by a neighbourhood (…大字○○地内)
// and later by a named subdistrict (…大字○○字△△). Link these albums
// only with a common non-root reference. Keep precise map pins separate.
export function sharedAlbum(a:StudioPlace,b:StudioPlace){
  if(sharedAddress(a,b))return true;
  const outdoor=/(?:摄影点|摄影地|展望台|观景点|公园|広場|广场|公園|景观|风景|viewpoint|lookout)/i;
  if(!outdoor.test(a.kind)||!outdoor.test(b.kind)||tidy(a.local).length<5||
      tidy(a.local)!==tidy(b.local)||!a.region||region(a.region)!==region(b.region))return false;
  if(a.point.lat!=null&&b.point.lat!=null&&a.point.lon!=null&&b.point.lon!=null&&
     Math.hypot(a.point.lon-b.point.lon,a.point.lat-b.point.lat)>.003)return false;
  const left=addresses(a.profile.address||'')[0],right=addresses(b.profile.address||'')[0];
  const area=left.endsWith('地内')?left:right;
  if(!/^.{2,}[県都道府].+[市町村]大字[^\d字]+地内$/.test(area))return false;
  const detailed=area===left?right:left;
  if(!detailed.startsWith(area.slice(0,-2)+'字')||/\d/.test(detailed))return false;
  return a.sources.some(([, ,url])=>/^https?:\/\/[^/]+\/[^?#/]+/.test(url)&&b.sources.some(s=>s[2]===url));
}
export function sameVenue(a:StudioPlace,b:StudioPlace){
  if(a.key===b.key)return !a.profile.address||!b.profile.address||sharedAlbum(a,b);
  const title=tidy(a.local);
  return title.length>=4&&title===tidy(b.local)&&!!a.region&&region(a.region)===region(b.region)&&
    sharedAlbum(a,b);
}
export function findVenue(places:StudioPlace[],place:StudioPlace){
  const exact=places.find(p=>p.key===place.key);
  if(exact)return sameVenue(exact,place)?exact:undefined;
  const matches=places.filter(p=>sameVenue(p,place));
  return matches.length===1?matches[0]:undefined;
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
