// Only responses to the original question IDs may return on the source RPC.
// Never pass an authorization, token, or unsolicited field through an answer.
const text = value => typeof value === 'string' && value.trim().length>0;
const plain = value => value && typeof value==='object' && !Array.isArray(value);

export function providerQuestions(items,tool) {
  if(!Array.isArray(items)||!items.length||items.length>64)return;
  const ids=new Set(),questions=[];
  for(const item of items){
    const id=tool==='claude'?item?.question:item?.id;
    const body=item?.question||item?.title||item?.header;
    if(!text(id)||ids.has(id)||!text(body)||Object.hasOwn(Object.prototype,id))return;
    ids.add(id);
    const options=item.options??[];
    if(!Array.isArray(options)||options.some(o=>!text(o?.label))||new Set(options.map(o=>o.label)).size!==options.length)return;
    questions.push({id,question:body,...(text(item.header)&&{header:item.header}),
      multiSelect:item.multiSelect===true,isSecret:item.isSecret===true,
      options:options.map(o=>({label:o.label,...(text(o.description)&&{description:o.description}),
        ...(o.isDestructive===true&&{isDestructive:true})}))});
  }
  return questions;
}

export function providerAnswer(questions,tool,answer) {
  const input=answer?.answers;
  if(!questions?.length)return;
  if(tool==='dsh'){
    if(!Array.isArray(input)||input.length!==questions.length)return;
    const answers=[];
    for(const [i,q] of questions.entries()){
      const row=input[i],values=row?.selected;
      if(row?.id!==q.id||!Array.isArray(values)||values.some(v=>!q.options.some(o=>o.label===v))||
         (!values.length&&!text(row.custom))||!q.multiSelect&&values.length+Number(text(row.custom))>1)return;
      answers.push({id:q.id,selected:values,...(text(row.custom)&&{custom:row.custom})});
    }
    return {answers};
  }
  if(!plain(input)||Object.keys(input).length!==questions.length)return;
  const rows=[];
  for(const q of questions){
    const values=input[q.id]?.answers;
    if(!Object.hasOwn(input,q.id)||!Array.isArray(values)||!values.length||
      values.some(v=>!text(v))||!q.multiSelect&&values.length>1)return;
    rows.push([q.id,tool==='claude'?values.join(', '):{answers:values}]);
  }
  return {answers:Object.fromEntries(rows)};
}
