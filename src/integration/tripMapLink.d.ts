declare module '*/trip-map-link.mjs' {
  export type MapStop={label:string;lat?:number;lon?:number;address?:string;placeId?:string;gcj?:string;poi?:string;parentPoi?:string;parentLabel?:string;approximate?:boolean};
  export type MapMode='transit'|'walking'|'driving'|'bicycling'|'motorcycling';
  export type LineStyle={vehicle:'train'|'subway'|'tram'|'bus'|'walking'|'driving'|'cycling'|'motorcycle'|'ferry'|'transit';
    color:string;sourceColor:boolean;icon?:string};
  export function mapLineStyle(mode:string,raw?:Partial<LineStyle>):LineStyle;
  export function mapLineSymbol(style:LineStyle,symbols:Record<string,string>):HTMLDivElement;
  export type MapLink={provider:'google'|'amap';url:string}&(
    {kind:'place';place:MapStop;search?:boolean}|{kind:'route';mode?:MapMode;stops:MapStop[];policy?:string;when?:'now'}|{kind:'short'});
  export function mapLink(raw?:string):MapLink|undefined;
  export function amapPoint(raw:string,wgs?:boolean):{lat:number;lon:number;approximate?:boolean}|undefined;
}
