import {useState} from 'react';
import type {CollectionCopy,CopyRow} from '../../src/data/collectionCopy';
import './collection-prose.css';

const emphasis=/(?:雪景|山景|客房|私人|私汤)?(?:露天温泉|露天浴池|露天风吕)|传统街道|山间旅馆|接驳车|步行\s*\d+(?:[–—~至]\d+)?\s*分钟|乘船|换乘|[\p{L}]{2,4}、[\p{L}]{2,4}方向的交通|(?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*日|\d{1,2}:\d{2}/gu;

function Passage({text}:{text:string}){
  const hits=Array.from(text.matchAll(emphasis)).slice(0,2);
  if(!hits.length)return <>{text}</>;
  return <>{hits.map(({index,0:word},i)=>{
    const start=i?hits[i-1].index!+hits[i-1][0].length:0;
    const tone=/分钟|乘船|换乘|交通|接驳车/.test(word)?'blue':/\d/.test(word)?'amber':'green';
    return <span key={index}>{text.slice(start,index)}<strong data-answer-highlight={tone}>{word}</strong></span>;
  })}{text.slice(hits.at(-1)!.index!+hits.at(-1)![0].length)}</>;
}

function Shortlist({rows,stays}:{rows:CopyRow[];stays?:boolean}) {
  const areas=stays ? Array.from(new Set(rows.flatMap(row=>row.area?[row.area]:[]))) : [];
  const [selection,setSelection]=useState('');
  const selected=areas.includes(selection)?selection:'';
  return <div className="qcr-shortlist">
    {areas.length>1 && <div className="qcr-areas" role="group" aria-label="按区域查看住宿">
      {['',...areas].map(area=><button key={area} type="button" aria-pressed={selected===area}
        onClick={()=>setSelection(area)}>{area||'全部'}</button>)}
    </div>}
    <ol aria-label={stays?'住宿备选':'收藏要点'} aria-live="polite">
      {rows.map(({name,text,area},i)=>!selected || selected===area ? <li key={i} value={i+1}>
        <span aria-hidden="true">{String(i+1).padStart(2,'0')}</span>
        <div><h4>{name}</h4><p className="qd-answer-content"><Passage text={text}/></p></div>
      </li> : null)}
    </ol>
  </div>;
}

export function CollectionProse({copy,original}:{copy:CollectionCopy;original:string}) {
  return <div className="qcr-prose">
    {copy.rows ? <Shortlist rows={copy.rows} stays={copy.stays}/> :
      copy.paragraphs?.map((text,i)=><p className="qd-answer-content" key={i}><Passage text={text}/></p>)}
    {copy.rows && <details><summary>查看原文</summary><blockquote>{original}</blockquote></details>}
  </div>;
}
