import {useState} from 'react';
import {AtlasModeIcon} from './routeAtlasModes';
import {CheckFlightDialog} from './CheckFlight';
import {ReceiptFlightOptions,receiptSearchFields} from './ReceiptFlightOptions';
import {airportNames} from './flightItinerary';
import type {ReferenceSelection} from './flightReferenceSelection';
import type {ReceiptFlightResults} from '../../src/data/receiptFlightResults';

type Fields=Record<string,string>;
export function ReceiptFlightCards({result,onSave,inline=false,savedQuery=false}:{result:ReceiptFlightResults;inline?:boolean;savedQuery?:boolean;onSave?:(fields:Fields)=>Promise<boolean>}) {
  const [page,setPage]=useState<{selection?:ReferenceSelection;manual?:Fields}>();
  const route=[result.from,result.to].map(p=>p&&airportNames[p]?airportNames[p]:p).filter(Boolean).join(' → ');
  const title=result.directOnly?'直飞航班':'航班选项';
  const openManual=onSave?(fields:Fields)=>setPage({manual:fields}):undefined;
  return <section className={'qfc-ticket qfc-agent'+(inline?' qfc-inline-preview':'')} aria-label={title}>
    <header><AtlasModeIcon mode="flight" size={17}/><strong>{title}</strong>{route&&<span>{route}</span>}{result.date&&<time dateTime={result.date}>{result.date}</time>}</header>
    <ReceiptFlightOptions result={result} compact pick={inline?undefined:selection=>setPage({selection})} choose={openManual}/>
    {inline&&(savedQuery||result.checkedAt)&&<small className="qfc-saved-query">{[savedQuery?'已保存的查询':'',
      result.checkedAt?'查价于 '+new Date(result.checkedAt).toLocaleString('zh-CN'):undefined].filter(Boolean).join(' · ')}</small>}
    {!inline&&<button className="qfc-light" type="button" onClick={()=>setPage({})}>{result.offers.length>3?'查看全部 '+result.offers.length+' 个航班':'查看航班'}</button>}
    {page&&<CheckFlightDialog fields={page.manual??receiptSearchFields(result)} onSave={onSave}
      initialManual={Boolean(page.manual)} initialSelection={page.selection} reference={result} onClose={()=>setPage(undefined)}/>}
  </section>;
}
