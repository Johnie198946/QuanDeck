import {Icon} from '../../../src/components/ui/Icon';
import {loadMoreIdeas,prepareTravelIdeas} from '../../../src/data/studioStore';
import {useStudio,message} from './context';

export function IdeaText(){
  const {job,studio}=useStudio();
  const turn=studio.turns.at(-1);
  const rows=job?.progress.ideas;
  // Keep the lines mounted while the validated receipt is being saved. A
  // blank frame here shrinks the thread and looks like a manual scroll up.
  if(!job||!rows?.length||turn?.mode!=='ideas'||turn.id!==job.id||job.cancelled||turn.candidates||turn.result)return null;
  return <ul className="qds-idea-text" aria-label="正在推荐的地点">
    {rows.map(([id,name,region,summary])=><li key={id}>
      <strong>{name}</strong>{region&&<small>{region}</small>}{summary&&<p>{summary}</p>}
    </li>)}
  </ul>;
}

export function MoreIdeas(){
  const {note,studio,job,notify}=useStudio();
  const waiting=job&&studio.turns.at(-1)?.mode==='ideas';
  return <button type="button" className="qds-more qds-action qds-more-ideas"
    disabled={!!job}
    onPointerEnter={job?undefined:prepareTravelIdeas} onFocus={prepareTravelIdeas}
    onClick={()=>void loadMoreIdeas(note).catch(e=>notify(message(e),true))}>
    <Icon name="plus" size={14}/>{waiting?'正在推荐…':'更多'}
  </button>;
}
