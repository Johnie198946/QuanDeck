import type {NoteExpansion} from './knowledgeNotes';

type AnswerIdentity = Pick<NoteExpansion,'id'|'sourceIdeaId'|'parentAnswerId'|'at'|'askedAt'>;

/** Build a view of the saved answers. Links can meet at an idea or a historical parent. */
export function noteQuestionThreads<T extends AnswerIdentity>(answers:readonly T[]) {
  const parents=new Map<string,string>();
  function root(key:string) {
    let current=key;
    while(parents.has(current))current=parents.get(current)!;
    return current;
  }
  function join(left:string,right:string) {
    const from=root(left),to=root(right);
    if(from!==to)parents.set(from,to);
  }
  for(const answer of answers) {
    const key='answer:'+answer.id;
    if(answer.parentAnswerId)join(key,'answer:'+answer.parentAnswerId);
    if(answer.sourceIdeaId)join(key,'idea:'+answer.sourceIdeaId);
  }
  const groups=new Map<string,T[]>();
  for(const answer of answers) {
    const key=root('answer:'+answer.id);
    const group=groups.get(key);
    if(group)group.push(answer);
    else groups.set(key,[answer]);
  }
  return [...groups].map(([key,members])=>{
    const ids=new Set(members.map(answer=>answer.id));
    const chronological=[...members].sort((a,b)=>(a.askedAt ?? a.at).localeCompare(b.askedAt ?? b.at));
    const first=chronological.find(answer=>!answer.parentAnswerId || !ids.has(answer.parentAnswerId)) ?? chronological[0];
    const ideaId=first.sourceIdeaId ?? chronological.find(answer=>answer.sourceIdeaId)?.sourceIdeaId;
    return {key:ideaId?'idea:'+ideaId:key,ideaId,first,turns:[first,...chronological.filter(answer=>answer!==first)]};
  });
}
