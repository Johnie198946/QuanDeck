import {routeStops, type GoogleNotePoint, type GoogleNoteRoute} from '../noteMap';
import {mapCoordinateQuery} from './readingPlace';
import palm from './illustratedRoutes/palm-mosque.json';
import kyoto from './illustratedRoutes/umeda-kyoto.json';

type Anchor={x:number;y:number};
type StageRole='origin'|'via'|'destination';
export interface DrivingRouteStage {role:StageRole;label:string;markdown:string;anchor:Anchor;labelAnchor?:Anchor;stopIndex?:number}
export interface DrivingRouteStory {
  scene:string;
  stages:DrivingRouteStage[];
  path:Anchor[];
  caption?:string;
  asset?:string;
  estimate?:{meters:number;seconds:number};
  note?:string;
  sourceRoads?:string;
  unplacedStops?:{label:string;stopIndex:number}[];
}

const atlas=[palm,kyoto];
type Manifest=(typeof atlas)[number];
const plain=(s:string)=>s.replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/[*_`]/g,'').trim();
const key=(s:string)=>s.normalize('NFKC').toLocaleLowerCase().replace(/[\s,，.‐‑–—-]/g,'');
const grade=(index:number,last:number):StageRole=>index===0?'origin':index===last?'destination':'via';

function matchesPoint(point:GoogleNotePoint,expected:Manifest['fetched']['endpoints'][number]) {
  const coordinateName=mapCoordinateQuery(point.label);
  const position=point.lat!==undefined && point.lon!==undefined ? {lat:point.lat,lon:point.lon} : coordinateName;
  const ref=expected.geographicPoint;
  const nearby=position && Math.abs(position.lat-ref.latitude)<.008 && Math.abs(position.lon-ref.longitude)<.008;
  if(position && !nearby)return false;
  return (!!coordinateName && !!nearby) || expected.aliases.some(alias=>key(alias)===key(point.label));
}

function registeredPath(manifest:Manifest):Anchor[] {
  const coordinates=manifest.fetched.geometry.coordinates,stages=manifest.derived.roadRegistration;
  const [w,h]=manifest.derived.aspectRatio,aspect=w/h;
  const result:Anchor[]=[];
  for(let i=1;i<stages.length;i++) {
    const a=stages[i-1],b=stages[i],start=coordinates[a.geometryVertex],end=coordinates[b.geometryVertex];
    const cos=Math.cos((start[1]+end[1])*Math.PI/360);
    const dx=(end[0]-start[0])*cos,dy=start[1]-end[1],length2=dx*dx+dy*dy;
    const ax=(b.anchor.x-a.anchor.x)*aspect,ay=b.anchor.y-a.anchor.y;
    for(let j=a.geometryVertex+(i===1?0:1);j<=b.geometryVertex;j++) {
      const p=coordinates[j],px=(p[0]-start[0])*cos,py=start[1]-p[1];
      // The painting generalizes junctions. Keep fine turns within the painted road corridor
      // between surveyed art ties; the public WGS84 line stays unmodified in the manifest.
      const along=Math.min(1,Math.max(0,(px*dx+py*dy)/length2));
      const corridor=.009/Math.hypot(ax,ay);
      const across=Math.min(corridor,Math.max(-corridor,(py*dx-px*dy)/length2));
      result.push({x:a.anchor.x+(along*ax-across*ay)/aspect,y:a.anchor.y+along*ay+across*ax});
    }
  }
  return result;
}
const paths=new Map(atlas.map(manifest=>[manifest.scene,registeredPath(manifest)]));

const roadConstraints=/绕行|不走|避开|避開|免高速|不(?:上|经|經|走)(?:高速|收[费費])|不收[费費]|avoid|detour|toll[- ]free/i;
const heading=/^(?:#{1,6}\s+)?(?:\*\*)?(?:(?:驾车|自驾|开车|行车)(?:大致|参考|推荐|建议)?(?:路线|线路|路径|导航)|driving (?:route|directions))(?:\*\*)?\s*[:：]\s*/i;

function authoredSteps(description:string) {
  if(!heading.test(description.trim()))return [];
  const raw=description.trim(),prefix=raw.match(heading)![0];
  const remainder=raw.slice(prefix.length);
  const text=(prefix.startsWith('**') && !prefix.slice(2).includes('**') ? remainder.replace(/^\*\*/,'') : remainder).trim();
  const steps=text.split(/\s*(?:→|->|⇒|\n\s*(?:[-*]|\d+[.、]))\s*/).map(step=>step.trim()).filter(Boolean);
  return steps.length>=2 ? steps : [];
}

// Remove only known place/road names, then check whether the remaining words are directions.
// Any remaining proper noun or an explicit avoidance is a different itinerary.
const directionWords=/沿着|沿途|沿|出发地|出发|启程|离开|离岛|进入|入口|驶入|驶上|驶出|驶离|驶向|向|开往|行驶|前往|通往|方向|目的地|按导航|跟随导航|抵达|到达|附近|下车|停车|市区|市區|车站|主干道|公路|接入|并入|转入|途经|经|高速|出口|上|从|由|至|往|到|在|的|start|from|leave|take|head|toward|drive|via|enter|exit|follow|arrive|at|to|station|hotel/gi;

function compatible(manifest:Manifest,parts:string[],context:string) {
  const prose=plain(context).replace(/https?:\/\/\S+/gi,'');
  if(roadConstraints.test(prose))return false;
  const codes=prose.match(/\bE\s?\d{1,3}[A-Z]?\b/gi) ?? [];
  if(codes.some(code=>!manifest.matching.roadCodes.includes(key(code))))return false;
  if(parts.length===manifest.derived.stages.length && parts.every((part,i)=>
    key(plain(part))===key(plain(manifest.derived.stages[i].markdown))))return true;
  const names=[...manifest.matching.contextNames,...manifest.matching.stageTerms.flat(),...manifest.matching.roadCodes,
    ...manifest.fetched.endpoints.flatMap(endpoint=>endpoint.aliases)].map(key).sort((a,b)=>b.length-a.length);
  function unnamed(text:string) {
    let stripped=key(plain(text));
    for(const name of names)stripped=stripped.split(name).join('');
    return stripped;
  }
  if(!parts.length)return !/(?:名神|绕行|高速|公路|街道|道路|expressway|highway|motorway)/i.test(unnamed(prose));
  return parts.every(part=>unnamed(part).replace(directionWords,'').replace(/[\s\p{P}]/gu,'')==='');
}

function alignsWithArtwork(manifest:Manifest,parts:string[]) {
  return parts.length===manifest.derived.stages.length && parts.every((text,i)=>
    manifest.matching.stageTerms[i].some(term=>key(plain(text)).includes(key(term))));
}

function genericStory(stops:GoogleNotePoint[],parts:string[]):DrivingRouteStory {
  const matched=parts.map(text=>stops.findIndex(p=>key(plain(text)).includes(key(p.label))));
  const useSteps=parts.length>=2;
  const markdown=useSteps ? parts : stops.map(stop=>stop.label);
  const last=markdown.length-1;
  const stages=markdown.map((text,index)=>{
    const role=grade(index,last),mapped=useSteps ? matched[index] : index;
    const stopIndex=role==='origin' ? 0 : role==='destination' ? stops.length-1 : mapped>=0 ? mapped : undefined;
    return {role,label:plain(text),markdown:text,anchor:{x:.12+.76*index/Math.max(1,last),y:.62-.17*index/Math.max(1,last)},stopIndex};
  });
  const represented=new Set(stages.map(stage=>stage.stopIndex));
  const unplacedStops=stops.flatMap((stop,i)=>represented.has(i) ? [] : [{label:stop.label,stopIndex:i}]);
  return {scene:'schematic',stages,path:[],...(unplacedStops.length && {unplacedStops})};
}

/** Illustrations are a read-only projection. Only TripPlan stops may drive navigation or camera selection. */
export function drivingRouteStory(route:GoogleNoteRoute,description='',bodyContext='') {
  const stops=routeStops(route),parts=authoredSteps(description);
  const unlabelledDirections=description.trim() && !parts.length;
  const context=bodyContext || description;
  const manifest=stops.length===2 && !unlabelledDirections && atlas.find(candidate=>
    candidate.fetched.endpoints.every((expected,i)=>matchesPoint(stops[i],expected)) &&
    compatible(candidate,parts,context));
  let story:DrivingRouteStory;
  if(manifest) {
    const last=manifest.derived.stages.length-1;
    const geometry=manifest.fetched.geometry;
    story={scene:manifest.scene,path:paths.get(manifest.scene)!,note:'路线示意',caption:manifest.derived.caption,asset:manifest.derived.asset,
      estimate:{meters:geometry.distanceMeters,seconds:geometry.modeledDurationSeconds},
      sourceRoads:manifest.sources.find(source=>source.id==='router')?.url,
      stages:manifest.derived.stages.map((stage,i)=>({
        role:grade(i,last),label:stage.label,markdown:alignsWithArtwork(manifest,parts) ? parts[i] : stage.markdown,anchor:stage.anchor,labelAnchor:stage.labelAnchor,
        stopIndex:i===0?0:i===last?stops.length-1:undefined,
      }))};
  } else story=genericStory(stops,parts);
  const absorbed=!!parts.length && parts.every((part,i)=>story.stages[i]?.markdown===part) && story.stages.length===parts.length;
  return {story,absorbed};
}
