import {useRef,useState} from 'react';
import {safeDiscussionUrl} from '../../../data/discussion';
import {Icon} from '../Icon';
import {SourceMark} from './WebSearch';
import type {WebSource} from './webSources';
import './source-stack.css';

type SourceExcerpt={url:string;title:string;label?:string;excerpt?:string;checkedAt?:string};

function Excerpt({entry}:{entry:SourceExcerpt}) {
  const date=Date.parse(entry.checkedAt??'');
  return <div className="qd-source-excerpt">
    {entry.excerpt && <p>{entry.excerpt}</p>}
    {(entry.label||Number.isFinite(date)) && <small>{[entry.label,Number.isFinite(date) &&
      new Date(date).toLocaleDateString('zh-CN')+' 读取'].filter(Boolean).join(' · ')}</small>}
  </div>;
}

export function SourceStack({pages,citations}:{pages:WebSource[];citations:SourceExcerpt[]}) {
  const [selection,select]=useState({id:pages[0]?.id,back:false});
  const track=useRef<HTMLDivElement>(null);
  const index=Math.max(0,pages.findIndex(page=>page.id===selection.id));
  const page=pages[index];
  if(!page) return null;
  const total=pages.length;
  const first=Math.max(0,Math.min(index-1,total-3));
  const entries=citations.filter(entry=>safeDiscussionUrl(entry.url)===page.url);
  function move(next:number,back=next<index) {
    select({id:pages[(next+total)%total].id,back});
  }
  return <section className="qd-source-stack" aria-label="来源预览">
    {total>1 && <div className="qd-source-pager" onKeyDown={event=>{
      if (total<2||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey) return;
      const key=event.key;
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(key)) return;
      event.preventDefault();
      event.stopPropagation();
      const back=key==='ArrowLeft'||key==='Home';
      move(key==='Home'?0:key==='End'?total-1:index+(back?-1:1),back);
      if (track.current?.contains(event.target as Node)) {
        requestAnimationFrame(()=>track.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true}));
      }
    }}>
      <div className="qd-source-marks" ref={track}>
        {pages.slice(first,first+3).map((item,i)=><button type="button" key={item.id} aria-label={'查看来源 '+(first+i+1)+' '+item.title}
          aria-pressed={item===page} tabIndex={item===page?0:-1} onClick={()=>move(first+i)} title={item.title}>
          <SourceMark source={item} size={22}/>
        </button>)}
      </div>
      <button type="button" aria-label="上一条来源" onClick={()=>move(index-1)}><Icon name="chevron-left" size={15}/></button>
      <span>{index+1} / {total}</span>
      <button type="button" aria-label="下一条来源" onClick={()=>move(index+1)}><Icon name="chevron-right" size={15}/></button>
    </div>}
    <div aria-live="polite" aria-atomic="true">
      <div className="qd-source-page" data-back={selection.back} key={page.id}>
        <a data-slot="web-search-source" href={page.url} target="_blank" rel="noopener noreferrer"
          aria-label={page.title} aria-description={page.host+' · 打开原网页'}>
          <strong>{page.title}</strong><Icon name="external" size={15}/>
        </a>
        <span className="qd-source-domain">{page.host}</span>
        {entries.map((entry,i)=><Excerpt key={i} entry={entry}/>)}
      </div>
    </div>
    {citations.length>1 && <details className="qd-source-list">
      <summary>查看全部来源（{citations.length}）</summary>
      <ol>{citations.map((entry,i)=>{
        const url=safeDiscussionUrl(entry.url);
        return <li key={i}>
          {url?<a href={url} target="_blank" rel="noopener noreferrer">{entry.title}</a>:<strong>{entry.title}</strong>}
          <Excerpt entry={entry}/>
        </li>;
      })}</ol>
    </details>}
  </section>;
}
