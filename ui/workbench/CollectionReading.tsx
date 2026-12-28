import {collectionCopy} from '../../src/data/collectionCopy';
import {CollectionProse} from './CollectionProse';
import {useState} from 'react';
import {collectionSections,collectionTopic} from '../../src/data/collectionReading';
import type {ProjectCollectionItem} from './projectSpaceCollectionData';
import {ReceiptPlacesCard} from './ReceiptPlacesCard';
import {DirectionsCard} from './DirectionsCard';
import {AgentAnswerMarkdown} from './AgentAnswerMarkdown';
import {receiptFlightResults} from '../../src/data/receiptFlightResults';
import {ReceiptFlightCards} from './ReceiptFlightCards';
import {CollectionTextPreview} from './CollectionTextPreview';
import {FlightItineraryCard} from './CheckFlight';
import {SavedDirectionsMap} from './TaskResultRouteMap';
import landscape from '../../src/assets/route-landscapes/kansai-kyoto-gion.webp';
import bus from '../../src/assets/route-landmarks/bus-stop.webp';
import airport from '../../src/assets/route-landmarks/kansai-airport.webp';
import osaka from '../../src/assets/route-landmarks/osaka.webp';
import './collection-reading.css';

function Timetable({rows,body}:{rows:string[][];body:string}){
  const [selected,select]=useState(0);
  return <section className="qcr-times" aria-label="发车时段">
    <div>{rows.map(([label],i)=><button type="button" aria-pressed={selected===i} key={i} onClick={()=>select(i)}>{label}</button>)}</div>
    <ul aria-live="polite">{(rows[selected]??rows[0])[1].split(/[、，,]\s*/).map((value,i)=><li key={i}>{value}</li>)}</ul>
    <details><summary>完整时刻表</summary><AgentAnswerMarkdown text={body}/></details>
  </section>;
}

function SavedCards({item}:{item:ProjectCollectionItem}){
  return <>{item.answerSnapshot?.cards?.map((card,i)=>{
    if(card.kind==='route')return <DirectionsCard key={i} route={card}/>;
    if(card.kind==='places')return <ReceiptPlacesCard key={i} card={card}/>;
    const result=receiptFlightResults({body:'',structured:card,createdAt:item.at});
    return result && <ReceiptFlightCards key={i} result={result} inline/>;
  })}</>;
}

export function collectionLabel(item:ProjectCollectionItem){
  return item.flight?'航班':collectionCopy(item).stays?'住宿':item.answerSnapshot?.cards?.some(c=>c.kind==='route')?'路线':collectionTopic(item.text)||item.noteTitle||'其他收藏';
}

function OsakaSketch({minutes}:{minutes?:string}){
  return <figure className="qcr-sketch">
    <svg viewBox="0 0 440 330" aria-label="关西机场至难波站点示意" role="img">
      <image href={landscape} width="720" height="480" x="-20" y="-74"/>
      <path d="M81 182 Q183 270 337 173" stroke="white" fill="none" strokeWidth="6"/>
      <path d="M81 182 Q183 270 337 173" stroke="black" fill="none" strokeWidth="3" strokeDasharray="6 5"/>
      {[81,337].map((x,i)=><g key={x} transform={'translate('+x+' '+(i?173:182)+')'}>
        <circle r="6" stroke="white" strokeWidth="2"/><rect x="-60" y="-50" width="120" height="35" rx="17" fill="white"/>
        <text y="-27" textAnchor="middle">{i?'难波 OCAT':'关西机场'}</text>
      </g>)}
    </svg>
    {minutes && <strong>{minutes}</strong>}<figcaption>站点示意 · 非导航路线</figcaption>
  </figure>;
}

export function CollectionReading({item,body=item.text,related=[],choose}:{item:ProjectCollectionItem;body?:string;related?:ProjectCollectionItem[];choose?:(item:ProjectCollectionItem)=>void}){
  if(item.flight)return <FlightItineraryCard fields={item.flight}/>;
  const cards=item.answerSnapshot?.cards;
  if(item.recordId?.startsWith('map-')&&cards?.length)return <div className="qcr"><SavedCards item={item}/></div>;
  const copy=body===item.text ? collectionCopy(item) : undefined;
  if(copy?.rows || copy?.paragraphs)return <CollectionProse copy={copy} original={body}/>;
  const rich=item.answerSnapshot || /\|[ :]*-{2,}/.test(body);
  if(!rich)return <CollectionTextPreview text={body} quote={!!item.quoteId} title={item.title} point={item.tripMap?.from}/>;
  const sketch=!cards?.some(c=>c.kind==='route') && /关西(?:国际)?机场\s*(?:→|至|到)\s*难波\s*OCAT/i.test(body);
  const lead=body.replace(/\*\*/g,'').split(/(?:运营商时刻表|发车时段|出发时段|大阪站|梅田)/)[0].slice(0,260);
  const facts=[['乘车点',lead.match(/(?:T[12]\s*)?(?:乘车点[：:]\s*)?\d+\s*号站台/)?.[0]?.replace(/乘车点[：:]\s*/,'')],
    ['车程',lead.match(/车程\s*(约?\s*\d+\s*分钟)/)?.[1]],['成人单程',lead.match(/成人(?:普通)?单程\s*([\d,]+\s*日元)/)?.[1]]];
  const display=body.replace(/^#{1,6}\s+([^\n]+)\n/, (line,heading:string)=>heading.trim()===item.title.trim()?'':line);
  const nearby=related.filter(row=>row.noteId===item.noteId && /关西(?:国际)?机场|难波\s*OCAT/i.test(row.text)).slice(0,3);
  return <div className="qcr">
    <div className="qcr-layout" data-map={sketch||!!cards?.length}>
      <div>{sketch && <dl>{facts.map(([key,value])=>value && <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>}
        {collectionSections(display).map(({body:part,departures},i)=>departures?<Timetable key={i} rows={departures} body={part}/>:<AgentAnswerMarkdown key={i} text={part}/>)}
        {!cards?.some(c=>c.kind==='route') && <SavedDirectionsMap text={body}/>}
      </div>
      <div>{sketch && <OsakaSketch minutes={facts[1][1]}/>}<SavedCards item={item}/>
        {sketch && choose && nearby.length>1 && <div className="qcr-near">{nearby.map(row=><button key={row.id} type="button" aria-pressed={row.id===item.id} onClick={()=>choose(row)}>
          <img alt="" src={collectionLabel(row)==='时刻表'?bus:collectionLabel(row)==='乘车指南'?airport:osaka}/>{collectionLabel(row)}<b>{row.title}</b></button>)}</div>}
      </div>
    </div>
  </div>;
}
