import type { Ref,ReactNode } from 'react';
import { Icon } from '../../src/components/ui/Icon';

export type OutcomeIndexRow = {id:string; title:string; context:string; date?:string; dateLabel?:string; detail?:string};
type Props = {rows:OutcomeIndexRow[]; active?:string; activeAction?:ReactNode; controls:string; select:(id:string)=>void; listRef?:Ref<HTMLUListElement>};

export function OutcomeIndexRows({rows,active,activeAction,controls,select,listRef}:Props) {
  return <ul ref={listRef} aria-label="成果标题">{rows.map(row=><li key={row.id}>
    <button type="button" aria-current={row.id===active || undefined} aria-controls={controls} title={row.title} onClick={()=>select(row.id)}>
      <Icon name="box" size={17}/><span><strong>{row.title}</strong>
        <small><span>{row.context}</span>{row.dateLabel && <time dateTime={row.date}>{row.dateLabel}</time>}</small>
        {row.detail && <small>{row.detail}</small>}
      </span>
    </button>{row.id===active && activeAction && <div className="qr-index-review">{activeAction}</div>}
  </li>)}</ul>;
}
