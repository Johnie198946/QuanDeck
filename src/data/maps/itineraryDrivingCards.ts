import {routeLegs, routeStops, type GoogleNoteRoute} from '../noteMap';
import {taskResultRoutes} from '../taskResultRoutes';
import {directionsMap} from './receiptMapData';
import {sameMapPlace} from './replyMapLayers';

interface Drive {
  route:GoogleNoteRoute;
  navigationUrl?:string;
  distance?:string;
  duration?:string;
}
type Section = {text:string;drive?:Drive};

const drivingHeading = /^(?:#{1,6}\s+)?(?:\*\*)?(?:(?:驾车|自驾|开车|行车)(?:大致|参考|推荐|建议)?(?:路线|线路|路径|导航)|driving (?:route|directions))(?:\*\*)?\s*[:：]/i;
const standaloneLink = /^\s*(?:\[[^\]\n]*\]\(\s*<?(https:\/\/[^\s>]+?)>?\s*\)|<?(https:\/\/[^\s>]+)>?)\s*$/;

/** Keep the explicit paths from the note, including the original waypoint order.
 * The shared map can contain additional, independent pins and non-driving legs. */
function itemDrives(map:GoogleNoteRoute,body:string):Drive[] {
  const points=routeStops(map), legs=routeLegs(map);
  const drives:Drive[]=[];
  const covered=new Set<number>();
  function add(indexes:number[],navigationUrl?:string) {
    const stops=indexes.map(index=>points[index]);
    drives.push({route:{from:stops[0],to:stops.at(-1),stops,mode:'driving'},navigationUrl});
  }
  for(const link of taskResultRoutes(body)) {
    if(link.mode!=='driving')continue;
    const linked=routeStops(directionsMap(link));
    const indexes=linked.map(stop=>points.findIndex(point=>sameMapPlace(stop,point)));
    const path=indexes.slice(1).map((to,i)=>legs.findIndex(leg=>leg.mode==='driving' && leg.from===indexes[i] && leg.to===to));
    if(path.includes(-1))continue;
    path.forEach(index=>covered.add(index));
    add(indexes,link.source);
  }
  let run:number[]=[];
  function finish() {if(run.length)add(run);run=[];}
  legs.forEach((leg,i)=>{
    if(leg.mode!=='driving' || covered.has(i) || !points[leg.from] || !points[leg.to]) {finish();return;}
    if(leg.from!==run.at(-1))finish();
    if(!run.length)run.push(leg.from);
    run.push(leg.to);
  });
  finish();
  return drives;
}

// Match whole paragraphs only in prose. Preserve fenced examples and the surrounding Markdown intact.
function routeParagraphs(body:string) {
  const blocks:{text:string;start:number;end:number;prose:boolean}[]=[];
  let fence='';
  for(const part of body.matchAll(/[^\r\n](?:[^\n]|\n(?![ \t]*\r?\n))*/g)) {
    const text=part[0], start=part.index;
    let code=!!fence;
    for(const line of text.split('\n')) {
      const marker=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if(!marker)continue;
      code=true;
      if(!fence)fence=marker[1];
      else if(marker[1][0]===fence[0] && marker[1].length>=fence.length && !marker[2].trim())fence='';
    }
    blocks.push({text,start,end:start+text.length,prose:!code});
  }
  return blocks;
}

function estimateFromNote(body:string) {
  // A recommended visit duration in the next sentence is unrelated to the drive.
  const sentence=body.replace(/\*\*/g,'').split(/[。！？\n]/).find(s=>
    /驾车|开车|车程|行车|自驾|打车/.test(s) && /\d\s*(?:公里|千米|km)/iu.test(s));
  if(!sentence)return {};
  return {
    distance:sentence.match(/\d+(?:\.\d+)?\s*(?:公里|千米|km)/iu)?.[0],
    duration:sentence.match(/(?:\d+(?:\.\d+)?\s*小时(?:\s*\d+\s*分钟)?|\d+\s*分钟)/u)?.[0],
  };
}

/** Read-only rendering projection: never changes the saved trip text or route. */
export function itineraryDrivingSections(body:string,map?:GoogleNoteRoute):Section[] {
  const drives=map && itemDrives(map,body);
  if(!drives?.length)return body ? [{text:body}] : [];
  if(drives.length===1)Object.assign(drives[0],estimateFromNote(body));
  const blocks=routeParagraphs(body);
  const headings=blocks.filter(block=>block.prose && drivingHeading.test(block.text.trim()));
  const placed=new Map<number,{end:number;description:string;drive:Drive}>();
  const remaining=new Set(drives);
  blocks.forEach((block,i)=>{
    const match=block.prose && standaloneLink.exec(block.text);
    if(!match)return;
    const source=taskResultRoutes('',[{url:match[1] || match[2]}])[0]?.source;
    const drive=source && drives.find(candidate=>candidate.navigationUrl===source);
    if(!drive || !remaining.delete(drive))return;
    const preceding=blocks[i-1], heading=headings.includes(preceding) ? preceding : undefined;
    placed.set(heading?.start ?? block.start,{end:block.end,description:heading?.text ?? '',drive});
  });
  if(drives.length===1 && remaining.size && headings.length===1) {
    const heading=headings[0];
    placed.set(heading.start,{end:heading.end,description:heading.text,drive:drives[0]});
    remaining.delete(drives[0]);
  }
  const sections:Section[]=[];
  let offset=0;
  for(const [start,{end,description,drive}] of placed) {
    if(start>offset)sections.push({text:body.slice(offset,start)});
    sections.push({text:description,drive});
    offset=end;
  }
  if(offset<body.length)sections.push({text:body.slice(offset)});
  for(const drive of remaining)sections.push({text:'',drive});
  return sections.filter(section=>section.drive || section.text.trim());
}
