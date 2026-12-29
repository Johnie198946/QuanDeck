import symbols from '../../../desktop/app/travel-symbols.json';
import {travelGlyphs} from '../../../desktop/app/travel-glyphs.mjs';
import type {JourneyMode} from '../travelStudio';
import type {GoogleNoteMode,GoogleNotePoint} from '../noteMap';
import type {TripItem} from '../tripPlan';
import {placeIcon,type PlaceSymbol} from './placeSymbol';
import type { AtlasMode } from './confirmedRoute';

export const travelIcons=travelGlyphs(symbols);
export const {transportShapes}=travelIcons;
/** Only locally defined path attributes are used for SVG and HTML exports. */
export function placePathMarkup(glyph:PlaceSymbol):string{
  return travelIcons.placeShapes[glyph].map(({attrs})=>{
    const parts=Object.entries(attrs).map(([k,v])=>(k==='strokeWidth'?'stroke-width':k)+'="'+v+'"');
    return '<path '+parts.join(' ')+'/>';
  }).join('');
}
export const airplanePath=symbols.airplane;
export type TransportMode=AtlasMode|'motorcycle';

// Stations use the place symbols. Vehicles use the same artwork as the
// route atlas and the exported itinerary, even at a transfer between them.
export const modeIcon={
  rail:'ride-rail',bus:'ride-bus',ferry:'ride-ferry',transit:'transit',taxi:'taxi',
  walking:'walking',driving:'driving',cycling:'cycling',motorcycle:'motorcycle',flight:'airplane',
} as const satisfies Record<TransportMode,string>;
export type ModeIcon=(typeof modeIcon)[TransportMode];

export const journeyIcon={
  train:modeIcon.rail,bus:modeIcon.bus,car:modeIcon.driving,bike:modeIcon.cycling,walk:modeIcon.walking,
  boat:modeIcon.ferry,flight:modeIcon.flight,visit:'map-pin',
} as const satisfies Record<JourneyMode,ModeIcon|PlaceSymbol>;

export function legIcon(mode:GoogleNoteMode,vehicle?:string):ModeIcon{
  if(mode!=='transit')return mode==='bicycling'?modeIcon.cycling:modeIcon[mode];
  if(/BUS|COACH/i.test(vehicle||''))return modeIcon.bus;
  if(/FERRY|SHIP/i.test(vehicle||''))return modeIcon.ferry;
  if(/RAIL|TRAIN|TRAM|SUBWAY|METRO/i.test(vehicle||''))return modeIcon.rail;
  return modeIcon.transit;
}

export function itemIcon(item:Pick<TripItem,'journey'|'category'|'map'|'place'|'title'|'flight'>,point?:GoogleNotePoint):ModeIcon|PlaceSymbol{
  const mode=item.journey?.mode;
  if(mode&&mode!=='visit')return journeyIcon[mode];
  if(item.flight)return modeIcon.flight;
  const stop=point??item.map?.from??item.place;
  if(item.category==='stay')return 'bed';
  const leg=item.map?.legs?.[0];
  if(item.category==='transport'||(!item.category||item.category==='other')&&(leg||item.map?.to)){
    if(leg?.style)return modeIcon[travelIcons.modeFor(leg.style.vehicle)];
    if(leg)return legIcon(leg.mode,leg.transitMode);
    if(item.map?.mode)return legIcon(item.map.mode);
    const type=placeIcon(undefined,item.title);
    if(type==='bus'||type==='ferry')return modeIcon[type];
    if(type==='train')return modeIcon.rail;
    if(type==='airplane'||/航班|飞机/u.test(item.title))return modeIcon.flight;
    return modeIcon.transit;
  }
  const name=stop?.label||item.title;
  const symbol=placeIcon(stop?.kind,name);
  if(item.category==='food'&&!['bar','coffee','fork-knife'].includes(symbol))return 'fork-knife';
  return symbol==='map-pin'?placeIcon(item.category,name):symbol;
}
