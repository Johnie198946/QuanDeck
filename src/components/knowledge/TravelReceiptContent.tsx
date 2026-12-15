import {Icon} from '../ui/Icon';
import {receiptFlightInput,receiptFlightKey,type TravelReply} from '../../data/noteFlightReferences';
import {createContext, useContext, useMemo, type ReactNode} from 'react';
import {completeFlightOffer,embeddedFlightCards,textFlightPlans} from '../../data/flightReplyFormats';
import {FlightPriceReferences,type FlightReferenceRow} from '../../../ui/workbench/FlightPriceReferences';
import {FlightReplyPlans,flightPlansFromOffers,type ReplyPlan} from '../../../ui/workbench/FlightReplyPlans';
import {receiptFlightResults} from '../../data/receiptFlightResults';
import {legacyReceiptPlaces, readReceiptPlaces} from '../../data/maps/receiptPlaces';
import {readReceiptRoute} from '../../data/maps/confirmedRoute';
import {InlineReceiptPreview, ReceiptFlightLookup, ReceiptNote, SuppressReceiptRouteFigures} from '../results/receiptMarkdownSections';
import {receiptSearchFields} from '../../../ui/workbench/ReceiptFlightOptions';
import {ReceiptFlightCards} from '../../../ui/workbench/ReceiptFlightCards';
import {ReceiptPlacesCard} from '../../../ui/workbench/ReceiptPlacesCard';
import {ReceiptRouteCard} from '../../../ui/workbench/ReceiptRouteCard';

export const SaveReceiptFlight = createContext<((key:string, fields:Record<string,string>)=>Promise<boolean>) | undefined>(undefined);

export function TravelReceiptContent({reply, body, edited, children}:{
  reply:TravelReply; body:string; edited?:boolean; children:ReactNode;
}) {
  const note=useContext(ReceiptNote), inline=useContext(InlineReceiptPreview), lookup=useContext(ReceiptFlightLookup);
  const saveFlight=useContext(SaveReceiptFlight);
  const projection=useMemo(()=>{
    const authored=!edited && Array.isArray(reply.travelCards) ? reply.travelCards : undefined;
    const request=reply.travelRequest || reply.title;
    const flightInput=receiptFlightInput(reply,body,note?.title);
    const cards:ReactNode[]=[];
    const embedded=authored?.some(card=>card?.kind==='flights')?[]:embeddedFlightCards(body,request);
    const markdown=textFlightPlans(body);
    const itineraries:ReplyPlan[]=[];
    const references:FlightReferenceRow[]=[];
    let hasRoute=false, hasFlights=false, hasPlaces=false;
    function addFlight(input:ReturnType<typeof receiptFlightResults>,index:number) {
      if(!input)return;
      const key=receiptFlightKey(reply,index);
      const saved=inline && !edited && lookup?.('receipt-flight:'+key);
      const before=receiptSearchFields(input), after=saved && receiptSearchFields(saved);
      const sameSearch=before.from && before.to && before.date && after && ['from','to','date','end','adults','cabin','directOnly'].every(field=>before[field]===after[field]);
      const result=sameSearch && saved ? saved : input;
      const onSave=saveFlight && ((fields:Record<string,string>)=>saveFlight(key,fields));
      itineraries.push(...flightPlansFromOffers(result,itineraries.length,onSave));
      for(const item of result.references ?? []){
        references.push({...item,sourceUrl:item.sourceUrl || result.sourceUrl,queryDate:result.date,queryReturnDate:result.returnDate});
      }
      const other=result.offers.filter(row=>!completeFlightOffer(result,row));
      if(other.length || (!result.offers.length && !result.references?.length && !markdown?.plans.length)){
        cards.push(<ReceiptFlightCards key={key} result={{...result,offers:other,references:undefined}}
          inline={inline} savedQuery={Boolean(sameSearch)} onSave={onSave}/>);
      }
      hasFlights=true;
    }
    for(const [index,card] of [...(authored ?? []),...embedded].entries()){
      if(!card)continue;
      if(card.kind==='flights')
        addFlight(receiptFlightResults({...flightInput,structured:card}),index);
      if(card.kind==='places'){
        const places=readReceiptPlaces(card);
        if(places){cards.push(<ReceiptPlacesCard key={'places'+index} card={places}/>);hasPlaces=true;}
      }
      if(card.kind==='route'){
        const route=readReceiptRoute(card);
        if(route){cards.push(<ReceiptRouteCard key={'route'+index} route={route}/>);hasRoute=true;}
      }
    }
    // Text-only receipts predate structured agent replies. Recover only recognizable records.
    if(!hasFlights && !markdown?.plans.length)addFlight(receiptFlightResults({...flightInput,allowQueryOnly:!edited}),-1);
    const plans=itineraries.length?{plans:itineraries,comparisons:[],caveats:[]}:markdown;
    if(plans?.plans.length)cards.unshift(<FlightReplyPlans key={receiptFlightKey(reply,-1)} data={plans} receipt={reply} inline={inline}/>);
    if(references.length)cards.push(<FlightPriceReferences key="references" rows={references} receipt={reply}/>);
    if(!hasPlaces){
      const continuation=/^(?:请|麻烦|那)?(?:列出来|列一下|列出它们|还有哪些|其他的|还有呢|list them|what else)[！!？?。\s]*$/iu.test(request.trim());
      const places=legacyReceiptPlaces(body,continuation ? [request,reply.travelContext].filter(Boolean).join('\n') : request);
      if(places){cards.push(<ReceiptPlacesCard key="places" card={places}/>);hasPlaces=true;}
    }
    return {cards,hasRoute,foldOriginal:!hasPlaces && !hasRoute && Boolean(plans?.plans.length || references.length ||
      (hasFlights && !authored?.length && /^\s*\|.*\|\s*$/mu.test(body)))};
  },[edited,reply.id,reply.taskId,reply.projectId,reply.at,reply.title,reply.travelCards,reply.travelRequest,reply.travelContext,reply.travelRequestedAt,reply.replyTurn?.sessionId,reply.replyTurn?.roundId,note?.title,body,saveFlight,inline,lookup]);
  if(!projection.cards.length)return <>{children}</>;
  return <div className="qnr-travel-content" aria-label="旅行查询结果">
    {projection.cards}
    <SuppressReceiptRouteFigures.Provider value={projection.hasRoute}>
      {children && body.trim() && (projection.foldOriginal
        ? <details className={'qnr-original-reply'+(inline?' qnr-inline-original':'')}><summary>{inline
          ? <><Icon name="list-bullets" size={14} aria-hidden="true"/><span>查看完整文字回复</span><Icon name="chevron-down" size={14} aria-hidden="true"/></>
          : '查看完整文字回复'}</summary>{children}</details>
        : children)}
    </SuppressReceiptRouteFigures.Provider>
  </div>;
}
