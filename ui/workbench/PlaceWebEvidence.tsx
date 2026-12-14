import {useEffect,useState} from 'react';
import {useOnline} from '../../src/components/layout/useOnline';
import type {GoogleNotePoint} from '../../src/data/noteMap';
import {desktopHost} from '../../src/integration/desktop';
import type {PlaceEvidence} from '../../src/integration/mapBridge';
import {readGoogleNoteGuide} from './map/searchGoogleNotePlaces';
import './place-guide.css';

const labels = {experience:'特色',access:'交通',hours:'开放与入住',booking:'预约与费用'};

const requests=new Map<string,{result:Promise<PlaceEvidence[]>;expires:number}>();

function loadEvidence(point:GoogleNotePoint,refresh:boolean) {
  const host=desktopHost();
  if(!host?.notePlaceResearch)return;
  const key=JSON.stringify([point.label,point.address,point.placeId,point.lat,point.lon]);
  const saved=requests.get(key);
  if(!refresh && saved && saved.expires>Date.now())return saved.result;

  const result=(async()=>{
    // Use the map to disambiguate the place and find its official website.
    const map=host.googleNoteMapFrame && await readGoogleNoteGuide(
      route=>host.googleNoteMapFrame!(route),point,AbortSignal.timeout(8000),
    ).catch(()=>undefined);
    return host.notePlaceResearch!({label:map?.title||point.label,address:map?.address||point.address,official:map?.official});
  })();
  const oldest=requests.keys().next().value;
  if(requests.size>=80 && oldest!==undefined)requests.delete(oldest);
  requests.set(key,{result,expires:Date.now()+600000});
  void result.then(items=>{
    if(!items.length && requests.get(key)?.result===result)requests.delete(key);
  },()=>{
    if(requests.get(key)?.result===result)requests.delete(key);
  });
  return result;
}

export function PlaceWebEvidence({point,compact=false}:{point:GoogleNotePoint;compact?:boolean}) {
  const online=useOnline();
  const [retry,setRetry]=useState(0);
  const [result,setResult]=useState<PlaceEvidence[]>();
  const [error,setError]=useState(false);
  const {label,address,placeId,lat,lon}=point;
  const available=!!desktopHost()?.notePlaceResearch;

  useEffect(()=>{
    if(!online || !available)return;
    let active=true;
    setResult(undefined);
    setError(false);
    void loadEvidence({label,address,placeId,lat,lon},retry>0)?.then(
      items=>{if(active)setResult(items);},
      ()=>{if(active)setError(true);},
    );
    return ()=>{active=false;};
  },[label,address,placeId,lat,lon,retry,online,available]);

  if(!available)return null;
  const message=!online?'当前离线，无法查验地点。':error?'浏览器查验暂不可用。':
    result?.length===0?'暂未核实到更多信息。':!result?'正在逐一查验地点…':'';
  return <div className="qr-place-evidence" aria-label="网页查验">
    {message && <div className="qr-place-evidence-status"><span role="status">{message}</span>
      {online && (error || result?.length===0) && <button type="button" onClick={()=>setRetry(value=>value+1)}>重试查验</button>}
    </div>}
    {!!result?.length && <>
      {!compact && <h3>网页查验</h3>}
      {result.map(item=>{
        const at=item.text.indexOf(item.highlight);
        return <div className="qr-place-evidence-fact" key={item.kind}>
          <span className="qr-place-evidence-label">{labels[item.kind]}</span>
          <span>{at<0 ? item.text : <>{item.text.slice(0,at)}<mark className="qr-place-evidence-pill" data-kind={item.kind}>{item.highlight}</mark>{item.text.slice(at+item.highlight.length)}</>}</span>
          <a href={item.url} target="_blank" rel="noreferrer" title={item.title}>来源<span className="sr-only"> {item.title}</span></a>
        </div>;
      })}
    </>}
  </div>;
}
