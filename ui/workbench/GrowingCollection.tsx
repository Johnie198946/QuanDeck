import {collectionCopy} from '../../src/data/collectionCopy';
import {useState} from 'react';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {Snapshot} from '../../src/data/types';
import type {ProjectCollectionItem} from './projectSpaceCollectionData';
import {CollectionReading,collectionLabel} from './CollectionReading';
import {editCollectionEntry} from './projectGuideEdits';

type Props={items:ProjectCollectionItem[];note?:KnowledgeNote;project:Snapshot['project'];open?:(id:string)=>void};

function Entry({item,note,project,open}:{item:ProjectCollectionItem}&Omit<Props,'items'>){
  const copy=collectionCopy(item);
  const edit=note?.collectionEdits?.[item.id];
  const [draft,setDraft]=useState<string>(),[error,setError]=useState(''),[saving,setSaving]=useState(false);
  const [expanded,expand]=useState(false);
  const [revision,setRevision]=useState<string>();
  async function save(adopted:boolean){
    setSaving(true);setError('');
    try{
      await editCollectionEntry(project,item.id,draft===undefined?edit?.revision:revision,draft??edit?.memo??'',adopted);
      setDraft(undefined);
    }catch(e){setError(e instanceof Error?e.message:'未能保存，请重试');}
    finally{setSaving(false);}
  }
  return <article>
    <details onToggle={event=>expand(event.currentTarget.open)}><summary>{copy.title}<small>{edit?.adopted?'已采用':item.noteTitle}</small></summary>
      {expanded && <CollectionReading item={item}/>}
      {open && <button className="qd-link" onClick={()=>open(item.id)}>打开收藏 ↗</button>}
    </details>
    {edit?.adopted && !expanded && copy.summary!=='' && <p>{(copy.summary??item.text.replace(/[#*|]+/g,' ')).slice(0,140)}{(copy.summary??item.text).length>140?'…':''}</p>}
    {draft!==undefined?<textarea aria-label="我的备注" value={draft} disabled={saving} onChange={e=>setDraft(e.target.value)}/>:edit?.memo && <p>{edit.memo}</p>}
    <div className="qgrowth-actions">{draft===undefined?<><button className="qd-link" disabled={saving} onClick={()=>void save(!edit?.adopted)}>{edit?.adopted?'撤销采用':'采用到笔记'}</button>
      <button className="qd-link" disabled={saving} onClick={()=>{setRevision(edit?.revision);setDraft(edit?.memo??'');}}>{edit?.memo?'编辑备注':'写备注'}</button></>:<>
      <button className="qd-link" disabled={saving} onClick={()=>void save(!!edit?.adopted)}>保存备注</button>
      <button className="qd-link" disabled={saving} onClick={()=>{setDraft(undefined);setError('');}}>取消</button></>}
      {error && <small role="alert">{error}</small>}</div>
  </article>;
}

export function GrowingCollection({items,...props}:Props){
  const [tab,select]=useState('');
  const groups=new Map<string,ProjectCollectionItem[]>();
  for(const item of items){
    if(!item.text.trim() && !item.flight)continue;
    const key=collectionLabel(item);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key)!.push(item);
  }
  const active=groups.has(tab)?tab:Array.from(groups.keys())[0];
  if(!active)return null;
  const adopted=items.filter(item=>props.note?.collectionEdits?.[item.id]?.adopted);
  return <details className="qgrowth" open={!props.note?.projectOutcome || undefined}>
    <summary>主题资料 <small>{groups.size} 个主题 · 已采用 {adopted.length} 条</small></summary>
    <div className="qgrowth-nav">{Array.from(groups,([key,rows])=><button key={key} type="button" aria-pressed={active===key} onClick={()=>select(key)}>{key} {rows.length}</button>)}</div>
    {Array.from(groups,([key,rows])=><div key={key} hidden={key!==active}>
      {rows.map(item=><Entry key={item.id} item={item} {...props}/>)}
    </div>)}
  </details>;
}
