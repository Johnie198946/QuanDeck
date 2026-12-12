import {routeStops} from '../noteMap';
import type {GoogleNotePoint,GoogleNoteRoute} from '../noteMap';
import type {ReceiptClipSource} from '../knowledgeNotes';
import {placesFromHeadings,savedMapContent} from './receiptMapData';
import {combinedMap} from './replyMapLayers';

const heading=/^(?: {0,3}#{1,6}\s+| {0,3}\d{1,2}[.)、]\s*)/mu;
function matchingText(value:string) {
  return value.normalize('NFKC').replace(/!?\[([^\]\n]*)\]\(<?(?:https?:\/\/|attachment:)[^\n)]*\)/gu,'$1')
    .replace(/[*_`#\s]/gu,'');
}

// A selection offset is relative to rendered text. Match the public quote in its
// own receipt, and leave repeated snippets unassigned rather than guessing a heading.
function clipSection(full:string,quote:string) {
  const needle=matchingText(quote);
  if(!needle)return;
  const sections=full.split(/(?=^ {0,3}(?:#{1,6}\s+|\d{1,2}[.)、]\s*))/mu);
  const matches=sections.filter(section=>matchingText(section).includes(needle));
  if(matches.length===1 && heading.test(matches[0]))return matches[0];
}

export function clipMap(body:string,source?:ReceiptClipSource,original?:string,city?:string):GoogleNoteRoute|undefined {
  const direct=savedMapContent(body);
  const section=source && original ? clipSection(original,source.quote) : undefined;
  const places=placesFromHeadings(section || direct.text,city);
  return combinedMap(undefined,[...direct.places,...places],direct.routes);
}

export function clipMapTitle(map:GoogleNoteRoute) {
  const stops=routeStops(map);
  if(stops.length===1)return stops[0].label;
  if(map.legs?.length)return stops[0].label+' → '+stops[stops.length-1].label;
}

export function clipMapPictures(map:GoogleNoteRoute) {
  return routeStops(map).flatMap(point=>(point.receiptPhotos??[]).map(url=>({url,name:point.label})));
}

// A directions excerpt can mention a photographed landmark from another saved
// section of the same note. Reuse its image only when the reference is unambiguous.
export function routeClipPictures(text:string,sights:GoogleNotePoint[]) {
  const body=matchingText(text);
  const matches=new Map<string,GoogleNotePoint>();
  for(const sight of sights) {
    if(sight.label.length>=2 && sight.receiptPhotos?.length && body.includes(matchingText(sight.label)))matches.set(sight.label,sight);
  }
  if(matches.size!==1)return [];
  const [sight]=matches.values();
  return sight.receiptPhotos!.map(url=>({url,name:sight.label}));
}
