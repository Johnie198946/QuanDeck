import {TravelCardSource,TravelCardLibrary} from '../../../ui/workbench/TravelCardActions';
import {CompactStayList} from '../../../ui/workbench/StayExplorer';
import {resultExcerpt} from '../../data/resultPresentation';
import {isStayList} from '../../data/maps/stayInfo';
import {Icon} from '../ui/Icon';
import {receiptFlightInput,receiptFlightKey,type TravelReply} from '../../data/noteFlightReferences';
import {createContext, useContext, useMemo, type ReactNode} from 'react';
import {combineReplyPlans,orderTimetable,completeFlightOffer,embeddedFlightCards,textFlightPlans,timetableGroups} from '../../data/flightReplyFormats';
import {FlightPriceReferences,type FlightReferenceRow} from '../../../ui/workbench/FlightPriceReferences';
import {FlightReplyPlans,flightPlansFromOffers,type ReplyPlan} from '../../../ui/workbench/FlightReplyPlans';
import {receiptFlightResults} from '../../data/receiptFlightResults';
import {legacyReceiptPlaces, readReceiptPlaces} from '../../data/maps/receiptPlaces';
import {hasDirections,readReceiptRoute} from '../../data/maps/confirmedRoute';
import {InlineReceiptPreview, ReceiptFlightLookup, ReceiptNote, SuppressReceiptRouteFigures} from '../results/receiptMarkdownSections';
import {receiptSearchFields} from '../../../ui/workbench/ReceiptFlightOptions';
import {ReceiptFlightCards} from '../../../ui/workbench/ReceiptFlightCards';
import {ReceiptPlacesCard} from '../../../ui/workbench/ReceiptPlacesCard';
import {ReceiptRouteCard} from '../../../ui/workbench/ReceiptRouteCard';

export const SaveReceiptFlight = createContext<((key:string, fields:Record<string,string>)=>Promise<boolean>) | undefined>(undefined);

function flightIdentity(number:string,departure?:string){
  return number.replace(/[ -]/g,'').toUpperCase()+'|'+(departure?.slice(-5)??'');
}

