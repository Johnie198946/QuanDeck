declare module '*/travel-place-names.mjs' {
  export function createNameIndex(load:()=>string[][]):{namedIntent:(question:string)=>boolean};
  export function nameIdentity(name:string,region?:string):string;
  type PublicStop={name:string;local:string;kind:string;region:string;source?:string;x?:number;y?:number};
  export function pinnedAlias(a:PublicStop,b:PublicStop):boolean;
  export function foldedName(name:string):string;
}
declare module '*/travel-sources.mjs' {
  export function additionalPlaceTopics(question:string):string[];
  export function photoPolicy(question:string):boolean;
  export function placeSources(question?:string):{
    cloud:boolean;open:boolean;google:boolean;web:boolean;localOnly:boolean;explicit:boolean;wantsGoogle:boolean;
  };
}
declare module '*/travel-query.mjs' {
  export function textKey(value?:string):string;
  export function articleAlias(url:URL):string;
  export function areaOf(value?:string):string;
  export function destinationArea(value?:string):{city:string;country:string}|undefined;
  export function freshPlace(row:{recorded:number},now?:number):boolean;
  export function routeQuery(value:string):string[]|undefined;
  export function alongRouteIdeas(value:string):boolean;
  export function withoutRouteFeedback(value:string):string;
  export function routeWaypoints(value:string):string;
  export function publicAreas(value:string):{city:string;country:string}[];
  export function samePrefecturalStop(left:string,right:string):boolean|undefined;
  export function stopName(value:string):string;
  export function asksForPlaces(value:string):boolean;
  export function browseQuery(value:string,scope?:string):{city:string;labels:string[];secluded:boolean;explicit:boolean}|undefined;
}
