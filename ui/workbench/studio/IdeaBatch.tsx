import {Icon} from '../../../src/components/ui/Icon';
import {loadMoreIdeas} from '../../../src/data/studioStore';
import {useStudio,message} from './context';

export function IdeaText(){
  const {job,studio}=useStudio();
  const turn=studio.turns.at(-1);
  const rows=job?.progress.ideas;
  if(!job||!rows?.length||turn?.mode!=='ideas'||turn.id!==job.id||job.cancelled||
    job.progress.stage!=='searching'||turn.candidates||turn.result)return null;
  return <ul className="qds-idea-text" aria-label="正在查找的地点">
    {rows.map(([id,name,region,summary])=><li key={id}>
      <strong>{name}</strong>{region&&<small>{region}</small>}<p>{summary}</p>
    </li>)}
  </ul>;
}

export function MoreIdeas(){
  const {note,studio,job,notify}=useStudio();
  const last=studio.turns.at(-1);
  const pending=job&&last?.mode==='ideas'&&last.id===job.id;
  const waiting=pending&&!last.candidates;
  return <button type="button" className="qds-more qds-action qds-more-ideas"
    disabled={!!job&&(!pending||waiting||job.cancelled||job.more)}
    onClick={()=>void loadMoreIdeas(note).catch(e=>notify(message(e),true))}>
    <Icon name="plus" size={14}/>{job?.more?'补图后继续查找':waiting?'正在查找…':'更多'}
  </button>;
}
