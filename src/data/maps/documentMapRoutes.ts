import {areaPoint} from './areaReference';
import { noteBlockRoutes, type NoteRouteVersion } from './noteRouteCards';
import {routeLegs, routeStops} from '../noteMap';
import {locateSelection, type NoteSelection} from '../knowledgeNotes';
import {taskResultRoutes, type ResultRoute} from '../taskResultRoutes';
import type {NoteExpansion} from '../knowledgeNotes';
import type {TravelRoute} from '../travelRoute';
import {noteInlineMapFigure,noteMarkdownSections,noteRouteFigure} from './noteMarkdownSections';
import type {GoogleNotePoint, GoogleNoteRoute} from '../noteMap';
import {itineraryKey, legacyAnswerRoutes} from './noteRoutePins';
import {bodyMapLinks, linkedPlace, parseItinerary, type ReadingLocation} from './readingPlace';

export interface DocumentMapRoute { title:string; route:GoogleNoteRoute; location?:ReadingLocation; variants?:ResultRoute[] }

export function mapForTravelRoute(route:TravelRoute):GoogleNoteRoute {
  const index=new Map(route.stops.map((stop,i)=>[stop.id,i]));
  return {from:route.stops[0], mode:'transit', stops:route.stops, legs:route.legs.map(leg=>({
    from:index.get(leg.from)!, to:index.get(leg.to)!, mode:leg.mode ?? 'transit', departure:leg.departure,label:leg.label,
  }))};
}

export function mapForLocation({place,itinerary}:ReadingLocation):GoogleNoteRoute|undefined {
  const list=itinerary?.stops?.length?itinerary.stops:place?[place]:[];
  const stops:GoogleNotePoint[]=list.map(({label,address,placeId,lat,lon,locationType,openSource,personalPin,photo})=>
    areaPoint({label,address,placeId,lat,lon,kind:locationType,openSource,personalPin,photo},true));
  if (!stops.length) return;
  const mode=itinerary?.roadTrip?'driving':'walking';
  return {from:stops[0], mode, stops, showSequence:stops.length>1, legs:stops.slice(1).map((_,i)=>({from:i,to:i+1,mode:itinerary?.stops[i].travelMode ?? mode}))};
}

function mapPoint({label,address,lat,lon,placeId,kind,photo,openSource,personalPin,venueRecord,matchNames,priceTier,planned}:GoogleNotePoint) {
  return {label,address,lat,lon,placeId,kind,photo,openSource,personalPin,venueRecord,matchNames,priceTier,planned};
}

// Ignore renderer-only metadata so selecting an equivalent stop does not reload Google Maps.
export function mapRequest(route:GoogleNoteRoute) {
  return JSON.stringify({itinerary:route.itinerary,showSequence:route.showSequence,from:mapPoint(route.from),to:route.to && mapPoint(route.to),mode:route.mode,stops:routeStops(route).map(mapPoint),
    legs:routeLegs(route).map(({from,to,mode,departure,label,transitMode,googleOnly,coordinates,railway,style,crossing,suggested})=>({from,to,mode,departure,label,transitMode,googleOnly,coordinates,railway,style,crossing,suggested}))});
}

function groupPublicRoutes(variants:ResultRoute[]):DocumentMapRoute[] {
  const groups=new Map<string,ResultRoute[]>();
  for(const route of variants) {
    const key=JSON.stringify(route.stops.map(stop=>stop.toLowerCase()));
    groups.set(key,[...(groups.get(key) ?? []),route]);
  }
  return Array.from(groups.values(), options=>{
    const {stops:labels,mode}=options[0];
    const stops=labels.map(label=>({label}));
    return {title:labels[0]+' → '+labels.at(-1), route:{from:stops[0],to:stops.at(-1),mode,stops}, variants:options};
  });
}

export function commentMapRoutes(text:string,body:string,selection?:NoteSelection):DocumentMapRoute[] {
  const sections=Array.from(noteMarkdownSections(text));
  const figures=sections.filter(section=>section.kind==='route' || section.kind==='inline-map')
    .flatMap(section=>{
      if(section.kind==='inline-map')return groupPublicRoutes(noteInlineMapFigure(section.text));
      const figure=noteRouteFigure(section.text);
      return figure ? [{title:figure.title,route:mapForTravelRoute(figure)}] : [];
    });
  if(figures.length)return figures;
  if(selection) {
    const start=locateSelection(body,selection);
    if(start!==undefined) {
      const remainder=body.slice(start+selection.quote.length);
      const separator=/\r?\n[ \t]*\r?\n/.exec(remainder);
      const following=separator && noteMarkdownSections(remainder.slice(separator.index+separator[0].length).trimStart()).next().value;
      if(following && following.kind==='inline-map') {
        const embedded=groupPublicRoutes(noteInlineMapFigure(following.text));
        if(embedded.length)return embedded;
      }
    }
  }
  const prose=sections.filter(section=>section.kind==='text').map(section=>section.text).join('\n');
  const directions=groupPublicRoutes(taskResultRoutes(prose));
  return directions.length ? directions : documentMapRoutes(text);
}

export function documentMapRoutes(body:string, answers:readonly NoteExpansion[]=[], cards?:Record<string,NoteRouteVersion>):DocumentMapRoute[] {
  // Skip Markdown section parsing for prose without a URL or code fence.
  if(!body.includes('http')&&!body.includes('```')&&!body.includes('~~~'))return [];
  const routes=new Map<string,DocumentMapRoute>();
  const legacy=answers.length && body.includes('#qd-itinerary-v1=')?legacyAnswerRoutes(answers):undefined;
  function add(title:string, route:GoogleNoteRoute, location?:ReadingLocation) {
    const key=mapRequest(route);
    if(!routes.has(key)) routes.set(key,{title,route,location});
  }
  function addFigure(json:string) {
    const figure=noteRouteFigure(json);
    if(!figure)return false;
    add(figure.title,mapForTravelRoute(figure));
    return true;
  }
  function addLinks(text:string) {
    for(const {url,label} of bodyMapLinks(text)) {
      const itinerary=parseItinerary(url);
      if(itinerary) {
        const saved=legacy?.get(itineraryKey(itinerary));
        if(saved && addFigure(saved.split('\n').slice(1,-1).join('\n'))) continue;
        const stops=itinerary.stops;
        const title=stops.length>1 ? stops[0].label+' → '+stops[stops.length-1].label : stops[0].label;
        add(title,mapForLocation({itinerary})!,{itinerary});
      } else {
        const place=linkedPlace(url,label);
        if(place) add(place.label,mapForLocation({place})!,{place});
      }
    }
  }
  for(const card of noteBlockRoutes(body,cards)) add(card.title,card.route);
  for(const section of noteMarkdownSections(body)) {
    if(section.kind==='route')addFigure(section.text);
    else if(section.kind==='inline-map') {
      for(const row of groupPublicRoutes(noteInlineMapFigure(section.text))) routes.set(mapRequest(row.route),row);
    } else if(section.kind==='text')addLinks(section.text);
  }
  return [...routes.values()];
}
