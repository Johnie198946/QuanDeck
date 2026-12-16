import {useEffect,useRef,useState} from 'react';
import {desktopHost} from '../../integration/desktop';
import {Icon} from '../ui/Icon';
import {platformOf,readShare,type LinkPreview} from './sharedLinks';
import './shared-links.css';

export function SharedLinkCard({href,label,select,analyze}:{
  href:string;label:string;select?:()=>void;analyze?:()=>Promise<void>;
}){
  const platform=platformOf(href);
  const ref=useRef<HTMLSpanElement>(null);
  const [info,setInfo]=useState<LinkPreview>();
  const [failed,fail]=useState(false);
  const [waiting,busy]=useState(false);
  const [issue,showIssue]=useState('');
  const [selected,mark]=useState(false);
  useEffect(()=>{
    const node=ref.current;if(!node)return;
    let disposed=false;
    const load=()=>void readShare(href).then(result=>{if(!disposed)setInfo(result);});
    const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();load();}},{rootMargin:'400px'});
    observer.observe(node);
    const change=()=>{
      const s=window.getSelection();
      mark(!!s?.rangeCount&&!s.isCollapsed&&s.getRangeAt(0).intersectsNode(node));
    };
    document.addEventListener('selectionchange',change);
    return ()=>{disposed=true;observer.disconnect();document.removeEventListener('selectionchange',change);};
  },[href]);
  const original=label&&label!==href&&label!==new URL(href).hostname?label:'';
  const title=info?.title||original||platform+'分享';
  const description=info?.description || (original&&original!==title?original:'');
  return <span className="qn-share" ref={ref} role="group" aria-label={platform+'分享卡片'} data-selected={selected}
    onClick={event=>event.stopPropagation()}>
    <button type="button" className="qn-share-page" aria-label={'预览原文 '+title} title={href}
      onClick={async()=>{
        const host=desktopHost();showIssue('');
        try{
          if(host?.openTaskWebPreview)await host.openTaskWebPreview(href,true);
          else window.open(href,'_blank','noopener,noreferrer');
        }catch{showIssue('暂时打不开原文。');}
      }}>
      {info?.image && !failed && /^data:image\/(png|jpeg|webp|gif);base64,/u.test(info.image)
        ? <img src={info.image} alt="分享封面" onError={()=>fail(true)}/>
        : <span className="qn-share-cover" data-site={platform}><Icon name="link" size={24}/></span>}
      <span className="qn-share-text"><span>{platform}<Icon name="external" size={12}/></span>
        <strong>{title}</strong>
        <small>{description || (info?'点击查看原文':'正在读取分享内容…')}</small>
      </span>
    </button>
    {(select||issue) && <span className="qn-share-actions">
      {issue && <span role="status">{issue}<a href={href} target="_blank" rel="noopener noreferrer">在浏览器中打开</a></span>}
      {select && <button type="button" aria-pressed={selected} onClick={select}><Icon name="check-square" size={14}/>{selected?'已选中':'选中卡片'}</button>}
      {analyze && <button type="button" disabled={waiting} onClick={async()=>{
        busy(true);showIssue('');
        try{await analyze();}catch(error){showIssue(error instanceof Error?error.message:'请重新选择卡片。');}finally{busy(false);}
      }}><Icon name="plane" size={14}/>{waiting?'正在准备…':'发给 Agent 分析'}</button>}
    </span>}
  </span>;
}
