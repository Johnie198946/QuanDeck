import {receiptPlacePoint,readReceiptPlaces,type ReceiptPlace} from './receiptPlaces';
import {isStayList,stayMap} from './stayInfo';
import {nearbyStays,withStayReference} from './stayReferences';
import type {ReceiptAnchor} from '../noteReceipts';
import type {NoteExpansion} from '../knowledgeNotes';

export function stayOverview(places:ReceiptPlace[],region?:string) {
  const mapRoute=stayMap(places.map(p=>receiptPlacePoint(p,region)));
  return {kind:'place' as const,staySection:'map' as const,stayList:places,mapRoute,routeOnly:true,
    presentation:'map' as const,place:mapRoute.from,readOnly:true};
}

// A fresh geographic answer replaces the prior automatic choice. A status
// update or a mark-as-read must not steal the map from a manual selection.
export function latestStays(anchors:readonly ReceiptAnchor[],answers:readonly NoteExpansion[],edits?:Readonly<Record<string,string>>){
  const rows=[...anchors.flatMap(a=>a.receipts.filter(row=>!row.silent && (row.kind==='回复'||row.kind==='成果') && edits?.[row.id]===undefined)),...answers];
  const current=rows.filter(row=>row.travelCards?.some(card=>card.kind==='route'||card.kind==='places'))
    .sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))[0];
  // In an answer with an authored itinerary leave the route selected until
  // the reader reaches or opens the property list.
  if(current?.travelCards?.some(card=>card.kind==='route'))return;
  const card=current?.travelCards?.find(card=>card.kind==='places');
  if(card?.kind!=='places')return;
  const list=readReceiptPlaces(card);
  if(!list || !isStayList(list))return;
  return list.places.map(withStayReference).concat(nearbyStays(list.places));
}