import {LoadingDots} from '../ui/LoadingDots';
import {useEffect, useRef, useState} from 'react';
import {desktopHost} from '../../integration/desktop';
import type {MaterialRow,MaterialContent} from '../../integration/online';
import {ModalDialog,DialogCloseButton} from '../ui/ModalDialog';
import {Icon} from '../ui/Icon';
import './private-materials.css';

const fold=(s:string)=>s.normalize('NFKC').toLowerCase();
const filters=['全部','文档','图片','视频','音频'] as const;
const typeOf=(name:string)=>/\.(mp4|mov)$/i.test(name)?'视频':/\.(mp3|m4a|wav)$/i.test(name)?'音频':
  /\.(png|jpe?g|gif|webp|heic)$/i.test(name)?'图片':'文档';
const canRead=(name:string)=>/\.(mp4|mov|mp3|m4a|wav|png|jpe?g|gif|webp|md|txt|csv|json)$/i.test(name);
const login='请在「我的设置 → 数据管理 → 在线服务与加密同步」登录，查看自己上传的资料。';
const errorOf=(e:unknown)=>e instanceof Error?e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/,''):'未能读取，请稍后重试。';

export function PrivateMaterials({initial='',compact=false,inSettings=false}:{
  initial?:string;compact?:boolean;inSettings?:boolean
}){
  const [open,setOpen]=useState(false);
  if(!desktopHost()?.onlineCommand)return null;
  return <>
    <button type="button" className={inSettings?'qd-btn ghost':compact?'qds-icon':'qds-btn'}
      aria-label="查找我的资料" title="查找我的资料" onClick={()=>setOpen(true)}>
      <Icon name="folder" size={16}/>{!compact&&'我的资料'}
    </button>
    {open&&<Library initial={initial} close={()=>setOpen(false)}/>}
  </>;
}

function Library({initial,close}:{initial:string;close:()=>void}){
  const [files,setFiles]=useState<MaterialRow[]>([]);
  const [query,setQuery]=useState(initial),[kind,setKind]=useState<typeof filters[number]>('全部');
  const [busy,setBusy]=useState(true),[error,setError]=useState('');
  const [selected,show]=useState<{item:MaterialRow;data:MaterialContent}>();
  const [revision,reload]=useState(0);
  const sequence=useRef(0);
  const search=useRef<HTMLInputElement>(null);
  const opener=useRef<HTMLButtonElement|null>(null);
  const request=desktopHost()?.onlineCommand;
  useEffect(()=>{
    const step=++sequence.current;
    setBusy(true);setError('');setFiles([]);show(undefined);
    (async()=>{
      try{
        const status=await request?.({op:'status'});
        if(step!==sequence.current)return;
        if(!status?.signedIn)throw Error(login);
        const result=await request?.({op:'list'});
        if(step===sequence.current)setFiles(result?.files||[]);
      }catch(e){if(step===sequence.current)setError(errorOf(e));}
      finally{if(step===sequence.current)setBusy(false);}
    })();
    return ()=>{++sequence.current;};
  },[request,revision]);
  const read=async(item:MaterialRow,button:HTMLButtonElement)=>{
    if(busy||!request)return;
    const step=++sequence.current;
    opener.current=button;
    setBusy(true);setError('');
    try{
      const result=await request({op:'readMaterial',id:item.id,revision:item.revision});
      if(!result.material)throw Error('资料未返回，请刷新后重试。');
      if(step===sequence.current)show({item,data:result.material});
    }catch(e){
      const status=await request({op:'status'}).catch(()=>null);
      if(step!==sequence.current)return;
      if(!status?.signedIn)setFiles([]);
      setError(status?.signedIn?errorOf(e):login);
    }finally{if(step===sequence.current)setBusy(false);}
  };
  const tokens=fold(query.trim()).split(/\s+/).filter(Boolean);
  const rows=files.filter(f=>{
    const value=fold([f.name,f.project,f.labels,f.snippet].join(' '));
    return (kind==='全部'||typeOf(f.name)===kind)&&tokens.every(t=>value.includes(t));
  });
  const back=()=>{show(undefined);setError('');requestAnimationFrame(()=>opener.current?.focus())};
  return <ModalDialog className="qd-private-materials" aria-label="我的资料" onDismiss={selected?back:close} initialFocus={search}>
    <header>
      {selected&&<button type="button" className="qd-btn ghost" onClick={back} autoFocus>返回列表</button>}
      <h2>{selected?.item.name||'我的资料'}</h2>
      <DialogCloseButton label="关闭我的资料" onClick={close}/>
    </header>
    <div className="qd-private-list" hidden={!!selected}>
      <label><Icon name="search" size={17}/><input ref={search} type="search" placeholder="搜索地点、标签、文件名或正文摘要"
        aria-label="搜索我的资料" value={query} maxLength={120} onChange={e=>setQuery(e.currentTarget.value)}/></label>
      <div role="group" aria-label="资料类型">{filters.map(k=><button type="button" aria-pressed={kind===k} key={k}
        onClick={()=>setKind(k)}>{k}</button>)}
        <button type="button" disabled={busy} onClick={()=>reload(x=>x+1)}>刷新</button></div>
      <p>只在本机筛选加密索引。打开一项时解密原件，关键词不会发送给 Agent 或共享地点库。</p>
      <div role="status">{error||(busy?<><LoadingDots/>{files.length?'正在解密资料':'正在读取索引'}</>:!files.length?'暂无资料，可在「数据管理」中上传。':rows.length?'找到 '+rows.length+' 份资料':'没有匹配的资料。')}</div>
      <div className="qd-private-rows">
        {rows.map(file=><button type="button" key={file.id} disabled={busy||!canRead(file.name)}
          onClick={e=>void read(file,e.currentTarget)}>
          <Icon name={typeOf(file.name)==='图片'?'picture':typeOf(file.name)==='文档'?'document':'play'} size={20}/>
          <span><strong>{file.name}</strong>
            <small>{file.project} · {typeOf(file.name)} · {Math.ceil(file.size/1024)} KiB{file.labels?' · '+file.labels:''}</small>
            {file.snippet&&<small>{file.snippet.slice(0,140)}</small>}</span>
          <span>{canRead(file.name)?'查看':'请下载副本'}</span>
        </button>)}
      </div>
    </div>
    {selected&&<div className="qd-private-detail">
      <p>{selected.item.project} · 第 {selected.item.revision} 版 {selected.item.labels}</p>
      <Media content={selected.data} name={selected.item.name}/>
    </div>}
  </ModalDialog>;
}

function Media({content,name}:{content:MaterialContent;name:string}){
  const [failed,setFailed]=useState(false);
  if(failed)return <p role="alert">此设备无法预览，请从数据管理下载原件。</p>;
  const fail=()=>setFailed(true);
  if(content.type==='text')return <>{content.truncated&&<p>正在预览前 128 KiB，完整内容请下载副本。</p>}<pre tabIndex={0}>{content.text}</pre></>;
  if(content.type==='image')return <img src={content.src} alt={name} onError={fail}/>;
  if(content.type==='video')return <video controls preload="metadata" playsInline src={content.src} aria-label={name} onError={fail}/>;
  return <audio controls preload="metadata" src={content.src} aria-label={name} onError={fail}/>;
}
