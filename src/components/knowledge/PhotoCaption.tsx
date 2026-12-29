import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {captionParts,captionRows,type Caption} from '../../data/photoCaption';
import {Icon} from '../ui/Icon';
import './photo-caption.css';

function Transcript({part}:{part:string}){
  if(!part.includes('\n')||!part.includes('|'))return part;
  const lines=part.split('\n');
  const chunks:string[]=[];
  for(let i=0;i<lines.length;){
    const start=i,pipe=lines[i].includes('|');
    while(i<lines.length&&lines[i].includes('|')===pipe)i++;
    chunks.push(lines.slice(start,i).join('\n')+(i<lines.length?'\n':''));
  }
  return chunks.map((chunk,k)=>{
    const rows=captionRows(chunk);
    if(!rows)return chunk;
    return <div className="qn-caption-grid" key={k} tabIndex={0} role="region" aria-label="图中表格">
      <table><thead><tr>{rows[0].map((cell,j)=><th key={j} scope="col">{cell}</th>)}</tr></thead>
        <tbody>{rows.slice(1).map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>;
  });
}

export function PhotoCaption({caption,focusId,edit}:{caption:Caption;focusId?:string;edit?:()=>void}){
  const {number,text,issue,original}=caption;
  const {title,modified,rest}=captionParts(text);
  const [expanded,setExpanded]=useState(false),[long,setLong]=useState(false);
  const [notice,show]=useState('');
  const copy=async()=>{
    try{await navigator.clipboard.writeText(original);show('已复制图注')}
    catch{show('复制失败，请选中文字复制')}
  };
  useEffect(()=>{
    if(!notice)return;
    const timer=setTimeout(()=>show(''),2000);
    return ()=>clearTimeout(timer);
  },[notice]);
  const detail=useId(),body=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const el=body.current;
    if(!el||expanded)return;
    const measure=()=>setLong(el.scrollHeight>el.clientHeight+1);
    // The initial resize delivery also covers a new caption with the same
    // clamped height. Avoid a synchronous layout for each photo on mount.
    const observer=new ResizeObserver(measure);
    observer.observe(el);
    return ()=>observer.disconnect();
  },[expanded,rest]);
  const sections=rest.split(/(【[^【】\n]{1,36}】)/gu);
  return <div className="qn-caption" data-expanded={expanded||undefined}>
    <div className="qn-caption-tools">
      {notice&&<span role="status">{notice}</span>}
      <button type="button" title="复制图注" aria-label={'复制图 '+number+' 的说明'} onClick={copy}>
        <Icon name={notice==='已复制图注'?'check':'copy'} size={15}/>
      </button>
      {edit&&<button type="button" title="编辑图注" aria-label={'编辑图 '+number+' 的说明'} onClick={edit}><Icon name="pencil" size={15}/></button>}
      {(long||expanded)&&<button type="button" className="qn-caption-toggle" aria-expanded={expanded} aria-controls={detail}
        onClick={()=>setExpanded(!expanded)}>{expanded?'收起':'展开全文'}<Icon name="chevron-down" size={14}/></button>}
    </div>
    <div data-focus={focusId} className="qn-caption-text">
      <div className="qn-caption-head">
        <span className="qn-caption-number">图 {number}</span>
        <strong>{title||'图片摘录'}</strong>
        {modified&&<span className="qn-caption-time">{modified}</span>}
      </div>
      <div id={detail} ref={body} className="qn-caption-body">{sections.map((part,i)=>
        i%2?<b key={i}>{part}</b>:expanded?<Transcript key={i} part={part}/>:part)}</div>
      {issue&&<div className="qn-caption-issue"><Icon name="alert" size={14}/>待核对 · {issue}</div>}
    </div>
  </div>;
}
