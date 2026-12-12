declare module '*/route-art-prompts.mjs' {
  export const atlasArtVersion:string;
  export function atlasPrompt(kind:'landscape'|'landmark',input:Record<string,unknown>):string;
}
declare module '*/public-transit-shape.mjs' {
  export function publicTransitShape(from:[number,number],to:[number,number],mode:string,service?:string,geoFetch?:typeof fetch):Promise<[number,number][]>;
}
declare module '*/kyoto-rail-reference.mjs' {
  export function kyotoRailAlignment(from:[number,number],to:[number,number],service?:string):[number,number][];
}
