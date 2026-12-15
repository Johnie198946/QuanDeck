import type {ReferenceSelection} from './flightReferenceSelection';
import {FlightQuoteFooter} from './FlightQuoteFooter';
import {type ReactNode, useContext, useMemo, useState} from 'react';
import {createPortal} from 'react-dom';
import {DialogCloseButton} from '../../src/components/ui/ModalDialog';
import {Icon} from '../../src/components/ui/Icon';
import type {FlightSegment} from '../../src/integration/desktop';
import {AtlasModeIcon} from './routeAtlasModes';
import {FlightSearch, matchesSearch} from './FlightSearch';
import {AgentAnswerMarkdown} from './AgentAnswerMarkdown';
import {ReceiptFlightOptions,receiptSearchFields} from './ReceiptFlightOptions';
import {fareText, flightCabins, readFlightItinerary, savedFlightFields, type SavedBound, type ItinerarySnapshot} from './flightItinerary';
import {readAgentFlightCard, type ReceiptFlightResults} from '../../src/data/receiptFlightResults';
import {ReceiptFlightLookup} from '../../src/components/results/receiptMarkdownSections';
import {SavedFlightTicket} from './SavedFlightTicket';
import {FlightWorkspace} from './FlightWorkspace';
import {FlightDatesDialog} from './FlightSearchForm';
import './check-flight.css';

type Fields=Record<string,string>;
const dateTime=(value?:string)=>(value||'').replace(' ','T').slice(0,16);
const blank=(from='',to='',departure='',arrival='',airline='',number=''):FlightSegment=>({from,to,airline,number,departure:dateTime(departure),arrival:dateTime(arrival)});

export function storedSearchResults(fields:Fields):ReceiptFlightResults|undefined {
  if(!fields.flightReference)return;
  try {
    const card=readAgentFlightCard(JSON.parse(fields.flightReference));
    if(!card?.date)return;
    const result={...card,directOnly:card.directOnly===true};
    const airports=receiptSearchFields(result);
    if(airports.from && airports.to && matchesSearch(fields,{
      from:airports.from,to:airports.to,date:card.date,returnDate:card.returnDate,adults:card.adults,cabin:card.cabin,
    }))return result;
  } catch { /* An older or incomplete snapshot can still be searched again. */ }
}

function FlightCheckEntry({fields,routeName,onEdit}:{fields:Fields;routeName:string;onEdit?:(seed?:Fields)=>void}) {
  const [date,setDate]=useState(fields.date?.slice(0,10)||''),[end,setEnd]=useState(fields.end?.slice(0,10)||'');
  const [adults,setAdults]=useState(fields.adults||'1'),[calendar,setCalendar]=useState<'depart'|'return'>();
  const dateField=(label:string,text:string,side:'depart'|'return')=>onEdit?
    <button type="button" aria-label={label+' '+text} aria-haspopup="dialog" onClick={()=>setCalendar(side)}><small>{label}</small><b>{text}</b></button>:
    <div><small>{label}</small><b>{text}</b></div>;
  return <section className="qfc-ticket qfc-check qfs-entry" aria-label="查航班">
    <header><AtlasModeIcon mode="flight" size={17}/><strong>{routeName||'航班'}</strong></header>
    <div className="qfs-entry-fields">
      {dateField('出发日期',date||'选择日期','depart')}{dateField('返程日期',end||(onEdit?'添加返程':'单程'),'return')}
      {onEdit?<label><small>旅客</small><select aria-label="旅客人数" value={adults} onChange={e=>setAdults(e.target.value)}>{Array.from({length:9},(_,i)=><option value={i+1} key={i}>{i+1} 位成人</option>)}</select></label>:
        <div><small>旅客</small><b>{adults} 位成人</b></div>}
    </div>
    {onEdit&&<button type="button" className="qfs-primary" onClick={()=>onEdit({date,end,adults})}>查航班</button>}
    {calendar&&<FlightDatesDialog date={date} returnDate={end} round={!!end||calendar==='return'} pickReturn={calendar==='return'} close={()=>setCalendar(undefined)}
      apply={range=>{setDate(range.date);setEnd(range.returnDate);setCalendar(undefined);}}/>}
  </section>;
}

