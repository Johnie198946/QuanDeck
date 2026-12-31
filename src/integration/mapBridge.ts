import type {GoogleNotePoint, GoogleMapsLeg, GoogleNoteFrameRequest, GoogleNoteMode, NoteDeviceLocation, PlaceGuide, PlaceSearchResult, MapAccessStatus} from '../data/noteMap';
import type {JourneyQuery, JourneyReply} from '../data/noteTimetable';

export interface AtlasArtStatus { enabled:boolean; stored?:boolean; external?:boolean }

export interface TravelLandmarkGuide {
  id:string; revision:string; feature:string; activity:string; hasImage:boolean;
  anchor?:{label:string;lat:number;lon:number;source:string};
}

/** Desktop maps, location and Settings capabilities. The web host may omit individual methods. */
export interface MapBridge {
  routeMapFrame?(view:{lat:number;lon:number;zoom:number;width:number;height:number}):Promise<string|undefined>;
  focusTripMap?():Promise<void>;
  readTripMap?(url:string):Promise<import('../data/tripMapImport').MapPreview>;
  readTripMapPhotos?(key:string):Promise<Pick<import('../data/tripPlaceCapture').PlaceClip,'images'|'origins'|'imageIssue'>>;
  atlasArtGuides?(query:{stops:{label:string;landmark?:string;activity?:string;placeId?:string;address?:string;googleName?:string;searchName?:string;lat?:number;lon?:number}[];season?:string}):Promise<(TravelLandmarkGuide|null)[]>;
  atlasArtTile?(tile:{z:number;x:number;y:number;vectorOnly?:boolean}):Promise<{vector?:string;relief?:string}>;
  atlasArtPlace?(term:string):Promise<{coordinate:[number,number];region?:string;label?:string}|null>;
  laterTrains?(request:import('../data/nextDeparture').DepartureSearch):Promise<import('../data/travelStudio').RailOffer[]>;
  itineraryRail?(pairs:[string,string,string][]):Promise<{
    points:{name:string;xy:[number,number];reference:string}[];
    tracks:(import('../data/noteMap').RailwayTrack&{k:number;labels:string[]})[];
    partial?:(import('../data/noteMap').RailSections&{k:number;labels:string[]})[];
  }|undefined>;
  railStationPoint?(label:string):Promise<{label:string;lat:number;lon:number;lines:string[]}|null>;
  atlasArtTrack?(input:{from:number[];to:number[];mode:string;service?:string}):Promise<[number,number][]>;
  atlasArtImage?(input:{kind:'landmark'|'landscape';identity:string;landmarkPlaceId?:string;travelGuide?:Pick<TravelLandmarkGuide,'id'|'revision'>;input:Record<string,unknown>;guide?:string;bundled?:string;terrain?:string;terrainOnly?:boolean;lookupOnly?:boolean}):Promise<{origin:'curated'|'terrain'|'generated'|'unconfigured'|'failed';key:string;cached?:boolean;image?:string}>;
  atlasArtStatus?():Promise<AtlasArtStatus>;
  configureAtlasArt?(key:string):Promise<AtlasArtStatus>;
  noteDeviceLocation?():Promise<NoteDeviceLocation>;
  notePlaceGuide?(place:GoogleNotePoint & {wikiOnly?:boolean;coverOnly?:boolean}):Promise<PlaceGuide>;
  openGoogleTransitPlanner?(input:{from:GoogleNotePoint;to:GoogleNotePoint;mode?:GoogleNoteMode}):Promise<void>;
  readGoogleAtlasSummary?(input:{origin:string;destination:string;originPlaceId?:string;destinationPlaceId?:string;mode:GoogleNoteMode}):Promise<{
    options:{eta:string;length?:string;via?:string;notice?:string;rides?:{mode:'bus'|'rail'|'ferry';service:string}[]}[]; places:string[]; checkedAt:string; sourceUrl:string
  }>;
  noteRouteChoices?(input:JourneyQuery):Promise<JourneyReply>;
  googleNoteMapFrame?(input:GoogleNoteFrameRequest):Promise<string>;
  searchEgoNotePlaces?(query:string):Promise<PlaceSearchResult[]>;
  googlePlaceFusion?(enabled?:boolean|'ratings'):Promise<boolean|'ratings'>;
  googleMapsStatus?(): Promise<MapAccessStatus>;
  authorizeGoogleMaps?(): Promise<MapAccessStatus>;
  saveGoogleMapsKey?(key: string): Promise<MapAccessStatus>;
  clearGoogleMapsKey?(): Promise<MapAccessStatus>;
  openGoogleMapsPilot?(legs?: GoogleMapsLeg[]): Promise<void>;
  notePlaceStatus?():Promise<Record<'google'|'amap', boolean>>;
  configureNotePlace?(provider:'google'|'amap',key:string):Promise<void>;
  searchNotePlace?(provider:'google'|'amap',query:string):Promise<(GoogleNotePoint & {url:string})[]>;
}
