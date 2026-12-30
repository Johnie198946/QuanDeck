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

export function providerAnswer(questions,tool,answer,optional=false) {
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
  // Preserve the original IDs even for an explicitly skipped field. No
  // permission request, secret field or other provider uses this exception.
  const partial=optional&&tool==='codex'&&!questions.some(q=>q.isSecret);
  const rows=[];
  for(const q of questions){
    const values=input[q.id]?.answers;
    if(!Object.hasOwn(input,q.id)||!Array.isArray(values)||!partial&&!values.length||
      values.some(v=>!text(v)||partial&&v.length>6000)||!q.multiSelect&&values.length>1)return;
    rows.push([q.id,tool==='claude'?values.join(', '):{answers:values}]);
  }
  return {answers:Object.fromEntries(rows)};
}

/** Async agent messages have titles and strings, not the RPC tool's
 * question IDs. The indices are local to this one transferred port. */
export function asyncQuestions(item) {
  if(item?.delivery!=='async'||!text(item.id)||!Array.isArray(item.questions)||
     !item.questions.length||item.questions.length>64)return;
  const questions=[];
  for(const [index,row] of item.questions.entries()){
    const options=row?.options??[];
    if(row?.isSecret||row?.is_secret||!text(row?.title)||row.title.length>2000||!Array.isArray(options)||options.length>100||
      options.some(v=>!text(v)||v.length>2000))return;
    questions.push({id:'q'+index,question:row.title,options:options.map(label=>({label}))});
  }
  return providerQuestions(questions,'codex');
}

// Only the source's public question text and choices can leave this turn.
// Keep the leading form's local field IDs stable if the user is typing when
// a second batch arrives. Never persist a port, RPC id or provider item id.
export function openFollowUp(groups){
  const [first,...rest]=groups.values();
  if(!first)return;
  if(!rest.length)return first;
  return {id:first.id,questions:[...first.questions,...rest.flatMap(group=>
    group.questions.map(q=>({...q,id:group.id+'-'+q.id})))]};
}

// These are ordinary user messages. There is deliberately no command,
// permission or tool response payload on this path.
export function asyncAnswers(questions,value){
  const input=value?.answers;
  if(!plain(input)||Object.keys(input).length!==questions.length)return;
  const pairs=[];
  for(const q of questions){
    const values=input[q.id]?.answers;
    if(!Object.hasOwn(input,q.id)||!Array.isArray(values)||values.length>1)return;
    if(!values.length)continue;
    if(!text(values[0])||values[0].length>6000)return;
    pairs.push({question:q.question,answer:values[0].trim()});
  }
  if(pairs.length)return pairs;
}

// A conversation may use native prompts in Default mode when this build
// supports them. The opt-in belongs to this thread only. Leave a configured
// value, a managed preference, and an unknown provider untouched.
export async function codexQuestionConfig(rpc,cwd,read){
  const key='default_mode_request_user_input';
  try{
    const [features,settings]=await Promise.all([
      rpc.call('experimentalFeature/list',{names:[key],limit:1},900),
      read??rpc.call('config/read',{includeLayers:false,cwd},900),
    ]);
    const option=features?.data?.find(item=>item.name===key);
    if(option?.enabled!==false||option.defaultEnabled!==false||!plain(settings?.config)||
      Object.hasOwn(settings.config.features??{},key)||Object.hasOwn(settings.origins??{},'features.'+key))return;
    return {['features.'+key]:true};
  }catch{
    // Older sources can always ask a question in ordinary prose.
  }
}
