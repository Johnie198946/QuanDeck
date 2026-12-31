import type {GoogleNotePoint,GoogleNoteRoute} from '../integration/desktop';
import type { ProjectChatTurn } from './projectChatRecords';
import type { OutputAttachment } from './types';
import {tripItemMap} from './maps/tripMapData';
import { notePlaces } from './maps/readingPlace';

export interface TripImage {
  name: string;
  url?: string;
  file?: OutputAttachment;
  storageId?: string;
  noteId?: string;
}
export const visitCategories=['transport','activity','food','stay','other'] as const;
export type VisitCategory=typeof visitCategories[number];
export interface TripItem {
  /** Kept apart from generated descriptions, tickets and opening-hour checks. */
  travelerNote?:string;
  userEdited?:true;
  /** A traveller's explicit constraint. Timetabled transport is always protected. */
  timeLocked?:boolean;
  confirmedBooking?:boolean;
  reviewTime?:boolean;
  reviewAddress?:boolean;
  journey?: import('./travelStudio').JourneyDetail;
  category?:VisitCategory;
  flight?:Record<string,string>;
  /** Only present in an unsaved editor draft. Confirmation replaces it atomically with routeAtlas. */
  routeDraft?:import('./maps/confirmedRoute').AtlasRouteInput;
  routeAtlas?:{route:import('./maps/confirmedRoute').AtlasRouteInput;artwork:import('./maps/routeAtlasTypes').AtlasArtwork};
  visitTime?:{start:string;minutes:number};
  map?:GoogleNoteRoute;
  id: string;
  title: string;
  body: string;
  images: TripImage[];
  place?: GoogleNotePoint & {lat:number; lon:number};
  sourceId?: string;
  sourceTitle?: string;
}
export function tripCardStops(item:TripItem):GoogleNotePoint[] {
  return tripItemMap(item)?.stops ?? [];
}
export function tripItemPlaces(item:TripItem):NonNullable<TripItem['place']>[] {
  const places:NonNullable<TripItem['place']>[]=[];
  const seen=new Set<string>();
  for (const place of tripCardStops(item)) {
    if (!place || typeof place.lat!=='number' || typeof place.lon!=='number' || !Number.isFinite(place.lat) || !Number.isFinite(place.lon)
      || Math.abs(place.lat)>90 || Math.abs(place.lon)>180) continue;
    const point=place.lat+','+place.lon;
    if (seen.has(point)) continue;
    seen.add(point);
    places.push({label:place.label,lat:place.lat,lon:place.lon});
  }
  return places;
}

export const MAX_TRIP_DAYS = 99;
export interface TripDay {
  allowance?:import('./dailyCosts').DailyInputs;
  advice?: {food:string; base:string; tip:string};
  id:string; title:string; items:TripItem[];
  routeCard?:import('./maps/dayRoute').DayRouteCard;
}
export interface TripSchedule {
  /** A date set by hand always wins, including an explicit removal. */
  dateSource?: 'guide' | 'cleared';
  dayCount?: number;
  startDate?: string;
  priorityIds?: string[];
  savedDayTitles?: {index:number; title:string; id:string}[];
  automaticIds: string[];
  heldIdeaIds: string[];
}
export interface TripPlan { mapLocalOnly?:true; preface?:string; schedule?:TripSchedule; hiddenSourceIds?:string[]; revision:number; title:string; ideas:TripItem[]; days:TripDay[] }
export interface TripSource { map?:GoogleNoteRoute; originalTitle?:string; id:string; title:string; text:string; images:TripImage[] }
export type TripTarget = 'ideas' | 'days' | 'replace-days' | {dayId:string};

export function newTripItem(title=''):TripItem {
  return {id:crypto.randomUUID(),title,body:'',images:[]};
}
export function newRide():TripItem{
  return {...newTripItem(),category:'transport',journey:{mode:'train',from:'',to:'',fare:'',turn:'',end:'',backup:'',basis:'plan',sources:[]}};
}
export function newTripDay(title=''):TripDay {
  return {id:crypto.randomUUID(),title,items:[]};
}
export function emptyTripPlan(title:string):TripPlan {
  return {title,revision:0,ideas:[],days:[{id:'day-1',title:'',items:[]}]};
}

