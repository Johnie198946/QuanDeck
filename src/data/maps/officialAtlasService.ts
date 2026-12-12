import {atlasPlaces} from './atlasPlaces';
import type {AtlasLeg,AtlasRouteInput,AtlasStop} from './confirmedRoute';

const busTerminals=atlasPlaces.filter(p=>p.id==='eiden-kibuneguchi-bus'||p.id==='kibune-bus');
const normalize=(label:string)=>label.normalize('NFKC').toLowerCase().replace(/\s/g,'');

function busTerminal(stop:AtlasStop|undefined) {
  if(!stop)return;
  return busTerminals.find(place=>{
    if(place.lat===undefined || place.lon===undefined)return false;
    const anchors=[stop,stop.originPoint].filter(p=>p?.lat!=null && p?.lon!=null);
    if(anchors.some(p=>Math.hypot((p!.lat!-place.lat!)*111000,(p!.lon!-place.lon!)*91000)>160))return false;
    if(stop.source===place.source || stop.id===place.id)return true;
    const names=[place.label,...place.aliases,place.searchName].filter(Boolean).map(x=>normalize(x!));
    return anchors.length>0 && [stop.label,stop.searchName,stop.originPoint?.label].some(x=>x && names.includes(normalize(x)));
  });
}

/** The operator confirms this specific service and direction. It supplies neither a GPS track nor a live departure. */
export function officialAtlasService(route:AtlasRouteInput,leg:AtlasLeg):{label:string;url:string}|undefined {
  if(leg.mode!=='bus' || !/^(?:京都(?:巴士|公交|バス)|京都公交车|公交车?|巴士|bus|kyoto bus)?\s*(?:第\s*)?33\s*(?:号(?:公交车?|巴士|线)?|號(?:巴士|線)?|路(?:公交车?)?|系統)?$/iu.test(leg.label?.normalize('NFKC').trim()??''))return;
  const from=busTerminal(route.stops.find(s=>s.id===leg.from));
  const to=busTerminal(route.stops.find(s=>s.id===leg.to));
  if(!from || !to || from.id===to.id || !from.source)return;
  return {label:'京都巴士 33 路 · 官方站点时刻表',url:from.source};
}
