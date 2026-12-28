import { LoadingState } from '../../../src/components/ui/LoadingState';
import {readKnowledge} from '../../../src/data/knowledgeStore';
import {editStudio} from '../../../src/data/studioStore';
import {useStudio,message} from './context';
import {useEffect,useState} from 'react';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import {publicImageLink} from '../../../src/data/outcomePictures';
import type {Studio} from '../../../src/data/travelStudio';

export type Clip=Studio['clips'][number];
export function AddMaterial({close,save,existing,photos,follow}:{follow?:boolean;close:()=>void;save:(clip:Clip)=>void;existing:Clip[];photos?:()=>void}){
  const [url,link]=useState(''),[memo,text]=useState(''),[warning,flag]=useState('');
  return <ModalDialog className="qds-modal qds-add-source" aria-label="添加素材" onDismiss={close} initialFocus="textarea" dismissOnBackdrop>
    <form onSubmit={e=>{
      e.preventDefault();
      const href=publicImageLink(url.trim());
      if(url.trim()&&!href){flag('请使用可公开访问的 HTTPS 链接');return}
      if(!href&&!memo.trim()){flag('写一段文字，或粘贴原网页链接');return}
      if(existing.some(c=>href?c.url===href:!c.url&&c.body===memo.trim())){flag('这份素材已添加');return}
      save({id:crypto.randomUUID(),addedAt:new Date().toISOString(),title:href?new URL(href).hostname:memo.trim().slice(0,22),body:memo.trim(),url:href||''});
    }}>
      <header><b>添加素材</b><button type="button" onClick={close} aria-label="关闭" className="qds-icon"><Icon name="close" size={17}/></button></header>
      {photos&&!memo&&!url&&<button type="button" className="qds-action" onClick={photos}><Icon name="picture" size={16}/>从本机选择照片，可多选</button>}
      <textarea value={memo} onChange={e=>text(e.target.value)} rows={4} maxLength={2000} aria-label="素材内容" placeholder={follow?"粘贴新收到的材料，或写下最新进展…":"记下想参考的细节…"}/>
      <input type="url" value={url} aria-label="网页链接" onChange={e=>link(e.target.value)} placeholder={follow?"来源链接（选填）":"粘贴游记、地图或视频链接"}/>
      {warning&&<p role="alert">{warning}</p>}
      <footer><span>{follow?'添加到笔记后，按跟进条件核对':'发送时会一同交给 Agent'}</span><button type="submit" className="qr-primary-action">添加</button></footer>
    </form>
  </ModalDialog>;
}

type Reference={id:string;title:string;body:string;updatedAt:string};
export function ChooseReference({close}:{close:()=>void}){
  const {note,studio,notify}=useStudio();
  const [query,search]=useState(''),[entries,ready]=useState<Reference[]>(),[issue,warn]=useState('');
  const [saving,busy]=useState(false);
  useEffect(()=>{
    let cancelled=false;
    void readKnowledge().then(lib=>{
      if(cancelled)return;
      ready(lib.notes.filter(n=>!n.archivedAt&&n.id!==note.id).map(n=>({id:n.id,title:n.title,
        body:n.body||n.studio?.seed||'',updatedAt:n.updatedAt})).filter(n=>n.body.trim()).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)));
    },e=>{if(!cancelled)warn(message(e))});
    return ()=>{cancelled=true};
  },[note.id]);
  const showing=entries?.filter(n=>(n.title+' '+n.body).toLowerCase().includes(query.toLowerCase().trim()));
  const add=async(n:Reference)=>{
    if(saving)return;
    busy(true);
    try{
      await editStudio(note.id,(_,s)=>{
        if(s.clips.some(c=>c.noteRef===n.id))throw Error('这篇笔记已经在素材里了');
        s.clips.push({id:crypto.randomUUID(),title:n.title||'未命名笔记',url:'',body:n.body.slice(0,2000),noteRef:n.id,addedAt:n.updatedAt});
      });
      notify('已引用笔记');close();
    }catch(e){warn(message(e));busy(false)}
  };
  return <ModalDialog className="qds-modal qds-reference" aria-label="引用笔记" onDismiss={close} initialFocus="input" busy={saving} dismissOnBackdrop>
    <header><strong>引用笔记</strong><DialogCloseButton label="关闭" onClick={close}/></header>
    <div className="qds-dialog-scroll">
      <div className="qds-fields"><input type="search" placeholder="查找标题、正文" aria-label="查找笔记" value={query} onChange={e=>search(e.target.value)}/></div>
      {issue&&<p role="alert">{issue}</p>}
      {!entries&&!issue&&<LoadingState>正在读取笔记</LoadingState>}
      {showing?.length===0&&<p>{query?'没有找到相关笔记。':'还没有其他含正文的笔记。'}</p>}
      {showing?.slice(0,60).map(n=>{
        const added=studio.clips.some(c=>c.noteRef===n.id);
        return <button key={n.id} type="button" onClick={()=>void add(n)} disabled={saving||added}>
          <span><strong>{n.title||'未命名笔记'}</strong><small>{n.body.slice(0,90)}</small></span><Icon name={added?'check':'plus'} size={15}/>
        </button>;
      })}
    </div>
    <footer>保存所选正文的前 2,000 字。下次提问时会附上素材摘要。</footer>
  </ModalDialog>;
}
