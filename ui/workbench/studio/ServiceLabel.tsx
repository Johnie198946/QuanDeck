import type {ServiceCheck} from '../../../src/data/tripTimetable';

export function ServiceLabel({result}:{result:ServiceCheck}){
  return <span className="qds-service-label" data-status={result.status}>
    <span>{result.label}</span>
    {result.source==='Google Maps'&&<span className="qds-google-credit" translate="no">Google Maps</span>}
    {result.url&&<a href={result.url} target="_blank" rel="noreferrer">运营方时刻表 ↗</a>}
    {result.agencies?.map((agency,i)=>agency.url?
      <a key={i} href={agency.url} target="_blank" rel="noreferrer">{agency.name}</a>:
      <span key={i}>{agency.name}</span>)}
  </span>;
}
