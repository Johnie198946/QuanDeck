// Keep original rows in protocol order. Local replies can use a different clock
// from the Agent, and some older activity rows only have a time of day.
export function interleaveAnswers<T extends {id:string}>(messages:T[],answers:(T&{after?:string})[]):T[]{
  if(!answers.length)return messages;
  const groups=new Map<string|undefined,T[]>();
  for(const row of answers){
    const group=groups.get(row.after);
    if(group)group.push(row);else groups.set(row.after,[row]);
  }
  const rows=groups.get(undefined)||[];
  for(const message of messages){
    rows.push(message);
    const group=groups.get(message.id);
    if(group)rows.push(...group);
  }
  return rows;
}
