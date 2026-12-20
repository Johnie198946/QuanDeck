declare module '*/rail-stop-name.mjs' {
  export function terminalDescription(label:string):boolean;
  export function terminalStation(label:unknown):{name:string;operator:string}|undefined;
  export function validTrainStop(label:unknown):label is string;
  export function railStationQuery(label:unknown):{key:string;plain:string;company?:RegExp}|undefined;
}
