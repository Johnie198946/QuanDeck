import {hashText} from '../../src/data/contentHash';
import {flightSource,receiptMaterialId,type FlightChoice,type FlightReceipt} from '../../src/data/receiptFlightCollection';
import type {Snapshot} from '../../src/data/types';
import {readFlightItinerary,type SavedBound} from './flightItinerary';
import {collectProjectFlight} from './projectGuideEdits';
import {addProjectReceiptRecord} from './projectSpaceCollectionData';
import {workspaceNoteTemplate} from './projectSpaceGuideData';

export type ReceiptChoice=FlightChoice & {receipt:FlightReceipt};
const legs=(bound?:SavedBound)=>bound?.segments.map(s=>[s.from,s.to,s.number,s.departure,s.arrival]);

export function receiptChoiceId({receipt,fields,material}:ReceiptChoice){
  if(material)return receiptMaterialId(receipt,material);
  const quote=readFlightItinerary(fields);
  if(!quote || (fields.end && !quote.returning))return;
  if([quote.outbound,quote.returning].some(bound=>bound?.segments.some(s=>!s.number.trim())))return;
  const {outbound,returning,fare}=quote;
  // Quote time, response order and presentation labels can change on a retry.
  return 'flight-'+hashText(JSON.stringify([legs(outbound),legs(returning),fare?.price,fare?.currency,
    fare?.provider,fare?.priceBasis,fare?.baggage,fields.adults,fields.cabin]));
}

export async function saveReceiptChoice(snapshot:Snapshot,props:ReceiptChoice) {
  const {receipt,material,fields}=props;
  const source=flightSource(snapshot,receipt);
  const id=receiptChoiceId(props);
  if(!id)throw Error('航班信息不完整，请重新打开批注。');
  if(material)return addProjectReceiptRecord(snapshot.project,id,material.title,material.body,source);
  const turn=receipt.replyTurn;
  return collectProjectFlight(snapshot.project,id,{
    ...fields,collectionStatus:'saved',collectedAt:new Date().toISOString(),sourceReceiptId:source.receiptId,sourceTaskId:source.taskId,sourceProjectId:source.projectId,
    ...(turn && {sourceSessionId:turn.sessionId,sourceRunId:turn.runId,sourceRoundId:turn.roundId}),
  },workspaceNoteTemplate(snapshot,[],true)==='travel');
}