export function TravelReceiptContent({reply, body, edited, answerFirst, children}:{
  reply:TravelReply; body:string; edited?:boolean; answerFirst?:boolean; children:ReactNode;
}) {
  const note=useContext(ReceiptNote), inline=useContext(InlineReceiptPreview), lookup=useContext(ReceiptFlightLookup);
  const compact=useContext(CompactStayList);
  const saveFlight=useContext(SaveReceiptFlight);
  const projection=useMemo(()=>{
    const authored=!edited && Array.isArray(reply.travelCards) ? reply.travelCards : undefined;
    const foldMaps=compact && authored?.some(card=>card.kind==='places' && isStayList(card));
    const request=reply.travelRequest || reply.title;
    const flightInput=receiptFlightInput(reply,body,note?.title);
    const cards:ReactNode[]=[];
    const directions:ReactNode[]=[];
    const embedded=embeddedFlightCards(body,request);
    const queries=[...(authored??[]),...embedded].filter(card=>card?.kind==='flights');
    const dates=queries.flatMap(card=>[card.date,card.returnDate].filter((date):date is string=>!!date));
    const returnDates=new Set(queries.flatMap(card=>card.returnDate?[card.returnDate]:[]));
    const routes=queries.flatMap(card=>(card.offers??[]).flatMap(offer=>{
      if(!card.returnDate)return [];
      const from=offer.returnSegments?.[0].from ?? offer.segments?.at(-1)?.to;
      const to=offer.returnSegments?.at(-1)?.to ?? offer.segments?.[0].from;
      return from && to?[{from,to,date:card.returnDate}]:[];
    }));
    const markdown=textFlightPlans(body,dates,routes);
    const itineraries:ReplyPlan[]=[];
    const references:FlightReferenceRow[]=[];
    const knownFlights=new Set<string>();
    const hasTable=/^\s*\|.*\|\s*$/mu.test(body);
    let hasRoute=false, hasFlights=false, hasFlightRows=false, hasPlaces=false, hasStays=false;
    function addFlight(input:ReturnType<typeof receiptFlightResults>,index:number) {
      if(!input)return;
      const key=receiptFlightKey(reply,index);
      const saved=inline && !edited && lookup?.('receipt-flight:'+key);
      const before=receiptSearchFields(input), after=saved && receiptSearchFields(saved);
      const sameSearch=before.from && before.to && before.date && after && ['from','to','date','end','adults','cabin','directOnly'].every(field=>before[field]===after[field]);
      const response=sameSearch && saved ? saved : input;
      const onSave=saveFlight && ((fields:Record<string,string>)=>saveFlight(key,fields));
      for(const [groupIndex,result] of timetableGroups(response).entries()){
        for(const item of result.references ?? []){
          references.push({...item,sourceUrl:item.sourceUrl || response.sourceUrl,queryDate:response.date,queryReturnDate:response.returnDate});
        }
        hasFlightRows ||= result.offers.length>0;
        for(const offer of result.offers){
          if(offer.flightNumber)knownFlights.add(flightIdentity(offer.flightNumber,offer.departure));
        }
        itineraries.push(...flightPlansFromOffers(result,itineraries.length,onSave));
        const other=result.offers.filter(row=>!completeFlightOffer(result,row));
        if(other.length || (!result.offers.length && !result.references?.length && !markdown?.plans.length)){
          cards.push(<ReceiptFlightCards key={key+':'+groupIndex} result={{...result,offers:other,references:undefined}}
            receipt={reply} inline={inline} savedQuery={Boolean(sameSearch)} onSave={onSave}/>);
        }
      }
      hasFlights=true;
    }
    for(const [index,card] of [...(authored ?? []),...embedded].entries()){
      if(!card)continue;
      if(card.kind==='flights')
        addFlight(receiptFlightResults({...flightInput,structured:card}),index);
      if(card.kind==='places'){
        const places=readReceiptPlaces(card);
        if(places){hasStays ||= isStayList(places);cards.push(<ReceiptPlacesCard key={'places'+index} card={places}/>);hasPlaces=true;}
      }
      if(card.kind==='route'){
        const route=readReceiptRoute(card);
        if(route){
          const element=<ReceiptRouteCard key={'route'+index} route={route}/>;
          if(foldMaps)cards.push(<details className="qs-stay-route-fold" key={'route'+index}>
            <summary>{route.title||'查看路线'}</summary>{element}</details>);
          else (hasDirections(route)?directions:cards).push(element);
          hasRoute=true;
        }
      }
    }
    // A reply can contain a partial card (even just calendar prices) AND a timetable.
    // Keep the original card as the authority for a repeated itinerary.
    if(!markdown?.plans.length){
      // An unparsed table may be the only usable answer. Keep the original
      // visible instead of substituting an empty search card for the table.
      const text=receiptFlightResults({...flightInput,allowQueryOnly:!edited && !hasFlights && !hasPlaces && !hasRoute && !hasTable});
      if(!hasFlights)addFlight(text,-1);
      else if(text?.offers.length){
        const extra=text.offers.filter(o=>o.flightNumber && !knownFlights.has(flightIdentity(o.flightNumber,o.departure)));
        if(extra.length)addFlight({...text,offers:extra,references:undefined},-1);
      }
    }
    const plans=itineraries.length
      ? {...(markdown??{comparisons:[],caveats:[]}),plans:combineReplyPlans(itineraries,markdown?.plans)}
      : markdown;
    if(plans?.plans.length){
      const inbound=orderTimetable(plans.plans,returnDates);
      cards.unshift(<FlightReplyPlans inbound={inbound} key={receiptFlightKey(reply,-1)} data={plans} receipt={reply} inline={inline}/>);
    }
    if(references.length)cards.push(<FlightPriceReferences key="references" rows={references} receipt={reply}/>);
    if(!hasPlaces){
      const continuation=/^(?:请|麻烦|那)?(?:列出来|列一下|列出它们|还有哪些|其他的|还有呢|list them|what else)[！!？?。\s]*$/iu.test(request.trim());
      const places=legacyReceiptPlaces(body,continuation ? [request,reply.travelContext].filter(Boolean).join('\n') : request);
      if(places){hasStays ||= isStayList(places);cards.push(<ReceiptPlacesCard key="places" card={places}/>);hasPlaces=true;}
    }
    return {cards,directions,hasRoute,hasStays,foldOriginal:hasStays && !hasRoute && body.trim().length>260 || !hasPlaces && !hasRoute && Boolean(plans?.plans.length || references.length ||
      (hasFlightRows && !authored?.length && hasTable))};
  },[compact,edited,reply.id,reply.taskId,reply.projectId,reply.at,reply.title,reply.travelCards,reply.travelRequest,reply.travelContext,reply.travelRequestedAt,reply.replyTurn?.sessionId,reply.replyTurn?.roundId,note?.title,body,saveFlight,inline,lookup]);
  if(!projection.cards.length && !projection.directions.length){
    const content=<TravelCardSource reply={reply}>{children}</TravelCardSource>;
    return !note&&reply.projectId&&/maps|路线|地图/iu.test(body)?<TravelCardLibrary>{content}</TravelCardLibrary>:content;
  }
  // Keep text and tab order together. Flight comparisons already put the
  // offers first and expose the original prose through their disclosure.
  const prose=<SuppressReceiptRouteFigures.Provider value={projection.hasRoute}>
      {children && body.trim() && (projection.foldOriginal
        ? <details className={'qnr-original-reply'+(inline?' qnr-inline-original':'')}><summary>{inline
          ? <><Icon name="list-bullets" size={14} aria-hidden="true"/><span>查看完整文字回复</span><Icon name="chevron-down" size={14} aria-hidden="true"/></>
          : '查看完整文字回复'}</summary>{children}</details>
        : children)}
    </SuppressReceiptRouteFigures.Provider>;
  const lead=(answerFirst||!projection.hasStays) && !projection.foldOriginal;
  const content=<TravelCardSource reply={reply}><div className="qnr-travel-content" data-travel-reply={reply.id} aria-label="旅行查询结果"
    data-experience-note={answerFirst ? note?.id : undefined} data-experience-answer={answerFirst ? reply.id : undefined}>
    {projection.directions}
    {lead && prose}
    {projection.hasStays && projection.foldOriginal && children && <p className="qs-stay-lead">{resultExcerpt(body.split(/\n\s*\n/u)[0],135)}</p>}
    {projection.cards}
    {!lead && prose}
  </div></TravelCardSource>;
  return !note&&reply.projectId?<TravelCardLibrary>{content}</TravelCardLibrary>:content;
}
