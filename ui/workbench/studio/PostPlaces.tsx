import {useRef,useState,type RefObject,type Dispatch,type SetStateAction} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {saveTripPost} from '../../../src/data/studioStore';
import {placeTitle,type PostPlace} from '../../../src/data/tripPlaceCapture';
import {webPictures} from '../../../src/data/tripPlacePhotos';
import {postRows,selectedPostRows,type PostSelection} from '../../../src/data/placePhotoMatch';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {message,useStudio} from './context';
import {PostBoard,albumIds,type Album} from './PostBoard';

type Props={
  url:string;entries:PostPlace[];album?:Album;reading?:boolean;offline?:boolean;
  selection:PostSelection;change:Dispatch<SetStateAction<PostSelection>>;draftIssue?:boolean;
  scope:{brief?:number;membership?:number};place?:StudioPlace;
  formRef?:RefObject<HTMLFormElement|null>;done:(p:StudioPlace)=>void;
  retry:()=>void;back?:()=>void;discard?:()=>void;
};

export function PostPlaces({url,entries,album,reading,offline,selection,change,draftIssue,scope,place,formRef,done,retry,back,discard}:Props){
  const {note,places,notify}=useStudio();
  // Keep the exact versions the traveller saw when recognition completed.
  const [rows]=useState(()=>postRows(entries,places,url,note.attachments,place));
  const [saving,setSaving]=useState(false),[error,setError]=useState('');
  const [busy,setBusy]=useState(false),savingRef=useRef(false);
  const selected=selectedPostRows(rows,selection,albumIds(album));
  const linked=place&&selected.some(row=>row.target?.key===place.key);
  async function save(){
    if(savingRef.current||busy||!selected.length||reading)return;
    savingRef.current=true;setSaving(true);setError('');
    try{
      const saved=await saveTripPost(note.id,scope,url,selected,webPictures(album?.images??[],url));
      notify('已保存 '+saved.length+' 个地点到想去');
      done(saved.find(p=>p.key===place?.key)??saved[0]);
    }catch(e){savingRef.current=false;setSaving(false);setError(message(e))}
  }
  return <form className="qds-place-capture qds-post-places" aria-label="地点资料" ref={formRef}
    onSubmit={e=>{e.preventDefault();void save()}}>
    <div className="qds-capture-body">
      <div className="qds-capture-status">
        <strong>识别到 {rows.length} 个地点</strong>
        <button type="button" className="qds-text" disabled={saving||busy} onClick={retry}>重新识别</button>
      </div>
      <p className="qds-meta">每个地点保存为一张卡片，已有卡片只补空白项。{place&&!linked?'「'+placeTitle(place)+'」保持不变。':''}</p>
      {draftIssue&&<p role="alert">未能保留草稿，请在关闭前保存。</p>}
      {offline&&<p role="status">未能重新读取，已恢复上次识别的文字。</p>}
      {reading&&<p role="status">正在读取原笔记配图</p>}
      {!reading&&!album?.images?.length&&!offline&&<p className="qds-meta">未读到配图，可以先保存地点。</p>}
      <PostBoard entry="place" rows={rows} album={album} selection={selection} change={change} busy={busy} setBusy={setBusy} saving={saving}/>
      {error&&<span role="alert">{error}</span>}
    </div>
    <div className="qds-capture-actions">
      {back&&<button type="button" className="qds-text" onClick={back} disabled={saving}>更换链接</button>}
      {discard&&<button type="button" className="qds-text" onClick={discard} disabled={saving}>放弃草稿</button>}
      <button type="submit" className="qr-primary-action" disabled={saving||busy||!selected.length||reading}>
        <Icon name="check" size={15}/>{saving?'正在保存':'保存 '+selected.length+' 个地点'}
      </button>
    </div>
  </form>;
}
