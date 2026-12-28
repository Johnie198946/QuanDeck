declare module '*/travel-query.mjs' {
  export function textKey(value?:string):string;
  export function articleAlias(url:URL):string;
  export function areaOf(value?:string):string;
  export function destinationArea(value?:string):{city:string;country:string}|undefined;
  export function freshPlace(row:{recorded:number},now?:number):boolean;
  export function routeQuery(value:string):string[]|undefined;
  export function asksForPlaces(value:string):boolean;
  export function browseQuery(value:string,scope?:string):{city:string;labels:string[];secluded:boolean;explicit:boolean}|undefined;
}
