import {useEffect,useId,useMemo,useRef,useState,type Dispatch,type SetStateAction} from 'react';
import {useChatConnection} from '../../../src/components/chat/ChatAgent';
import {Icon} from '../../../src/components/ui/Icon';
import {AgentHalo} from '../../../src/components/ui/AgentHalo';
import {placeTitle} from '../../../src/data/tripPlaceCapture';
import {autoMatch,keepChosen,photoSelection,selectedPostRows,type PhotoMatchSource,type PostRow,type PostSelection} from '../../../src/data/placePhotoMatch';
import {requestPlacePhotos} from '../../../src/data/placePhotoMatchStore';
import {message,useStudio} from './context';
import './post-board.css';

export type Album=PhotoMatchSource&{images?:string[]};
export function albumIds(album?:Album){
  return album?.photoIds??album?.images?.map((_,i)=>'web-'+i)??[];
}
type BoardProps={
  entry:'place'|'guide';rows:PostRow[];album?:Album;selection:PostSelection;change:Dispatch<SetStateAction<PostSelection>>;
  saving:boolean;busy:boolean;setBusy:(busy:boolean)=>void;
};

export function PostBoard({entry,rows,album,selection,change,saving,busy,setBusy}:BoardProps){
  const {note}=useStudio(),agent=useChatConnection();
  const [opened,open]=useState('');
  const [issue,warn]=useState('');
  const id=useId(),job=useRef<AbortController|undefined>(undefined);
  const ids=useMemo(()=>albumIds(album),[album]),images=album?.images??[];
  const selected=selectedPostRows(rows,selection,ids);
  const allShared=!selection.matches&&selection.all!=='none'&&!Object.keys(selection.manual??{}).length&&
    selected.every(r=>r.photos.length===ids.length);
  const unused=ids.filter((_,i)=>!selected.some(row=>row.photos.includes(i)));
  const matches=selection.matches?.filter(m=>ids.includes(m.photo));
  useEffect(()=>()=>{
    if(job.current){job.current.abort();job.current=undefined;setBusy(false)}
  },[album?.matchKey,note.id,note.revision,agent,setBusy]);
  async function match(){
    if(job.current){job.current.abort();return}
    const control=new AbortController();
    warn('');job.current=control;setBusy(true);
    try{
      const result=await requestPlacePhotos(note,entry,selected,album??{},agent,control.signal);
      if(job.current===control&&!control.signal.aborted)change(old=>({...keepChosen(old,selected,ids),matches:result}));
    }catch(e){if(job.current===control)warn(control.signal.aborted?'已停止，保留原选择。':message(e))}
    finally{if(job.current===control){job.current=undefined;setBusy(false)}}
  }
  function choose(key:string,next?:string[]){
    change(old=>{
      const manual={...old.manual};
      if(next)manual[key]=next;else delete manual[key];
      return {...old,manual};
    });
  }
  const label=busy?'停止配图':'智能配图';
  return <div className="qds-post-board">
    {!!images.length&&<>
      <div className="qds-post-tools">
        <span>{allShared?'所选卡片共用 '+images.length+' 张原笔记配图':'原笔记配图 · '+images.length+' 张'}</span>
        <button type="button" aria-label={label} aria-describedby={id} disabled={saving||!selected.length}
          className="qds-match-button" onClick={()=>void match()}>
          {busy?<i aria-hidden="true"/>:<Icon name="sparkles" size={16}/>}
          <span role="tooltip">{label}</span>
        </button>
        <button type="button" disabled={busy||saving} className="qds-text" onClick={()=>{
          warn('');change(old=>({skip:old.skip,all:allShared?'none':'shared'}));
        }}>{allShared?'全部清空':'全部共用'}</button>
      </div>
      <span className="sr-only" id={id}>由当前 Agent 读取这些配图和所选地点，按画面线索分配图片，保留手选。</span>
      <div className="qds-post-status" role="status">
        {busy?'正在逐张核对画面，手选会保留。':issue||(
          matches?[(images.length-unused.length)+' 张已选',unused.length?unused.length+' 张待选':'',
            matches.length!==ids.length?'配图有变化，请核对':''].filter(Boolean).join(' · '):'')}
        {!busy&&!!matches&&<button type="button" className="qds-text" disabled={saving} onClick={()=>{
          warn('');change(old=>({...old,matches:undefined}));
        }}>撤销配图</button>}
      </div>
    </>}
    <div className="qds-post-entries">
      {rows.map(row=>{
        const {entry:{fields,subject},id:key,target,ambiguous}=row;
        const on=!ambiguous&&!selection.skip?.includes(key);
        const photos=photoSelection(selection,row,ids);
        const manual=!!selection.manual?.[key],expanded=on&&opened===key&&!!images.length;
        const evidence=matches?.filter(m=>m.place===key&&m.reason&&autoMatch(m)&&photos.includes(m.photo));
        const title=fields.name;
        return <article key={key} data-selected={on} data-matching={on&&busy||undefined}>
          <AgentHalo active={on&&busy}/>
          <div className="qds-post-row">
            <label>
              <input type="checkbox" checked={on} aria-label={'保存地点 · '+title} disabled={saving||busy||ambiguous}
                onChange={()=>change(old=>({...old,skip:on?[...old.skip??[],key]:old.skip?.filter(k=>k!==key)}))}/>
              <span><strong>{title}</strong>
                <small>{[subject.area,ambiguous?'有同名地点，请从原卡补充':target?'补到「'+placeTitle(target)+'」':'新建卡片'].filter(Boolean).join(' · ')}</small>
              </span>
            </label>
            {!!images.length&&on&&<button className="qds-pick-images" type="button" aria-expanded={expanded}
              aria-label={'选图 · '+title} onClick={()=>open(expanded?'':key)}>
              {expanded?'收起':manual?'手选':matches||row.previous?'已选':'选图'} {photos.length} <Icon name="chevron-down" size={13}/>
            </button>}
          </div>
          {fields.intro&&<p>{fields.intro}</p>}
          {(fields.hours||fields.address||fields.fee)&&<small>{[fields.address,fields.hours,fields.fee].filter(Boolean).join(' · ')}</small>}
          {on&&!!images.length&&<div className="qds-post-album" data-expanded={expanded}>
            {expanded&&<div className="qds-post-filters">
              <span>可重复选用</span>
              {manual&&<button type="button" disabled={saving} onClick={()=>choose(key)}>还原</button>}
              <button type="button" disabled={saving||photos.length===ids.length} onClick={()=>choose(key,ids)}>全选</button>
              <button type="button" disabled={saving||!photos.length} onClick={()=>choose(key,[])}>清空</button>
            </div>}
            {expanded?<div className="qds-post-grid" role="group" aria-label={title+' 的图片'}>
              {ids.map((photo,i)=>{
                const checked=photos.includes(photo),match=matches?.find(m=>m.photo===photo);
                const guess=match&&rows.find(r=>r.id===match.place)?.entry.fields.name;
                const hint=match&&[guess?(autoMatch(match)?'匹配到':'可能是')+guess:'待选',match.reason].filter(Boolean).join(' · ');
                return <button key={photo} type="button" aria-pressed={checked} disabled={saving}
                  aria-label={title+' · 第 '+(i+1)+' 张'} title={hint}
                  onClick={()=>choose(key,checked?photos.filter(k=>k!==photo):[...photos,photo])}>
                  <img alt="" src={images[i]}/><span>{i+1}</span><i>{checked&&<Icon name="check" size={13}/>}</i>
                </button>;
              })}
            </div>:<button type="button" className="qds-post-thumbs" aria-label={'查看配图 · '+title} onClick={()=>open(key)}>
              {photos.slice(0,5).map(photo=><img key={photo} alt="" src={images[ids.indexOf(photo)]}/>)}
              {photos.length>5&&<span>+{photos.length-5}</span>}
              {!photos.length&&<span>＋ 选择图片</span>}
            </button>}
            {expanded&&!!evidence?.length&&<small>{evidence.map(m=>'图 '+(ids.indexOf(m.photo)+1)+' · '+m.reason).join('　')}</small>}
          </div>}
        </article>;
      })}
    </div>
  </div>;
}
