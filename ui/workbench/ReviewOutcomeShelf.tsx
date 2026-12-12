import { OutcomeIndexRows } from './OutcomeIndexRows';
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { outcomeDocument, type OutcomeRow } from '../../src/data/projections/outcomeDocument';
import { Icon } from '../../src/components/ui/Icon';
import { ReviewSearch } from './ReviewSearch';
import './outcome-review.css';

type Rows = OutcomeRow[];
type Props = {
  rows: Rows; total: number; query: string; onQuery: (query: string) => void;
  limit: number; onMore: (limit: number) => void; filters: ReactNode;
  dateLabel: (date: string) => string; renderOutcome: (row: Rows[number]) => ReactNode;
};

export function ReviewOutcomeShelf({rows,total,query,onQuery,limit,onMore,filters,dateLabel,renderOutcome}: Props) {
  const [picked,setPicked] = useState<string>();
  const [search,setSearch] = useState(false);
  const preview = useRef<HTMLElement>(null);
  const titles = useRef<HTMLUListElement>(null);
  const previewId = useId();
  const index = rows.findIndex(row=>row.entry.key===picked);
  const selected = rows[Math.max(index,0)];
  const documents = rows.map(row=>({row,...outcomeDocument(row)}));
  // A search can select a result past the first page. Keep its index row visible after closing.
  const shown = Math.max(limit,index+1);
  function revealRow(index: number) {
    const list = titles.current;
    const item = list?.children[index];
    if (!list || !item) return;
    const box = list.getBoundingClientRect(), row = item.getBoundingClientRect();
    if (row.top < box.top) list.scrollTop += row.top-box.top;
    else if (row.bottom > box.bottom) list.scrollTop += row.bottom-box.bottom;
  }
  useLayoutEffect(()=>{if (!search) revealRow(Math.max(index,0));},[index,search]);
  function selectFromSearch(id: string) {
    setPicked(id);
    requestAnimationFrame(()=>preview.current?.focus());
  }
  return <section className="qh-shelf qr-outcomes" aria-label="成果库">
    <div className="qh-shelf-bar qr-outcomes-tools">
      {filters}
      <ReviewSearch title="搜索成果" inputLabel="搜索成果" placeholder="搜材料、人名或使用它的任务"
        noMatches="没有找到匹配的成果。" empty={total ? '当前筛选下没有成果。' : '还没有可搜索的成果。'}
        entries={search ? documents.map(({row,title,body})=>({id:row.entry.key,title,meta:dateLabel(row.at),
          excerpt:body || row.outcome?.files?.[0]?.name || row.delivered[0]?.title || row.latest || row.entry.source})) : []}
        query={query} onQuery={onQuery} open={search} onOpen={setSearch} selectedId={selected?.entry.key} onSelect={selectFromSearch}/>
    </div>
    <div className="qr-outcome-columns" data-empty={!selected || undefined}>
      <div className="qr-outcome-index">
        <OutcomeIndexRows listRef={titles} active={selected?.entry.key} select={setPicked} controls={previewId}
      rows={documents.slice(0,shown).map(({row,title})=>({id:row.entry.key,title,context:row.projectName||row.entry.source,date:row.at,dateLabel:dateLabel(row.at)}))}/>
        {!selected && <div className="qr-outcome-none" role="status">
          <Icon name="folder" size={23}/>
          <strong>{total ? '没有匹配的成果' : '暂无成果'}</strong>
          <p>{total ? '试试其他筛选条件。' : '保存的成果会出现在这里。'}</p>
        </div>}
        {rows.length>shown && <button type="button" className="qr-outcome-more" onClick={()=>{onMore(shown+10);requestAnimationFrame(()=>revealRow(shown));}}>查看更多记录<Icon name="chevron-down" size={13}/></button>}
      </div>
      <section ref={preview} tabIndex={-1} id={previewId} className="qr-outcome-reader" aria-label="成果预览">
        {selected ? <ul className="qh-shelf-list">{renderOutcome(selected)}</ul>
          : <div className="qr-outcome-reader-empty"><Icon name="box" size={23}/><strong>暂无预览</strong><p>选中一份成果即可查看详情。</p></div>}
      </section>
    </div>
  </section>;
}
