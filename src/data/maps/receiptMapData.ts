import {withStayReference} from './stayReferences';
import {isStayList} from './stayInfo';
import {routeWaypoint} from './routeWaypoints';
import type {NoteExpansion} from '../knowledgeNotes';
import type {ReceiptAnchor} from '../noteReceipts';
import {markdownFileReferences} from '../projectFilePath';
import {receiptNarrative} from '../receiptNarrative';
import {taskResultRoutes, type ResultRoute} from '../taskResultRoutes';
import type {GoogleNotePoint, GoogleNoteRoute} from '../noteMap';
import {noteInlineMapFigure, noteMarkdownSections, noteRouteFigure} from './noteMarkdownSections';
import {bodyMapLinks, linkedPlace, mapCoordinateQuery, parseItinerary} from './readingPlace';
import {legacyReceiptPlaces,receiptPlacePoint} from './receiptPlaces';
import {atlasNoteMap} from './confirmedRoute';
import {mapForLocation, mapForTravelRoute, mapRequest} from './documentMapRoutes';

export function directionsMap({stops:labels,mode,source}: ResultRoute):GoogleNoteRoute {
  const params=new URL(source).searchParams;
  const ids=[params.get('origin_place_id'),...(params.get('waypoint_place_ids')?.split('|') ?? []),params.get('destination_place_id')];
  const stops=labels.map((label,i)=>{
    const id=i===labels.length-1 ? ids.at(-1) : i===0 || ids.length===labels.length ? ids[i] : undefined;
    return routeWaypoint({label,...mapCoordinateQuery(label),...(id && /^[\w-]{1,256}$/.test(id) && {placeId:id})});
  });
  return {from:stops[0],to:stops[stops.length-1],mode,stops,
    legs:stops.slice(1).map((_,i)=>({from:i,to:i+1,mode}))};
}

const travelSubject=/推荐去|建议去|值得去|去哪|餐厅|美食|咖啡|住宿|酒店|旅[馆館]|hotel|ryokan|景点|地标|地点|旅行|旅游|景区|行程|攻略|游玩|好玩|观光|参观|游览|attractions?|landmarks?|sightseeing|itinerary|places to visit/i;
const namedVenue=/(?:博物馆|美术馆|纪念馆|展览馆|清真寺|大教堂|寺庙|神社|宫殿|总统府|卢浮宫|遗址|城堡|海滩|沙滩|公园|广场|花园|乐园|世界|大厦|市场|酒店|码头|车站|机场|瀑布|古镇|古城|山|湖|岛|宫|寺|桥|塔)$|\b(?:museum|mosque|palace|beach|park|garden|cathedral|temple|gallery|castle|plaza|square|hotel|market|shrine|falls|island|station|tower|bridge)\b/i;

