import { atlasNoteMap, type AtlasRouteInput, type AtlasStop } from './confirmedRoute';
import { drivingRouteStory } from './drivingRouteStory';
import {atlasViewport,artPoint,type LonLat} from './atlasProjection';
import type {ArtGrounding} from './atlasOpenRoute';
import type {AtlasGeography} from './routeAtlasTypes';
import { flightAtlasProjection } from './routeAtlasGeography';

import type { AtlasNode } from './routeAtlasTypes';
export type { AtlasNode } from './routeAtlasTypes';

const features: Record<string, string> = {
  'hong-kong': '维多利亚港与香港天际线',
  osaka: '大阪城的天守阁与绿瓦',
  seoul: '首尔城市天际线与南山塔',
  'kansai-airport': '海上人工岛与关西机场航站楼',
  'kyoto-station': '京都站的钢构屋顶与站前京都塔',
  gion: '祇园的木格子町屋街道',
  'machiya-inn': '京都町屋风格的旅馆门庭',
  'gion-shijo': '祇园四条附近的鸭川与四条大桥',
  demachiyanagi: '出町柳附近的鸭川汇流处',
  'eizan-train': '通往京都北山的叡山电车',
  kibuneguchi: '林间谷地中的贵船口车站',
  'bus-stop': '路旁的公交站牌',
  'kibune-somen': '夏季的贵船川床与流水素面',
  'kifune-shrine': '贵船神社石阶两侧的朱红灯笼',
  'kiyomizu-autumn': '秋季红叶中的清水舞台',
  kurama: '鞍马山的山寺与林径',
  arashiyama: '岚山竹林与渡月桥',
};

export const hasLandmarkArt = (motif: string) => Object.prototype.hasOwnProperty.call(features, motif);
const categories: [RegExp, string][] = [
  [/清真寺|mosque|minaret/i, 'mosque'],
  [/城堡|古堡|castle|fortress/i, 'castle'],
  [/鸟居|鳥居|torii/i, 'torii'],
  [/瀑布|waterfall/i, 'waterfall'],
  [/竹林|bamboo/i, 'bamboo'],
  [/红叶|紅葉|枫林|maples?/i, 'maples'],
  [/沙滩|沙灘|海滩|海灘|beach/i, 'beach'],
  [/山峰|高山|雪山|mountain|summit/i, 'mountain'],
  [/机场|機場|空港|airport/i, 'airport'],
  [/酒店|饭店|旅馆|旅館|ホテル|hotel|hostel|lodging|\binn\b/i, 'hotel'],
  [/寺|神社|shrine|temple|church|mosque|大教堂/i, 'monument'],
  [/公交|巴士|バス|bus/i, 'bus'],
  [/铁路|火车|駅|车站|車站|train|rail|station/i, 'station'],
  [/餐厅|料理|餐廳|restaurant|cafe/i, 'restaurant'],
  [/公园|公園|花园|garden|park|forest|山林/i, 'park'],
  [/桥|橋|bridge/i, 'bridge'],
  [/灯塔|燈塔|瞭望塔|观景塔|塔楼|lighthouse|tower/i, 'tower'],
  [/博物馆|美术馆|宮|宫|博物館|museum|gallery|palace/i, 'monument'],
  [/港|码头|码頭|port|pier|ferry/i, 'port'],
];

const sceneryDetails: [RegExp, string][] = [
  [/竹林|竹径|bamboo grove/i, 'bamboo'],
  [/红叶|紅葉|枫林|maples?/i, 'maples'],
  [/灯笼|燈籠|灯籠|lanterns?/i, 'lanterns'],
  [/流水素[面麵]|竹槽|nagashi s[oō]men/i, 'somen'],
  [/河流|溪流|溪水|河床|川床|河岸|清溪|stream|river/i, 'stream'],
];

function nodeMotif(stop: AtlasStop, route: AtlasRouteInput, index: number) {
  if (stop.motif && hasLandmarkArt(stop.motif)) return stop.motif;
  const text = [stop.landmark, stop.label, stop.kind].filter(Boolean).join(' ');
  const category = categories.find(([pattern]) => pattern.test(text));
  if (category) return category[1];
  const mode = route.legs.find(leg => (index === 0 ? leg.from : leg.to) === stop.id)?.mode;
  return mode === 'flight' ? 'airport' : mode === 'rail' ? 'station' : mode === 'bus' ? 'bus' : 'place';
}

// Closely spaced airports still need separate pictures. Such routes use the ordered strip.
export function atlasFlightProjection(route: AtlasRouteInput) {
  if (route.stops.length > 4 || !route.legs.every(leg => leg.mode === 'flight')) return;
  const projection = flightAtlasProjection(route.stops);
  if (!projection) return;
  const positions = route.stops.map(stop => projection.point(stop.lon!,stop.lat!));
  const crowded = positions.some((p,i) => positions.slice(i+1).some(q =>
    Math.abs(p.x-q.x) < .24 && Math.abs(p.y-q.y) < .50));
  return crowded ? undefined : projection;
}

