import {useMemo} from 'react';
import {HtmlPreview} from '../../src/components/runtime/HtmlPreview';
import {ResultMarkdown} from '../../src/components/results/ResultDocument';
import {SavedDirectionsMap} from './TaskResultRouteMap';
import {Icon} from '../../src/components/ui/Icon';
import {collectionPlace,collectionStop} from './collectionPlace';
import {PlaceThumb} from './map/PlaceVisual';
import type {GoogleNotePoint} from '../../src/data/noteMap';
import {collectionTextFormat} from './collectionText';
import {excerpt} from './collectionPresentation';

type PreviewProps={text:string;title:string;quote?:boolean;sample?:boolean;point?:GoogleNotePoint};
export function CollectionTextPreview(props:PreviewProps) {
  return <><CollectionBody {...props}/>{!props.sample && <SavedDirectionsMap text={props.text}/>}</>;
}
function CollectionBody({text,title,quote=false,sample=false,point}:PreviewProps) {
  const format=collectionTextFormat(text,quote);
  const plain=useMemo(()=>{
    if (format==='HTML' && sample) {
      // Template contents are inert. Discard non-readable nodes when making a text thumbnail.
      const fragment=document.createElement('template');
      fragment.innerHTML=text.slice(0,12000);
      fragment.content.querySelectorAll('script,style,template,head').forEach(element=>element.remove());
      return (fragment.content.textContent??'').replace(/\s+/gu,' ').trim();
    }
    return format==='高亮' && text.trim().startsWith('==') && text.trim().endsWith('==')?text.trim().slice(2,-2):text;
  },[format,text,sample]);
  const place=collectionPlace(text);
  if(place){
    const selected=collectionStop(place.url,point);
    const name=selected?.label||place.label||place.point;
    const copy=<>{name?<PlaceThumb place={selected||{label:name}} option/>:<span className="qcl-place-pin"><Icon name="map-pin" size={19}/></span>}<span><strong>{name||'地图地点'}</strong><small>{[place.provider,selected?.address||place.label&&place.point].filter(Boolean).join(' · ')}</small></span></>;
    if(sample)return <div className="qcl-place is-sample">{copy}</div>;
    const notes=text.trim().split('\n').slice(1).join('\n').trim();
    return <><a className="qcl-place" aria-label={'打开地图 '+(name||place.provider)} href={place.url} target="_blank" rel="noopener noreferrer">{copy}<Icon name="external" size={14}/></a>
      {notes && <ResultMarkdown text={notes}/>}</>;
  }
  if(format==='高亮')return <div className={'qcl-highlight'+(sample?' qcl-clamp':'')}><mark>{sample?excerpt(plain):plain}</mark></div>;
  if(sample){
    if(format==='表格'){
      const lines=text.split('\n'),separator=lines.findIndex(row=>/^\s*\|?\s*:?-{3,}:?\s*\|/u.test(row));
      const cells=(line:string)=>line.trim().replace(/^\||\|$/gu,'').split(/(?<!\\)\|/u).slice(0,4).map(value=>value.trim().split('\\|').join('|'));
      return <table className="qsc-sample-grid"><tbody>{[lines[separator-1],...lines.slice(separator+1,separator+3)].filter(Boolean).map((line,i)=><tr key={i}>{cells(line).map((cell,j)=><td key={j}>{cell}</td>)}</tr>)}</tbody></table>;
    }
    if(format==='章节')return <div className="qcl-chapter-sample">{text.split('\n').filter(line=>/^#{1,6}\s+/.test(line)).slice(0,3).map((line,i)=><span key={i}>{line.replace(/^#+\s+/u,'')}</span>)}</div>;
    return <span className="qsc-sample-prose">{excerpt(plain)}</span>;
  }
  return format==='HTML'?<HtmlPreview html={text} name={title}/>:<ResultMarkdown text={text}/>;
}
