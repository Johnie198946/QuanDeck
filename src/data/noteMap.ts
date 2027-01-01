import type {TravelMode, TravelPhoto} from './travelRoute';

export interface GoogleNotePoint {
  label: string;
  /** Groups visits and disambiguates exact local references. Never a geocoding or routing target. */
  locality?:string;
  /** Other exact names of this recommendation. Do not pick a fuzzy first hit. */
  matchNames?:string[];
  address?: string;
  lat?: number;
  lon?: number;
  placeId?: string;
  kind?: string;
  /** Temporary map presentation only, omitted from saved place records. */
  priceTier?:number;
  planned?:true;
  photo?: TravelPhoto;
  photoUrl?: string;
  receiptPhotos?: string[];
  /** Independently matched public coordinate. Never derive this from a map session. */
  openSource?:string;
  /** An explicit user entry for this day's unresolved stop, never an inferred pin. */
  personalPin?:true;
  /** Matched public establishment name, address and geography in a referenced page. */
  venueRecord?:boolean;
}

/** A thumbnail is a temporary provider URL for this search, never saved in the itinerary. */
export type PlaceSearchResult = GoogleNotePoint & {
  /** Display-only editorial text. Kept in the same short-lived search cache. */
  mapSummary?: string;
  rating?:number;
  reviewCount?:number;
  url:string;
  thumbnail?:{url:string; credit:string; source:string};
};

type GoogleMapsStop = Required<Pick<GoogleNotePoint, 'label' | 'lat' | 'lon'>>;
export type GoogleMapsLeg = {from: GoogleMapsStop; to: GoogleMapsStop; departure?: string};
export type GoogleNoteMode = TravelMode;
/** An independently matched line geometry. Never a timetable or provider response. */
export type RailwayTrack={edition:'N02-25';line:string;company:string;points:[number,number][]};
export type RailSections=Omit<RailwayTrack,'points'>&{pieces:[number,number][][]};
export interface GoogleNoteLeg {
  style?:import('../../desktop/app/trip-map-link.mjs').LineStyle;
  railway?:RailwayTrack;
  /** Special segments must never become a generic ground directions request. */
  crossing?:'flight'|'ferry';
  /** For consecutive visits with no selected transport, show a route option only. */
  suggested?:true;
  from: number;
  to: number;
  mode: GoogleNoteMode;
  departure?: string;
  label?: string;
  transitMode?:'BUS'|'RAIL';
  googleOnly?:boolean;
  /** Validated paths from a saved route answer, in longitude / latitude order. */
  coordinates?:[number,number][];
}

export interface ItineraryNode {
  /** An occurrence in the physical stop list, not a new location. */
  stop:number;
  /** A regional marker may represent several days without replacing a physical stop. */
  hub?:true;
  day:number;
  label:string;
}
export interface GoogleNoteRoute {
  /** Derived at read time from TripPlan. Keep every physical leg behind the visible hubs. */
  itinerary?:{view:'day'|'overview';mapPage?:true;nodes?:ItineraryNode[];localOnly?:true;japanRail?:true;version?:string};
  /** Explicit itinerary only. Never infer connections between unrelated pins. */
  showSequence?:boolean;
  from: GoogleNotePoint;
  to?: GoogleNotePoint;
  stops?: GoogleNotePoint[];
  legs?: GoogleNoteLeg[];
  mode: GoogleNoteMode;
}

export type GoogleNoteFrameRequest = GoogleNoteRoute & (
  | {purpose?: 'map'; nativeJourneys?: boolean;atlas?:boolean}
  | {purpose:'search';textOnly?:boolean;radiusKm?:number;mapDetails?:boolean}
  | {purpose:'guide';coverOnly?:boolean}
  | {purpose: 'directions' | 'locate' | 'preview'}
);

export interface PlaceGuide {
  title:string; lat?:number; lon?:number; category?:string; address?:string; summary?:string; summarySource?:string; summaryProvider:string;
  photosUnavailable?:boolean; photos:{url:string;credit:string;source?:string;authors?:{name:string;url?:string;avatar?:string}[]}[]; items:{heading?:string;text:string;source:string;provider:string}[];
  hours?:string[]; official?:string; phone?:string; map?:string; attributions?:{name:string;url?:string}[]; access?:string; accessSource?:string; rating?:number; reviews?:number;
}
export type NoteDeviceLocation = {status:'ready';lat:number;lon:number;accuracy:number}
  | {status:'denied'|'timeout'|'unavailable'};

export interface MapAccessStatus { configured: boolean; automatic?: boolean }

/** An explicit list of legs may be empty when a canvas only contains independent places. */
export function routeStops(route: GoogleNoteRoute): GoogleNotePoint[] {
  return route.stops?.length ? route.stops : route.to ? [route.from, route.to] : [route.from];
}

export function routeLegs(route: GoogleNoteRoute): GoogleNoteLeg[] {
  if (route.legs) return route.legs;
  if (!route.to) return [];
  return routeStops(route).slice(1).map((_, index) => ({from: index, to: index + 1, mode: route.mode}));
}

export function mapNodes(route:GoogleNoteRoute):ItineraryNode[]{
  return route.itinerary?.nodes??routeStops(route).map(({label},stop)=>({stop,day:0,label}));
}
export const nodeLabel=(route:GoogleNoteRoute,node:ItineraryNode)=>
  route.itinerary?.view==='overview'?'D'+(node.day+1)+' · '+node.label:node.label;
