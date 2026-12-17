import {useContext} from 'react';
import {ReceiptNote} from '../../src/components/results/receiptMarkdownSections';
import type {GoogleNotePoint} from '../../src/data/noteMap';
import {placeCheckKey} from '../../src/data/noteTravelSnapshots';
import './place-guide.css';

const labels={experience:'特色',access:'交通',hours:'开放与入住',booking:'预约与费用'};

// Old notes can still display cited facts. Opening a place never starts an Agent.
export function PlaceWebEvidence({point,compact=false}:{point:GoogleNotePoint;compact?:boolean}){
  const note=useContext(ReceiptNote);
  const facts=note?.travelSnapshots?.places?.[placeCheckKey(point)]?.facts;
  if(!facts?.length)return null;
  return <div className="qr-place-evidence" aria-label="已保存资料">
    <details open={!compact}><summary>已保存 {facts.length} 条资料</summary>
      {facts.map(item=><div className="qr-place-evidence-fact" key={item.kind}>
        <span className="qr-place-evidence-label">{labels[item.kind]}</span>
        <span>{item.text}</span>
        <a href={item.url} target="_blank" rel="noreferrer" title={item.title}>来源<span className="sr-only"> {item.title}</span></a>
      </div>)}
    </details>
  </div>;
}
