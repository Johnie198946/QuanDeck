import {useEffect,useRef,useState} from 'react';
import {desktopHost} from '../../integration/desktop';
import {Icon} from '../ui/Icon';
import {LoadingDots} from '../ui/LoadingDots';
import {LoadingState} from '../ui/LoadingState';
import {hasSharePreview,platformOf,readShare,watchShare,type LinkPreview} from './sharedLinks';
import './shared-links.css';

export function SharedLinkCard({href,label,select,analyze,compact=false}:{
  compact?:boolean;
  href:string;label:string;select?:()=>void;analyze?:()=>Promise<void>;
}){
  const platform=platformOf(href);
  const ref=useRef<HTMLSpanElement>(null);
  const [info,setInfo]=useState<LinkPreview>();
  const [failed,fail]=useState(false);
  const [waiting,busy]=useState(false);
  const [opening,setOpening]=useState(false);
  const [issue,showIssue]=useState('');
  const [selected,mark]=useState(false);
  useEffect(()=>{
    const node=ref.current;if(!node)return;
    let disposed=false;
    const receive=(result:LinkPreview)=>{if(!disposed){setInfo(result);fail(false)}};
    const unsubscribe=watchShare(href,receive);
    const load=()=>void readShare(href).then(receive);
    const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();load();}},{rootMargin:'400px'});
    if(hasSharePreview(href))load();else observer.observe(node);
    const change=()=>{
      const s=window.getSelection();
      mark(!!s?.rangeCount&&!s.isCollapsed&&s.getRangeAt(0).intersectsNode(node));
    };
    if(select)document.addEventListener('selectionchange',change);
    return ()=>{disposed=true;unsubscribe();observer.disconnect();document.removeEventListener('selectionchange',change);};
  },[href,!!select]);
  useEffect(()=>{
    if(issue!=='链接已复制')return;
    const timer=window.setTimeout(()=>showIssue(''),1800);
    return ()=>window.clearTimeout(timer);
  },[issue]);
  if(!platform)return <span>{label}</span>;
  const address=new URL(href);
  const original=label&&label!==href&&label!==address.hostname?label:'';
  const domain=address.hostname.replace(/^www\./iu,'');
  const title=info?.title||original||(domain===platform?domain+(address.pathname==='/'?'':address.pathname):platform+'分享');
  const source=[info?.source,platform,!info&&'正在读取封面'].filter((v,i,all)=>v&&all.indexOf(v)===i).join(' · ');
  const image=!failed&&info?.image&&/^data:image\/(png|jpeg|webp|gif);base64,/u.test(info.image)?info.image:undefined;
  const description=info?.description || (original&&original!==title?original:'');
  return <span className="qn-share" ref={ref} role="group" aria-busy={!info} aria-label={platform+'分享卡片'} data-selected={selected} data-poster={!!image&&!compact||undefined} data-compact={compact||undefined}
    onClick={event=>event.stopPropagation()}>
    <button type="button" className="qn-share-page" aria-label={'预览原文 '+title} title={[description,href].filter(Boolean).join('\n')}
      onClick={async()=>{
        if(opening)return;
        const host=desktopHost();showIssue('');setOpening(true);
        try{
          if(host?.openTaskWebPreview)await host.openTaskWebPreview(href,true);
          else window.open(href,'_blank','noopener,noreferrer');
        }catch{showIssue('暂时打不开原文。');}finally{setOpening(false);}
      }}>
      {image
        ? <img src={image} alt="分享封面" onError={()=>fail(true)}/>
        : <span className="qn-share-cover" data-site={platform}><Icon name="link" size={24}/></span>}
      <span className="qn-share-text">
        <strong>{title}</strong>
        {opening?<LoadingState size="inline">正在打开原文</LoadingState>:<span>{info?<Icon name="link" size={14}/>:<LoadingDots/>}<span>{source}</span></span>}
      </span>
    </button>
    <button type="button" className="qn-share-copy" title="复制链接" aria-label="复制链接" onClick={async()=>{
      try{await navigator.clipboard.writeText(href);showIssue('链接已复制')}
      catch{showIssue('未能复制链接。')}
    }}><Icon name="copy" size={14}/></button>
    {(select||issue) && <span className="qn-share-actions">
      {issue && <span role="status">{issue}{issue==='暂时打不开原文。'&&<a href={href} target="_blank" rel="noopener noreferrer">在浏览器中打开</a>}</span>}
      {select && <button type="button" aria-pressed={selected} onClick={select}><Icon name="check-square" size={14}/>{selected?'已选中':'选中卡片'}</button>}
      {analyze && <button type="button" disabled={waiting} onClick={async()=>{
        busy(true);showIssue('');
        try{await analyze();}catch(error){showIssue(error instanceof Error?error.message:'请重新选择卡片。');}finally{busy(false);}
      }}><Icon name="plane" size={14}/>{waiting?'正在准备…':'发给 Agent 分析'}</button>}
    </span>}
  </span>;
}
