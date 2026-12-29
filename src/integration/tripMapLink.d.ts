declare module '*/trip-map-link.mjs' {
  export type MapStop={label:string;lat?:number;lon?:number;address?:string;placeId?:string;gcj?:string;poi?:string;approximate?:boolean};
  export type MapMode='transit'|'walking'|'driving'|'bicycling';
  export type MapLink={provider:'google'|'amap';url:string}&(
    {kind:'place';place:MapStop}|{kind:'route';mode?:MapMode;stops:MapStop[]}|{kind:'short'});
  export function mapLink(raw?:string):MapLink|undefined;
  export function amapPoint(raw:string,wgs?:boolean):{lat:number;lon:number;approximate?:boolean}|undefined;
}