export function urlImages(text:string):TripImage[] {
  const images:TripImage[]=[];
  for (const match of text.matchAll(/!\[((?:\\.|[^\]\\\n])*)\]\(\s*(?:<(https?:\/\/[^>\n]+)>|(https?:\/\/(?:[^\s()]|\([^\s()]*\))+))(?:\s+["'][^\n]*?["'])?\s*\)/giu)) {
    try {
      const address=new URL(match[2] ?? match[3]);
      if (!address.username && !address.password) images.push({name:match[1].replace(/\\(.)/g,'$1') || '图片',url:address.href});
    } catch { /* Malformed links are preserved in the original Markdown. */ }
  }
  return images;
}
function uniqueImages(images:TripImage[]) {
  const seen=new Set<string>();
  return images.filter(image=>{
    const key=image.file ? JSON.stringify([image.storageId,image.file.id]) : image.url;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
export function tripSourceFromTurn(turn:ProjectChatTurn,savedName?:string):TripSource {
  const text=turn.reply?.revision?.markdown ?? turn.reply?.text ?? '';
  const images=(turn.materials ?? []).flatMap(material=>
    material.kind!=='link' && material.file.type.startsWith('image/') ? [{name:material.file.name,file:material.file}] : []);
  return {id:turn.id,title:savedName || turn.question || '对话收藏',text,images:uniqueImages([...images,...urlImages(text)])};
}

function ordinal(raw:string):number {
  const str=raw.normalize('NFKC').replace(/两/g,'二');
  if (/^\d+$/.test(str)) return Number(str);
  const digits='零一二三四五六七八九';
  if (str.length===1 && str!=='十') return digits.indexOf(str);
  const parts=str.split('十');
  if (parts.length!==2 || parts.some(part=>part.length>1)) return 0;
  return (parts[0] ? digits.indexOf(parts[0]) : 1)*10 + (parts[1] ? digits.indexOf(parts[1]) : 0);
}
function dayHeading(line:string) {
  const value=line.trim().replace(/^(?:#{1,6}|[-*+]\s|\d+[.)、])\s*/,'').replace(/\*\*|__/g,'');
  const match=/^(?:day\s*([0-9０-９]+)|第\s*([0-9０-９一二两三四五六七八九十]+)\s*[天日])(?=$|\s|[：:|｜·—–\-（(、，])\s*[：:|｜·—–\-、，]*\s*(.*)$/i.exec(value);
  if (!match) return;
  const number=ordinal(match[1] ?? match[2]);
  if (Number.isSafeInteger(number) && number>0) return {number,title:match[3].trim()};
}
export function tripDaySections(text:string) {
  const groups:{number:number;title:string;lines:string[]}[]=[{number:0,title:'',lines:[]}];
  let fence='';
  for (const line of text.split(/\r?\n/)) {
    const delimiter=/^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (delimiter && (!fence || (delimiter[0]===fence[0] && delimiter.length>=fence.length))) fence=fence ? '' : delimiter;
    const heading=!fence && dayHeading(line);
    if (heading) groups.push({...heading,lines:[]});
    else groups[groups.length-1].lines.push(line);
  }
  return groups;
}
export function hasTripDays(text:string):boolean {
  const headings=tripDaySections(text).slice(1);
  return headings.length>0 && headings.every(group=>group.number<=MAX_TRIP_DAYS);
}

export function referencedImageIds(markdown:string):Set<string> {
  return new Set([...markdown.matchAll(/!?\[[^\]\n]*\]\(<?attachment:([\w-]+)>?\)/g)].map(match=>match[1]));
}

function sourceItem(source:TripSource,key:string,title:string,body:string,images:TripImage[]):TripItem {
  const imageIds=referencedImageIds(body);
  const linkedFiles=source.images.filter(image=>image.file && imageIds.has(image.file.id));
  const place=notePlaces(body).find(p=>p.lat!==undefined && p.lon!==undefined);
  return {id:'collected:'+JSON.stringify([source.id,key]),title,body,sourceId:source.id,sourceTitle:source.originalTitle??source.title,
    ...(source.map && body===source.text && {map:source.map}),
    images:uniqueImages([...images,...linkedFiles,...urlImages(body)]),
    ...(place && {place:{label:place.label,lat:place.lat!,lon:place.lon!}})};
}

export function tripIdeaFromSource(source:TripSource):TripItem {
  return sourceItem(source,'idea',source.title,source.text,source.images);
}

// Keep prose, tables and caveats together. A simple, independent bullet list
// can become a sequence of editable stops without inventing times or locations.
function dayItems(source:TripSource,number:number,title:string,body:string,occurrence:number) {
  const key='day:'+number+':'+occurrence;
  const lines=body.split('\n').filter(line=>line.trim());
  const bullets=lines.map(line=>/^\s*(?:[-*+]\s+|\d+[.)、]\s*)(.+)$/.exec(line)?.[1].trim());
  if (bullets.length>1 && bullets.every((line):line is string=>!!line)) {
    return bullets.map((line,i)=>{
      const label=line.replace(/^\*\*(.*?)\*\*(?:\s*[:：—-].*)?$/,'$1').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1');
      return sourceItem(source,key+':'+i,label.length<=64 ? label : title || source.title,line,[]);
    });
  }
  return [sourceItem(source,key,title || source.title,body,[])];
}

export function applyTripSource(plan:TripPlan,source:TripSource,target:TripTarget):TripPlan {
  if (!source.id || (!source.text.trim() && !source.images.length)) throw Error('这条收藏没有可以加入行程的内容。');
  const known=new Set([...plan.ideas,...plan.days.flatMap(day=>day.items)].map(item=>item.id));
  let next=plan;
  function add(item:TripItem,index?:number) {
    if (known.has(item.id)) return;
    known.add(item.id);
    if (index===undefined) next={...next,ideas:[...next.ideas,item]};
    else next={...next,days:next.days.map((day,i)=>i===index ? {...day,items:[...day.items,item]} : day)};
  }
  if (target==='ideas' || typeof target==='object') {
    const index=target==='ideas' ? undefined : plan.days.findIndex(day=>day.id===target.dayId);
    if (index===-1) throw Error('选择的日期已删除，请重新选择。');
    add(target==='ideas' ? tripIdeaFromSource(source) : sourceItem(source,target.dayId,source.title,source.text,source.images),index);
    return next;
  }
  const groups=tripDaySections(source.text);
  if (groups.some(group=>group.number>Math.max(MAX_TRIP_DAYS,plan.days.length))) throw Error('行程最多可安排 '+MAX_TRIP_DAYS+' 天。');
  if (groups.length<2) throw Error('请先选择日期，或者导入含 Day 1、Day 2 标题的行程。');
  if (target==='replace-days') {
    if (groups.slice(1).some(group=>!group.lines.join('').trim() && !group.title)) throw Error('回复里有空白日期，请补充内容后再替换。');
    const byNumber=new Map(groups.slice(1).map(group=>[group.number,group.title]));
    next={...plan,days:plan.days.map((day,index)=>{
      if (!byNumber.has(index+1)) return day;
      for (const item of day.items) known.delete(item.id);
      return {...day,title:byNumber.get(index+1) || day.title,items:[]};
    })};
  }
  const inlineURLs=new Set(urlImages(source.text).map(image=>image.url));
  const referenced=referencedImageIds(source.text);
  const files=source.images.filter(image=>image.file ? !referenced.has(image.file.id) : !inlineURLs.has(image.url));
  const intro=groups[0].lines.join('\n').trim();
  if (intro || files.length) add(sourceItem(source,'intro',source.title,intro,files));
  const occurrences=new Map<number,number>();
  for (const group of groups.slice(1)) {
    const index=group.number-1;
    if (next.days.length<=index) {
      next={...next,days:[...next.days,...Array.from({length:index+1-next.days.length},()=>newTripDay())]};
    }
    const count=occurrences.get(group.number) ?? 0;
    occurrences.set(group.number,count+1);
    const body=group.lines.join('\n').trim();
    const items=dayItems(source,group.number,group.title,body,count);
    if (items.every(item=>known.has(item.id))) continue;
    if (!next.days[index].title.trim() && group.title) {
      next={...next,days:next.days.map((day,i)=>i===index ? {...day,title:group.title} : day)};
    }
    for (const item of items) add(item,index);
  }
  return target==='replace-days' && JSON.stringify(plan.days)===JSON.stringify(next.days) && next.ideas===plan.ideas ? plan : next;
}