export function FlightItineraryCard({fields,onEdit,actions}:{fields:Fields;actions?:ReactNode;onEdit?:(seed?:Fields)=>void}) {
  const itinerary=readFlightItinerary(fields);
  const stored=useMemo(()=>storedSearchResults(fields),[fields]);
  const routeName=[fields.from||fields.fromCity,fields.to||fields.toCity].filter(Boolean).join(' → ');
  const demo=fields.source==='示例票价';
  if(!itinerary&&fields.departure&&fields.arrival&&fields.from&&fields.to){
    const segment=blank(fields.from,fields.to,fields.departure,fields.arrival,fields.airline,fields.title);
    return <SavedFlightTicket outbound={{segments:[segment]}} legacy demo={demo} fromCity={fields.fromCity} toCity={fields.toCity} onEdit={onEdit}>
      {fields.end&&<div className="qfc-archive-date">回程日期 · {fields.end.slice(0,10)}</div>}
      {fields.price&&<div className="qfc-fare-line"><span>{fields.source||'保存的报价'}</span><strong>{fields.currency} {fields.price}</strong></div>}
    </SavedFlightTicket>;
  }
  if(!itinerary && (stored || fields.flightAnswer)) {
    const direct=fields.directOnly==='true';
    const result=stored && direct?{...stored,directOnly:true,offers:stored.offers.filter(o=>o.stops===0&&!o.via)}:stored;
    const query=[fields.date,fields.end?'返程 '+fields.end:'单程',(fields.adults||1)+' 位成人',flightCabins[(Number(fields.cabin)||1)-1]].join(' · ');
    return <section className="qfc-ticket qfc-check qfc-agent qfc-saved-search" aria-label="查航班">
      <header><AtlasModeIcon mode="flight" size={17}/><strong>{direct?'直飞航班':'航班选项'}</strong><span>{routeName}</span></header>
      <span className="qfc-saved-query">{query}</span>
      {fields.flightAnswer&&<AgentAnswerMarkdown className="qfc-answer" text={fields.flightAnswer}/>}
      {result&&<ReceiptFlightOptions result={result}/>}
      {onEdit&&<button type="button" className="qfc-light" onClick={()=>onEdit()}>查航班</button>}
    </section>;
  }
  if(!itinerary)return <FlightCheckEntry key={[fields.date,fields.end,fields.adults,fields.from,fields.to].join('|')} fields={fields} routeName={routeName} onEdit={onEdit}/>;
  return <SavedFlightTicket outbound={itinerary.outbound} returning={itinerary.returning} direction={fields.direction} demo={demo} onEdit={onEdit}
    legFares={itinerary.quote?.legFares} uncertainStops={!!itinerary.quote && !itinerary.quote.direct}>
    {itinerary.quote?<FlightQuoteFooter quote={itinerary.quote} fare={itinerary.fare} fields={fields}>{actions}</FlightQuoteFooter>
      :itinerary.fare&&<div className="qfc-fare-line"><span>{itinerary.fare.provider} · {itinerary.fare.name||'所选票价'} · {fields.adults||1} 位旅客{itinerary.fare.priceBasis?' · '+itinerary.fare.priceBasis:''}</span><strong>{fareText(itinerary.fare.price,itinerary.fare.currency)}</strong>
      {itinerary.fare.sourceUrl&&<a href={itinerary.fare.sourceUrl} target="_blank" rel="noreferrer">查看报价来源 ↗</a>}</div>}
  </SavedFlightTicket>;
}

function ManualBound({heading,value,change}:{heading:string;value:FlightSegment[];change:(value:FlightSegment[])=>void}) {
  function field(index:number,key:keyof FlightSegment,title:string,type='text'){
    return <label>{title}<input type={type} required={key!=='airline'&&key!=='number'} value={value[index][key]}
      maxLength={key==='from'||key==='to'?3:120} pattern={key==='from'||key==='to'?'[A-Za-z]{3}':undefined}
      onChange={e=>change(value.map((leg,i)=>i===index?{...leg,[key]:key==='from'||key==='to'?e.target.value.toUpperCase():e.target.value}:leg))}/></label>;
  }
  return <fieldset className="qfc-manual-group"><legend>{heading}</legend>
    {value.map((_,i)=><div className="qfc-manual-leg" key={i}>
      {value.length>1&&<div className="qfc-leg-heading"><strong>航段 {i+1}</strong><button type="button" className="qfc-icon" aria-label={'移除'+heading+'航段 '+(i+1)} onClick={()=>change(value.filter((_,n)=>i!==n))}><Icon name="trash" size={15}/></button></div>}
      {field(i,'from','出发机场')}{field(i,'to','到达机场')}
      {field(i,'departure','起飞时间','datetime-local')}{field(i,'arrival','抵达时间','datetime-local')}
      {field(i,'airline','航空公司')}{field(i,'number','航班号')}
    </div>)}
    <button type="button" className="qfc-light" onClick={()=>change([...value,blank(value[value.length-1].to)])}><Icon name="plus" size={14}/>添加航段</button>
  </fieldset>;
}

