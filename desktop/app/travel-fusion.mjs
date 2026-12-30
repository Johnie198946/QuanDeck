import {areaOf,normalizeScope,publicAreas,samePrefecturalStop,stopName} from './travel-query.mjs';
import {venueIdentity} from './travel-place-keys.mjs';

function region(a,b){
  if(!a||!b)return false;
  if(normalizeScope(a)===normalizeScope(b))return true;
  const japan=samePrefecturalStop(a,b);
  if(japan!==undefined)return japan;
  const countries=new Set([...publicAreas(a),...publicAreas(b)].map(p=>p.country));
  return countries.size===1&&!!areaOf(a)&&areaOf(a)===areaOf(b);
}
const keys=card=>[card.name,card.local].filter(Boolean).map(stopName).filter(v=>v.length>=2);
const branch=s=>/(?:本店|分店|支店|分馆|分館|別館|别馆|分号|店$|\bbranch\b)/iu.test(s??'');
const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
function distance([x,y],[u,v]){
  return 111320*Math.hypot((x-u)*Math.cos(y*Math.PI/180),y-v);
}

export function distinctBranches(left,right){
  for(const i of [0,1]){
    const a=left[i],b=right[i];
    if(a&&b&&stopName(a)!==stopName(b)&&(branch(a)||branch(b)))return true;
  }
  return false;
}

export function samePlace(a,b){
  if(!region(a.region,b.region))return false;
  const left=keys(a),right=keys(b);
  if(!left.some(v=>right.includes(v)))return false;
  // A shared chain name or homepage can never identify a branch.
  if(distinctBranches([a.name,a.local],[b.name,b.local]))return false;
  if(a.branch&&b.branch&&stopName(a.branch)!==stopName(b.branch))return false;
  if(a.address&&b.address&&stopName(a.address)!==stopName(b.address)&&!a.data&&!b.data)return false;
  if(point(a.point)&&point(b.point))return distance(a.point,b.point)<=130;
  if((a.open||b.open)&&/餐|咖啡|美食|商店|旅馆|酒店/.test(a.kind+b.kind)&&
    !(a.address&&b.address)&&![a.name,a.local,b.name,b.local].some(branch))return false;
  return true;
}

function enrich(first,next){
  const main=first.open&&!next.open?next:first;
  const other=main===first?next:first;
  return {...other,...main,name:first.name,region:first.region,local:first.local||next.local,
    photo:main.photo||other.photo,point:main.point||other.point,pointSource:main.point?main.source:other.source,
    open:first.open||next.open,address:main.address||other.address,hours:main.hours||other.hours,
    refs:[...new Set([first.source,...first.refs??[],next.source,...next.refs??[]])],
    // Keep the public identity and source order of the first actionable card.
    source:first.source};
}

export function placeAccumulator(){
  const cards=[],seen=new Set();
  function add(incoming){
    let changed=false;
    for(const card of incoming){
      const id=card.open?card.source:venueIdentity(card);
      if(seen.has(id))continue;
      seen.add(id);
      const candidates=cards.filter(c=>!c.refs?.length&&!!c.open!==!!card.open&&samePlace(c,card));
      const prior=candidates[0];
      if(candidates.length===1&&incoming.filter(c=>samePlace(prior,c)).length===1){
        cards[cards.indexOf(prior)]=enrich(prior,card);
      }else if(cards.length<36)cards.push(card);
      else continue;
      changed=true;
    }
    return changed;
  }
  return {add,cards};
}