// Older replies often paired a named sight in a heading with a photo but no map link.
// An excursion description alone has no verifiable point to plot.
export function placesFromHeadings(text:string, context?:string):GoogleNotePoint[] {
  const sections=text.split(/(?=^[ \t]*(?:#{1,6}\s+|\d{1,2}[.)、]\s*))/m);
  return sections.flatMap(section=>{
    const end=section.indexOf('\n');
    if(!/^ *(?:#{1,6}\s+|\d{1,2}[.)、]\s*)/.test(section))return [];
    const label=(end<0 ? section : section.slice(0,end)).trim().replace(/^#{1,6}\s+/, '').replace(/^[*_\s]+/,'')
      .replace(/^\d{1,2}[.)、]\s*/,'').split(/[｜|]/,1)[0].replace(/[*_]+/g,'').trim();
    if(label.length<2 || label.length>100 || /[\[\]<>：＋+]|:\s/.test(label))return [];
    const refs=markdownFileReferences(section.slice(Math.max(0,end)));
    const photos=refs.filter(ref=>ref.image).flatMap(ref=>{
      try {
        const url=new URL(ref.address);
        return url.protocol==='https:' && !url.username && !url.password && !url.searchParams.has('key') ? [url.href] : [];
      } catch {return [];}
    });
    const venue=label.match(namedVenue);
    const named=venue && venue[0].length<label.length;
    const captionNamesPlace=refs.some(ref=>ref.image && ref.label.toLowerCase().includes(label.toLowerCase()));
    if(!named && !captionNamesPlace)return [];
    if(/(?:之旅|一日游|半日游|体验|注意事项|行程安排|itinerary|excursion|tour)$/i.test(label))return [];
    // A translated map link for this heading can have a different display name.
    // Use the provider ID only on a link explicitly naming the sight or its map.
    const siteIds=new Set(refs.filter(ref=>!ref.image && (ref.label===label ||
      /^(?:在\s*)?(?:Google\s*(?:地图|Maps)|地图(?:位置)?)(?:\s*查看)?$/i.test(ref.label)))
      .map(ref=>linkedPlace(ref.address)?.placeId).filter((id):id is string=>!!id));
    const [placeId]=siteIds.size===1 ? siteIds : [];
    return [{label,...(placeId && {placeId}),...(photos.length && {receiptPhotos:[...new Set(photos)]}),
      ...(context && !label.includes(context) && {address:label+' '+context})}];
  });
}

// Saved receipt excerpts reuse exactly the map references present in their Markdown.
export function savedMapContent(body:string,links:readonly {url:string;label?:string}[]=[]) {
  const routes:GoogleNoteRoute[]=[];
  const places:GoogleNotePoint[]=[];
  const prose:string[]=[];
  for(const section of noteMarkdownSections(body)) {
    if(section.kind==='route'){
      const figure=noteRouteFigure(section.text);
      if(figure)routes.push(mapForTravelRoute(figure));
    } else if(section.kind==='inline-map'){
      for(const route of noteInlineMapFigure(section.text))routes.push(directionsMap(route));
    } else if(section.kind==='text')prose.push(section.text);
  }
  const text=prose.join('\n');
  for(const route of taskResultRoutes(text,links))routes.push(directionsMap(route));
  for(const {url,label} of [...bodyMapLinks(text),...links]) {
    const place=linkedPlace(url);
    if(!place)continue;
    const itinerary=parseItinerary(url);
    if(itinerary){routes.push(mapForLocation({itinerary})!);continue;}
    const target=new URL(url);
    if(target.pathname.startsWith('/maps/dir') || target.searchParams.has('daddr'))continue;
    const term=target.searchParams.get('query') || target.searchParams.get('q');
    const placePath=target.pathname.match(/^\/maps\/place\/([^/]+)/)?.[1];
    let pathName='';
    if(placePath)try {pathName=decodeURIComponent(placePath.replace(/\+/g,' '));} catch {continue;}
    if(!term && !pathName && !place.placeId && place.lat===undefined)continue;
    const display=term && place.lat===undefined ? term : pathName || label || place.label;
    places.push({...place,label:display});
  }
  return {text,places,routes};
}

// A single Google directions link often flattens a mixed bus + walk
// answer into one mode. Keep the richer route tied to this reply only.
export function receiptLinkRoute(reply:ReceiptAnchor['receipts'][number]|undefined,link:ResultRoute) {
  const routes=reply?.travelCards?.flatMap(card=>card.kind==='route' && card.provider!=='amap'?[card]:[])??[];
  const exact=routes.find(card=>card.sourceUrl===link.source);
  if(exact)return atlasNoteMap(exact);
  if(reply && routes.length===1 && taskResultRoutes(reply.text,reply.entry?.record.links??[]).length===1)
    return atlasNoteMap(routes[0]);
  return {...directionsMap(link),showSequence:true};
}

export function receiptMapData(anchors:readonly ReceiptAnchor[], context?:string, edits?:Readonly<Record<string,string>>,answers:readonly NoteExpansion[]=[]) {
  const points=new Map<string,GoogleNotePoint>();
  const routes=new Map<string,GoogleNoteRoute>();
  const handled=new Set<string>();
  const addPoint=(point:GoogleNotePoint)=>{
    const key=(point.placeId || [point.label,point.lat,point.lon,point.address].join('|')).toLocaleLowerCase();
    const previous=points.get(key);
    if(!previous)points.set(key,point);
    else if(point.receiptPhotos?.length)points.set(key,{...previous,...point,
      receiptPhotos:[...new Set([...(previous.receiptPhotos ?? []),...point.receiptPhotos])]});
  };
  const addRoute=(route:GoogleNoteRoute)=>{
    if(route.legs?.length || route.to)routes.set(mapRequest(route),route);
    else for(const point of route.stops ?? [route.from])addPoint(point);
  };
  for(const answer of answers){
    if(answer.sourceIdeaId)continue;
    for(const card of answer.travelCards??[]){
      if(card.kind==='places')for(const p of card.places)addPoint(receiptPlacePoint(withStayReference(p),context));
      if(card.kind==='route'&&card.provider!=='amap')addRoute(atlasNoteMap(card));
    }
    if(!answer.travelCards?.some(c=>c.kind==='places')&&travelSubject.test(answer.question))
      for(const p of legacyReceiptPlaces(answer.answer,answer.question)?.places??[])addPoint(receiptPlacePoint(p,context));
  }
  for(const anchor of anchors)for(const row of anchor.receipts) {
    if(handled.has(row.id) || row.silent || (row.kind!=='回复' && row.kind!=='成果'))continue;
    handled.add(row.id);
    const body=edits?.[row.id] ?? receiptNarrative(row.text).body;
    const cards=edits?.[row.id]===undefined?row.travelCards:undefined;
    for(const card of cards??[]) {
      if(card.kind==='places'){
        const stays=isStayList(card);
        for(const p of card.places)addPoint(stays?{...receiptPlacePoint(withStayReference(p),context),kind:'hotel'}:receiptPlacePoint(p,context));
      }
      // AMap uses a different coordinate system. Its saved directions are drawn in the receipt itself.
      if(card.kind==='route' && card.provider!=='amap')addRoute(atlasNoteMap(card));
    }
    const links=row.entry?.record.links ?? [];
    const {text,places,routes:linkedRoutes}=savedMapContent(body,links);
    const authored=cards?.filter(c=>c.kind==='route' && c.provider!=='amap')??[];
    const publicLinks=taskResultRoutes(text,links);
    if(!(authored.length===1 && publicLinks.length===1 && linkedRoutes.length===1)){
      for(const route of linkedRoutes)addRoute(route);
    }
    for(const point of places)addPoint(point);
    if(!cards?.some(c=>c.kind==='places') && travelSubject.test([anchor.quote,row.title,text.split('\n',1)[0]].join(' '))) {
      const headings=placesFromHeadings(text,context);
      for(const point of headings)addPoint(point);
      const named=new Set([...headings,...places].map(place=>place.label.toLocaleLowerCase()));
      for(const p of legacyReceiptPlaces(text,anchor.quote+' '+row.title)?.places??[]) {
        if(!named.has(p.name.toLocaleLowerCase()))addPoint(receiptPlacePoint(withStayReference(p),context));
      }
    }
  }
  return {places:[...points.values()],routes:[...routes.values()]};
}
