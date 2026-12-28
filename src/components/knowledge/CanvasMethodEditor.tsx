import { useEffect, useRef, useState } from 'react';
import {
  methodLookupUrl, methodSourceUrl, methodToolLabels, methodSteps, type CanvasMethod,
  type CanvasMethodResult, type MethodTool,
} from '../../data/canvasMethod';
import type { InspirationBoard,InspirationNode } from '../../data/inspirationCanvas';
import { SinglePlaceField } from '../../../ui/workbench/SinglePlaceField';
import { fieldLocation } from '../../data/maps/tripWhere';
import { travelMapsUrl } from '../../data/travelRoute';
import type { KnowledgeNote } from '../../data/knowledgeNotes';
import { HotelCheckEditor } from './HotelCheckEditor';
import { MethodStepsEditor } from './MethodStepsEditor';
import './canvas-method.css';

interface Props {
  nodeId: string; board: InspirationBoard; notes: KnowledgeNote[]; method: CanvasMethod;
  saveGroupStay?: (stay: NonNullable<CanvasMethod['hotelCheck']>['stay']) => Promise<boolean>;
  save: (value:CanvasMethod, expected?:CanvasMethod, places?:InspirationNode['transitPlaces'])=>Promise<boolean>;
}
export function CanvasMethodEditor({nodeId,board,notes,method,save,saveGroupStay}: Props) {
  const [draft, setDraft] = useState(method);
  const endpoints=board.nodes.find(n=>n.noteId===nodeId)?.transitPlaces;
  const [points,setPoints]=useState<NonNullable<InspirationNode['transitPlaces']>>(endpoints??{});
  const [error, setError] = useState('');
  const [writing, setWriting] = useState(false);
  const [saving,setSaving] = useState(false);
  const recordButton=useRef<HTMLButtonElement>(null);
  const recordText=useRef<HTMLTextAreaElement>(null);
  const wasWriting=useRef(false);
  useEffect(()=>{
    if(writing)recordText.current?.focus();
    else if(wasWriting.current)recordButton.current?.focus({preventScroll:true});
    wasWriting.current=writing;
  },[writing]);
  const [text, setText] = useState('');
  const [citation, setCitation] = useState('');
  const pending = useRef(Promise.resolve(true));
  const ticket = useRef(0);
  const outstanding = useRef(0);
  const latest = useRef(method);
  const mounted = useRef(true);
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;};
  },[]);
  useEffect(()=>{
    if (!outstanding.current){latest.current=method;setDraft(method);setPoints(endpoints??{});}
  },[method,endpoints]);

  function persist(next: CanvasMethod, expected?: CanvasMethod,places?:InspirationNode['transitPlaces']) {
    latest.current=next;
    setDraft(next);
    const turn=++ticket.current;
    outstanding.current++;
    setSaving(true);
    pending.current=pending.current.catch(()=>false).then(()=>save(next,expected,places)).catch(()=>false).then(ok=>{
      outstanding.current--;
      if (mounted.current && !outstanding.current) setSaving(false);
      if (mounted.current && turn===ticket.current && !ok)setError('保存失败，重新打开卡片核对后重试。');
      return ok;
    });
    return pending.current;
  }
  function change(patch:Partial<CanvasMethod>,places?:InspirationNode['transitPlaces']){
    setError('');
    const {result, ...settings}=latest.current;
    if(patch.tool&&patch.tool!=='google-transit')setPoints({});
    if(places)setPoints(places);
    void persist({...settings,...patch},undefined,places);
  }
  const stop=(field:'origin'|'destination')=>{
    const raw=points[field];
    return raw&&raw.label===draft[field]?fieldLocation(raw):undefined;
  };
  const url=draft.tool==='google-transit'&&draft.origin.trim()&&draft.destination.trim()
    ?travelMapsUrl(stop('origin')??{label:draft.origin.trim()},stop('destination')??{label:draft.destination.trim()},'transit')
    :methodLookupUrl(draft);
  const steps = methodSteps(draft);
  const title = (id:string) => board.nodes.find(n=>n.noteId===id)?.idea?.title || notes.find(n=>n.id===id)?.title || '已移除的节点';
  const inputs=board.links.filter(edge=>edge.to===nodeId);
  const result=draft.result;
  async function record(){
    if(!text.trim())return;
    const sources=citation.split(/\n/u).map(s=>s.trim()).filter(Boolean);
    if(sources.length>20||sources.some(s=>s.length>4096||!methodSourceUrl(s))) {
      setError('来源请填 http 或 https 链接，每行一条，最多 20 条。');return;
    }
    if(!sources.length && draft.tool!=='custom'){setError('请附上你实际查看的案内或路线链接。');return;}
    const outcome:CanvasMethodResult={text:text.trim(),sources:[...new Set(sources)],by:'manual',at:new Date().toISOString()};
    if(await persist({...latest.current,result:outcome},latest.current)){setWriting(false);setError('');}
  }

  return <section className="qd-method-card-editor" aria-label="方法设置" data-canvas-unsaved={!!(writing || error || saving) || undefined}>
    {draft.hotelCheck ? <HotelCheckEditor value={draft.hotelCheck} saveGroupStay={saveGroupStay}
      save={async hotelCheck => {
        const {result, ...settings} = latest.current;
        return persist({...settings, hotelCheck}, latest.current);
      }}/> : <><label>查询工具<select aria-label="查询工具" value={draft.tool} onChange={e=>change({tool:e.target.value as MethodTool})}>
      {Object.entries(methodToolLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select></label>
    {draft.tool==='google-transit'?<div className="qd-method-stations">
      {(['origin','destination'] as const).map(field=>{
        const label=field==='origin'?'起点':'终点';
        return <div className="qr-labelled-place" key={field}>{label}
          <SinglePlaceField label={label} value={draft[field]} place={stop(field)} placeholder={field==='origin'?'大阪站':'京都站'}
            change={(text,p)=>change({[field]:text},{...points,[field]:p})}/>
        </div>;
      })}
    </div> : draft.tool === 'google-search' ? <label>搜索词<textarea aria-label="搜索词" rows={2} maxLength={2000}
      placeholder="奈良井宿 観光案内" value={draft.query} onChange={e=>change({query:e.target.value})}/></label> :
      <MethodStepsEditor steps={steps} onChange={next=>change({steps:next, query:''})}/>}
    </>}
    <label>需要取得<textarea aria-label="需要取得" rows={2} maxLength={2000} placeholder={draft.tool==='google-transit'?'线路、发到时刻与换乘站':'案内名称、营业时间与原始链接'}
      value={draft.output} onChange={e=>change({output:e.target.value})}/></label>
    {inputs.length>0 && <details className="qd-method-inputs"><summary>读取上游 · {inputs.length}</summary>
      {inputs.map(edge=><p key={edge.id}><strong>{title(edge.from)}</strong> · {edge.label||'节点内容'}{edge.detail && <small>{edge.detail}</small>}</p>)}
    </details>}
    <div className="qd-method-actions">
      {url && <a href={url} target="_blank" rel="noreferrer">{draft.tool==='google-transit'?'打开地图':'打开搜索'} ↗</a>}
      {!writing && <button ref={recordButton} type="button" onClick={()=>{setText('');setCitation('');setError('');setWriting(true);}}>记录结果</button>}
    </div>
    {writing && <div className="qd-method-manual">
      <label>核对结果<textarea ref={recordText} aria-label="核对结果" rows={3} value={text} maxLength={10000} onChange={e=>setText(e.target.value)}/></label>
      <label>来源链接<textarea aria-label="来源链接" rows={1} value={citation} placeholder="每行一个网址" onChange={e=>setCitation(e.target.value)}/></label>
      <div className="qd-method-actions"><button type="button" disabled={!text.trim()} onClick={()=>void record()}>保存结果</button><button type="button" onClick={()=>{setWriting(false);setError('');}}>取消</button></div>
    </div>}
    {error && <p role="alert" className="qd-method-error">{error}</p>}
    {result && <section className="qd-method-output" aria-label="方法结果"><header><strong>{result.by==='agent'?'Agent 结果':'人工记录'}</strong>
      <time dateTime={result.at}>{new Date(result.at).toLocaleString(undefined,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time></header>
      <p>{result.text}</p>{result.sources.map((ref,i)=>methodSourceUrl(ref)?<a target="_blank" rel="noreferrer" key={ref} href={ref}>来源 {i+1} · {new URL(ref).hostname} ↗</a>:<small key={ref}>输入卡 · {title(ref.slice(5))}</small>)}
      <button type="button" onClick={()=>void persist({...latest.current,result:undefined},latest.current)}>移除结果</button>
    </section>}
  </section>;
}