function ManualFlight({fields,save,busy}:{fields:Fields;save:(f:Fields)=>Promise<void>;busy:boolean}){
  const previous=readFlightItinerary(fields);
  const init=(bound:SavedBound|undefined,first:FlightSegment)=>bound?.segments.map(s=>({...s,departure:dateTime(s.departure),arrival:dateTime(s.arrival)}))||[first];
  const [out,setOut]=useState(()=>init(previous?.outbound,blank(fields.from,fields.to,fields.departure,fields.arrival,fields.airline,fields.title)));
  const [back,setBack]=useState<FlightSegment[]>(()=>previous?.returning?init(previous.returning,blank()):[]);
  const [error,setError]=useState('');
  function validate(legs:FlightSegment[]){
    for(const [i,leg] of legs.entries()){
      if(leg.from===leg.to)return '同一航段的出发和到达机场必须不同。';
      if(i>0 && (leg.from!==legs[i-1].to || leg.departure<legs[i-1].arrival))return '请核对转机机场和当地起飞时间。';
    }
    return '';
  }
  async function submit(e:React.FormEvent){
    e.preventDefault();
    const issue=validate(out)||validate(back);
    if(issue){setError(issue);return;}
    const normalize=(legs:FlightSegment[]):SavedBound=>({segments:legs.map(s=>({...s,airline:s.airline.trim(),number:s.number.trim().toUpperCase()}))});
    const snapshot:ItinerarySnapshot={version:1,outbound:normalize(out),...(back.length?{returning:normalize(back)}:{})};
    const identity=(bound?:SavedBound)=>JSON.stringify(bound?.segments.map(s=>[s.from,s.to,dateTime(s.departure),dateTime(s.arrival),s.airline.trim(),s.number.trim().toUpperCase()]));
    if(previous&&identity(previous.outbound)===identity(snapshot.outbound)&&identity(previous.returning)===identity(snapshot.returning)){
      await save(savedFlightFields(previous,fields));
    }else{
      await save(savedFlightFields(snapshot,{...fields,source:'自行核对',details:'',flightAnswer:'',flightReference:''}));
    }
  }
  return <form className="qfc-manual" onSubmit={submit}><p>时间按各机场当地时间填写。</p>
    <ManualBound heading="去程" value={out} change={setOut}/>
    {back.length>0&&<ManualBound heading="回程" value={back} change={setBack}/>}
    <footer><button type="button" className="qfc-light" onClick={()=>setBack(back.length?[]:[blank(out[out.length-1].to,out[0].from)])}>{back.length?'移除回程':'添加回程'}</button>
      <button disabled={busy} className="qfc-primary" type="submit">{busy?'正在保存…':'加入行程'}</button></footer>
    {error&&<p role="alert">{error}</p>}
  </form>;
}

export function CheckFlightDialog({fields,onSave,onClose,reference,sourceBlockId,initialManual=false,initialSelection}:{fields:Fields;onSave?:(f:Fields)=>Promise<boolean>;onClose:()=>void;reference?:ReceiptFlightResults;sourceBlockId?:string;initialManual?:boolean;initialSelection?:ReferenceSelection}){
  const [manual,setManual]=useState(initialManual),[saving,setSaving]=useState(false),[error,setError]=useState('');
  const [manualSeed,setManualSeed]=useState(fields);
  const [reviewHeader,setReviewHeader]=useState<HTMLDivElement|null>(null);
  const lookupReference=useContext(ReceiptFlightLookup);
  const savedReference=useMemo(()=>{
    return storedSearchResults(fields) || (sourceBlockId && lookupReference ? lookupReference(sourceBlockId) : undefined);
  },[fields,lookupReference,sourceBlockId]);
  async function save(next:Fields){
    if(saving||!onSave)return;
    setSaving(true);setError('');
    try{if(await onSave({...fields,...next})){onClose();}else{setError('保存未完成，请重试。');}}
    catch{setError('航班未能保存，请重试。');}finally{setSaving(false);}
  }
  return createPortal(<FlightWorkspace busy={saving} onClose={onClose}>
    <header className="qfc-dialog-head"><DialogCloseButton label="关闭航班窗口" className="qfc-icon" onClick={onClose} disabled={saving}/><AtlasModeIcon mode="flight" size={20}/><strong>航班</strong>
      <div className="qfc-review-header" ref={setReviewHeader}/>
      {onSave&&<button type="button" className="qfc-manual-toggle" disabled={saving} onClick={()=>{setManualSeed(fields);setManual(!manual);setError('');}}>{manual?'返回找航班':'录入已确认航班'}</button>}</header>
    {manual&&<ManualFlight fields={manualSeed} busy={saving} save={save}/>}
    <div hidden={manual} inert={saving||manual}>
      <FlightSearch fields={fields} reviewHeader={reviewHeader} initialSelection={initialSelection} save={onSave?save:undefined} reference={reference||savedReference}
        chooseReference={onSave?next=>{setManualSeed(next);setManual(true);setError('');}:undefined}/>
    </div>
    {error&&<p role="alert" className="qfc-error">{error}</p>}
  </FlightWorkspace>,document.body);
}
