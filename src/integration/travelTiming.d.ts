declare module '*/travel-route-policy.mjs' {
  export function travelHub(stop:string):string|undefined;
  export function routeAudit(days:{events:string[][]}[]):import('../data/travelStudio').TravelIssue[];
}
declare module '*/travel-timing.mjs' {
  export const travelPace:string;
  export function durationRole(before:string,after:string):'part'|'minimum'|'duration';
  export function checkInHour(area:string):number;
  export function airportArrival(title:string):boolean;
  export function metroTransfer(title:string):boolean;
  export function importantDeparture(mode?:string,title?:string,detail?:string,fixed?:boolean,before?:{mode?:string;title?:string}):boolean;
  export function departureWindow(before:{mode?:string;credit?:number;title?:string}|undefined,after:{mode?:string;title?:string;detail?:string;fixed?:boolean}):
    {minimum:number;goal:number;important:boolean;credit:number};
  type Timing=import('../data/tripAtlas').VenueTiming;
  type Session={visit?:Timing['visit'];access?:Timing['access'];scope?:string;closed:boolean;unresolved:boolean;undated:boolean;
    notice?:Timing['notice'];hours?:import('../data/tripAtlas').GateHours;departures?:string[]};
  export type TimingKind='road'|'visit'|'meal'|'hotel'|'wait';
  export type TimedStop={id:string;title:string;mode?:string;category?:string;at?:string;length?:number;detail?:string;
    place?:string;name?:string;country?:string;timing?:Timing;pending?:boolean;margin?:number;goal?:number;reference?:boolean;viaService?:boolean};
  export type TimeBlock={id:string;title:string;kind:TimingKind;start:number;end:number};
  export type TimingAlert={code:string;level:'late'|'tight'|'missing'|'note';id:string;text:string;delta?:number;from?:string;path?:ReferenceTrip};
  export type TimingResult={blocks:TimeBlock[];alerts:TimingAlert[];minutes:Record<TimingKind|'gap',number>;
    first:number;end:number;missingTimes:number;unlinked:number;reference:number;buffers:number};
  export type ReferenceTrip={minutes:number;legs:NonNullable<Timing['access']>;timed:boolean;stops:string[];text:string};
  type Endpoint=Pick<TimedStop,'name'|'timing'|'country'>;
  export function referenceTrip(from:Endpoint,to:Endpoint,now?:number):ReferenceTrip|undefined;
  export function durationText(minutes:number):string;
  export function stopKind(mode:string|undefined,category:string|undefined,title:string):TimingKind;
  export function serviceDeadline(kind:TimingKind,text:string):number|undefined;
  export function dayTiming(stops:TimedStop[],date?:string,now?:number,prior?:TimedStop):TimingResult;
  export function currentTiming(timing?:Timing,now?:number):Timing|undefined;
  export function timeRefs(timing?:Timing):string[];
  export function timingOn(timing?:Timing,date?:string,now?:number):Session|undefined;
  export function timeHints(timing?:Timing,date?:string,now?:number):string[];
  export function fitsWindow(info:Session|undefined,start:number,length:number):boolean;
}