// A return to the same physical stop can reuse its painted building; a different activity has a separate guide.
export function sharedLandmarkPortraits(stops:AtlasStop[]) {
  const first=new Map<string,string>();
  return stops.map(stop=>{
    if(!stop.travelGuide?.hasImage || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lon))return;
    const key=JSON.stringify([stop.lat,stop.lon,stop.travelGuide.id,stop.travelGuide.revision]);
    const earlier=first.get(key);
    if(earlier===undefined)first.set(key,stop.id);
    return earlier;
  });
}

// Pins stay on their geographic coordinates; congested miniature portraits use short leaders.
export function layoutRouteAtlas(route: AtlasRouteInput,grounding?:ArtGrounding) {
  const count=route.stops.length;
  if(count<2)throw Error('请先确认路线的起点和终点。');
  const width=1540,height=840;
  const locations=grounding?.points??route.stops.map(s=>s.lon!==undefined&&s.lat!==undefined?[s.lon,s.lat] as LonLat:undefined);
  const tracks=grounding?.tracks??[];
  const viewport=atlasViewport([...locations.filter((p):p is LonLat=>!!p),...tracks.flatMap(t=>t.points)],width,height,route.legs.some(l=>l.mode!=='flight'));
  const geography:AtlasGeography={version:3,viewport,terrain:'unavailable',illustration:'painted',tracks:tracks.map(t=>({...t,points:t.points.map(p=>artPoint(viewport,p))}))};
  const boxes:AtlasNode['artBox'][]=[];
  const portraits=sharedLandmarkPortraits(route.stops);
  const placed=new Map<string,AtlasNode['artBox']>();
  const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n));
  const nodes:AtlasNode[]=route.stops.map((stop,index)=>{
    const point=locations[index];
    const [x,y]=point?artPoint(viewport,point):[.5,.5];
    const destination=index===count-1||['shrine','temple'].includes(stop.kind||'');
    const small=stop.kind==='station'||stop.kind==='bus-stop';
    const fraction=count<=3 ? .16 : destination ? .128 : small ? .078 : .102;
    const size=width*fraction;
    const w=size/width,h=size/height;
    const candidates=[[0,-.50],[-.72,-.46],[.72,-.46],[-1.1,0],[1.1,0],[0,.52],[-1.15,-.86],[1.15,-.86],[-1.5,.45],[1.5,.45],[-2.2,0],[2.2,0]];
    let bestScore=Infinity,artBox={x:0,y:0,width:w,height:h};
    for(const [dx,dy] of candidates) {
      const left=clamp(x+(dx-.5)*w,.012,.988-w),top=clamp(y+(dy-.50)*h,.012,.988-h);
      let score=Math.hypot(left+w/2-x,(top+h-y)*height/width);
      for(const b of boxes)score+=60*Math.max(0,Math.min(left+w,b.x+b.width)-Math.max(left,b.x))*Math.max(0,Math.min(top+h,b.y+b.height)-Math.max(top,b.y));
      if(score<bestScore){bestScore=score;artBox={x:left,y:top,width:w,height:h};}
    }
    const portraitOf=portraits[index];
    const existing=portraitOf===undefined?undefined:placed.get(portraitOf);
    if(existing)artBox=existing;
    else if(point){boxes.push(artBox);placed.set(stop.id,artBox);}
    const motif = nodeMotif(stop, route, index);
    const details = hasLandmarkArt(motif) ? [] : sceneryDetails
      .filter(([pattern])=>pattern.test(stop.landmark ?? stop.label)).map(([,name])=>name);
    const knownFeature = details.length || categories.some(([pattern])=>pattern.test(stop.landmark ?? ''));
    const illustration: AtlasNode['illustration'] = (hasLandmarkArt(motif) || stop.travelGuide?.hasImage) ? 'landmark' : knownFeature ? 'described' : 'category';
    return {
      stopId: stop.id, located:!!point, x, y, motif, illustration, details, feature: stop.landmark || features[motif], activity:stop.travelGuide?.activity,
      artBox,...(existing && {portraitOf}),
    };
  });
  if (count === 2 && route.legs[0]?.mode === 'driving' && !route.legs[0].alternatives?.length) {
    const {story} = drivingRouteStory(atlasNoteMap(route), route.instructions ?? '', [route.title,route.legs[0].label,route.instructions].filter(Boolean).join(' '));
    if (story.asset) {
      const endpoints = story.stages.filter(stage => stage.stopIndex !== undefined);
      return { width:1942, height:809, registeredPlate:story.asset, nodes:nodes.map((node,index) => {
        const {x,y}=endpoints[index].anchor;
        return {...node, x, y, illustration:'landmark' as const, artBox:{x:Math.max(0,x-.10),y:Math.max(0,y-.31),width:.20,height:.31}};
      }) };
    }
  }
  return { width, height, nodes, geography };
}
