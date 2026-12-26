import { localValues } from '../../integration/protectedStorage';
import {useLayoutEffect,useState} from 'react';
import {readOutlineContent,type OutlineContent,type ProjectOutline} from '../../data/projectOutlines';

const prefix='quandeck.outline.edits.1.';
const keyOf=(draft:ProjectOutline)=>prefix+JSON.stringify([draft.projectId,draft.id,draft.version,draft.updatedAt]);

function restore(draft:ProjectOutline) {
  const content=readOutlineContent(draft);
  try{
    const data=JSON.parse(localValues.getItem(keyOf(draft))??'null');
    // A work in progress can have empty fields. Never restore source, approval,
    // questions or AI history from this cache. Validate the plan again on save.
    if(data && typeof data.answer==='string' && data.answer.length<=4000 &&
        typeof data.summary==='string' && data.summary.length<=2000 &&
        Array.isArray(data.groups) && data.groups.length<=16 &&
        data.groups.every((g:OutlineContent['groups'][number])=>typeof g.name==='string'&&Array.isArray(g.tasks)&&g.tasks.length<=64&&
          g.tasks.every(t=>typeof t.title==='string'&&typeof t.goal==='string'&&
            (t.deliverable===undefined||typeof t.deliverable==='string')&&
            (t.criteria===undefined||Array.isArray(t.criteria)&&t.criteria.every(c=>typeof c==='string'))))){
      return {content:{...content,groups:data.groups,summary:data.summary},answer:data.answer,restored:true};
    }
  }catch{/* The saved project draft is still available. */}
  return {content,answer:'',restored:false};
}

export function useOutlineRecovery(draft:ProjectOutline) {
  const [initial]=useState(()=>restore(draft));
  const [content,edit]=useState<OutlineContent>(initial.content);
  const [answer,type]=useState(initial.answer);
  const [failed,setFailed]=useState(false);
  const dirty=JSON.stringify(content.groups)!==JSON.stringify(draft.groups) ||
    (content.summary??draft.understanding)!==(draft.summary??draft.understanding);
  const pending=dirty||!!answer;
  const key=keyOf(draft);
  useLayoutEffect(()=>{
    try{
      if(pending)localValues.setItem(key,JSON.stringify({answer,groups:content.groups,summary:content.summary??draft.understanding}));
      else localStorage.removeItem(key);
      setFailed(false);
    }catch{setFailed(pending);}
  },[answer,content,key,pending,draft.understanding]);
  function clear(){
    try{localStorage.removeItem(key);}catch{/* Next project revision has its own key. */}
  }
  return {content,edit,answer,type,dirty,pending,failed,clear,restored:initial.restored};
}

export function outlineFailure(cause:unknown){
  const text=(cause instanceof Error?cause.message:'').replace(/^Error invoking remote method [^\n]+?: Error:\s*/u,'').replace(/^Error:\s*/u,'');
  if(/(?:account\/read|model\/list|config\/read|连接准备).*(?:超时|timeout)|超时.*(?:account\/read|model\/list|config\/read)/iu.test(text))
    return '暂时连不上规划助手。输入已保留，请检查 Agent 连接后重试。';
  if(/受理结果未知/u.test(text))return '还没收到助手回执。请先查看原会话，避免重复发送。';
  return text||'未能保存，请核对后重试。';
}
