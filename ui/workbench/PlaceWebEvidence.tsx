import {useContext,useState} from 'react';
import {ReceiptNote} from '../../src/components/results/receiptMarkdownSections';
import {useOnline} from '../../src/components/layout/useOnline';
import type {GoogleNotePoint} from '../../src/data/noteMap';
import {desktopHost} from '../../src/integration/desktop';
import {readPlaceCheck,combinePlaceCheck,placeCheckKey,updateTravelSnapshots,type PlaceCheck} from '../../src/data/noteTravelSnapshots';
import './place-guide.css';

const labels = {experience:'特色',access:'交通',hours:'开放与入住',booking:'预约与费用'};

const requests=new Map<string,Promise<{check:PlaceCheck;saved:boolean}>>();

function loadEvidence(noteId:string|undefined,point:GoogleNotePoint,previous?:PlaceCheck) {
  const key=placeCheckKey(point);
  const identity=JSON.stringify([noteId,key]);
  const existing=requests.get(identity);
  if(existing)return existing;
  const work=(async()=>{
    let facts:ReturnType<typeof readPlaceCheck>;
    try {
      if(noteId) {
        const {label:name,address,placeId,lat,lon}=point;
        const reply=await desktopHost()?.expandKnowledge?.({
          noteId,notePurpose:'place-check',requestId:crypto.randomUUID(),
          question:'查验这个地点的特色、交通、开放或入住安排、预约与费用，并保留对应来源。',
          selection:{quote:JSON.stringify({name,address,placeId,lat,lon}),offset:0},
        });
        facts=reply && readPlaceCheck(name,reply.answer);
      }
    } catch { /* Keep the prior evidence even if this attempt failed. */ }
    let check=combinePlaceCheck(previous,facts);
    if(noteId){
      try {
        await updateTravelSnapshots(noteId,snapshots=>{
          const places=snapshots.places??={};
          check=places[key]=combinePlaceCheck(places[key],facts);
        });
      } catch {return {check,saved:false};}
    }
    return {check,saved:true};
  })().finally(()=>requests.delete(identity));
  requests.set(identity,work);
  return work;
}

export function PlaceWebEvidence({point,compact=false}:{point:GoogleNotePoint;compact?:boolean}) {
  const note=useContext(ReceiptNote);
  const key=placeCheckKey(point);
  return <Evidence key={JSON.stringify([note?.id,key])} point={point} compact={compact} noteId={note?.id}
    stored={note?.travelSnapshots?.places?.[key]}/>;
}

function Evidence({point,compact,noteId,stored}:{
  point:GoogleNotePoint;compact:boolean;noteId?:string;stored?:PlaceCheck;
}) {
  const online=useOnline();
  const [pending,setPending]=useState(false);
  const [latest,setLatest]=useState<{check:PlaceCheck;saved:boolean}>();
  const check=latest && (!stored || latest.check.checkedAt>=stored.checkedAt) ? latest.check : stored;
  const result=check?.facts;
  const available=!!noteId && !!desktopHost()?.expandKnowledge;
  if(!available && !check)return null;
  async function verify() {
    if(pending)return;
    setPending(true);
    try {setLatest(await loadEvidence(noteId,point,check));}
    finally {setPending(false);}
  }
  const message=pending?'Agent 正在查验…':latest && !latest.saved?'本次结果未能保存。':
    check?.status==='failed'?'上次查验未完成。':check?.status==='empty'?check.reason||'上次未找到可核实的信息。':'';
  const action=!check?'请 Agent 查验':check.status==='ready'?'重新查验':'重试查验';
  return <div className="qr-place-evidence" aria-label="网页查验">
    {!compact && !!result?.length && <h3>网页查验</h3>}
    {!!result?.length && <details open={!compact}><summary>已保存 {result.length} 条资料</summary>
      {result.map(item=>{
        return <div className="qr-place-evidence-fact" key={item.kind}>
          <span className="qr-place-evidence-label">{labels[item.kind]}</span>
          <span>{item.text}</span>
          <a href={item.url} target="_blank" rel="noreferrer" title={item.title}>来源<span className="sr-only"> {item.title}</span></a>
        </div>;
      })}
    </details>}
    <div className="qr-place-evidence-status"><span role="status">{message}{!pending && message && !!result?.length && ' 已保留原资料。'}</span>
      {online && available && <button type="button" disabled={pending} onClick={verify}>{action}<span className="sr-only"> {point.label}</span></button>}
    </div>
  </div>;
}
