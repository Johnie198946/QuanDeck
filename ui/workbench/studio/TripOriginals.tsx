import {travelDropCue} from './travelDrop';
import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {useTripPlaces} from '../useTripPlaces';
import {LoadingDots} from '../../../src/components/ui/LoadingDots';
import { LoadingState } from '../../../src/components/ui/LoadingState';
import {lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {collectionFile} from '../projectSpaceCollectionData';
import {readMaterialFile} from '../readMaterialFile';
import {downloadMaterialFile} from '../MaterialPreview';
import {refKey,tripProjectMaterials,unavailableMaterial,type TripProjectMaterial} from '../../../src/data/projections/tripProjectMaterials';
import {currentTripMaterial,unlinkTripMaterial} from '../../../src/data/tripReferences';
import {ProjectReferenceButton,TripMaterialGlyph,TripProjectPicker,useTripProject} from './TripProjectPicker';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import type {PreviewPage} from '../../../src/components/runtime/PdfPreview';
import {KNOWLEDGE_FILES} from '../../../src/data/knowledgeNotes';
import {readNoteFilePreview} from '../../../src/data/noteFilePreview';
import {downloadOutputFile,fileSize} from '../../../src/data/outputFiles';
import {archiveTripOriginal,attachTripPlace,collectTripOriginal} from '../../../src/data/studioStore';
import {NoteImage} from '../../../src/components/knowledge/NoteMedia';
import {DeferredNoteImage} from '../../../src/components/knowledge/NoteThumbnail';
import {guideLink,type GuidePreview,attachedPlaces,recognitionContext,type TripOriginal} from '../../../src/data/tripMaterials';
import {placeItem,type StudioPlace} from '../../../src/data/travelStudio';
import {plannedVisits} from '../../../src/data/studioSchedule';
import {capturePlaces,captureQuery,tripShare} from '../../../src/data/tripCatalog';
import {postCards} from '../../../src/data/tripPlaceCapture';
import {postRows,selectedPostRows,type PostSelection} from '../../../src/data/placePhotoMatch';
import {PostBoard,albumIds} from './PostBoard';
import {desktopHost} from '../../../src/integration/desktop';
import {PlaceCover} from './Pictures';
import {Favorite} from './PlaceFavorite';
import {publicImageLink} from '../../../src/data/publicImageLink';
import {message,useStudio} from './context';
import {StopPlacePicker} from './StopPlacePicker';
import './trip-originals.css';

const PdfPreview=lazy(()=>import('../../../src/components/runtime/PdfPreview'));
const kind={pdf:'PDF',text:'摘录',link:'网页',image:'图片'};

async function localText(file:File){
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(/\.pdf$/i.test(file.name)){
    const {pdfExcerpt}=await import('../../../src/components/runtime/PdfPreview');
    const excerpt=await pdfExcerpt(bytes).catch(()=>undefined);
    if(excerpt?.text)return excerpt;
  }
  return desktopHost()?.travelUploadText?.(bytes);
}

// Superseded results must never attach to a replacement file. A user can
// always store the original without waiting for OCR or using an Agent.
function useLocalText(file?:File){
  const [result,finish]=useState<{file:File;text:string;partial:boolean}>();
  useEffect(()=>{
    if(!file){finish(undefined);return}
    let active=true;
    void localText(file).catch(()=>undefined).then(value=>{
      if(active)finish({file,text:value?.text??'',partial:value?.partial??false});
    });
    return ()=>{active=false};
  },[file]);
  return file&&result?.file===file?result:undefined;
}

function useGuide(url?:string){
  const [attempt,retry]=useState(0);
  const [result,finish]=useState<{url:string;attempt:number;value?:GuidePreview;error?:string}>();
  useEffect(()=>{
    if(!url){finish(undefined);return}
    let active=true;
    const timer=window.setTimeout(async()=>{
      const read=desktopHost()?.readTripGuide;
      if(!read){finish({url,attempt,error:'请在新版桌面客户端中读取攻略。'});return}
      try{
        const value=await read(url);
        if(active)finish({url,attempt,value});
      }catch{
        if(active)finish({url,attempt,error:'未能读取公开图文。请检查网络和链接，或粘贴原文。需要登录或验证的页面无法自动导入。'});
      }
    },350);
    return ()=>{active=false;window.clearTimeout(timer)};
  },[url,attempt]);
  const current=result?.url===url&&result?.attempt===attempt?result:undefined;
  return {preview:current?.value,error:current?.error,loading:!!url&&!current,retry:()=>retry(i=>i+1)};
}

export function TripCollector({close,initial='',saved,guide=false}:{close:()=>void;initial?:string;saved?:()=>void;guide?:boolean}){
  const {note,go,notify,places,plan,studio}=useStudio();
  const isLink=guide||!!guideLink(initial)||/^https?:\/\/\S+$/i.test(initial);
  const share=tripShare(initial);
  const [body,text]=useState(isLink?share?.hint.title||'':initial),[url,link]=useState(isLink?share?.url||initial:'');
  const [file,choose]=useState<File>();
  const [manual,write]=useState(false);
  const href=guideLink(url);
  const local=useMemo(()=>!!href&&places.some(p=>p.point.openSource===href),[href,places]);
  const quick=!!href&&(local||!guide&&!!tripShare(url));
  const [requested,request]=useState('');
  const auto=!file&&!manual&&(!quick||requested===url||!local&&!body)&&(guide||!!href&&(!body||requested===url)&&!/\/maps(?:\/|$)|maps\.app\.goo\.gl/iu.test(href));
  const {preview,error,loading,retry}=useGuide(auto?href:undefined);
  const extracted=useLocalText(file);
  const reading=!!file&&!extracted;
  const content=preview?.body??body;
  const target=href||url;
  const detected=preview?.title||extracted?.text||'';
  // Bind to the versions shown at recognition. A late save must never pick
  // new targets after a different editor modified or removed a card.
  const post=useMemo(()=>{
    if(!preview||tripShare(target)?.site!=='小红书')return;
    const entries=postCards(preview);
    if(entries.length>1)return {rows:postRows(entries,places,target,note.attachments),brief:studio.briefRevision,membership:studio.membershipRevision};
  },[preview,target]);
  const [selection,change]=useState<PostSelection>({});
  const [matching,match]=useState(false);
  const chosen=post&&selectedPostRows(post.rows,selection,albumIds(preview));
  const lookup=useTripPlaces(loading||post?'':captureQuery(content,target,detected),'','material');
  const matches=useMemo(()=>post?[]:capturePlaces(content,target,detected,places,lookup.rows),
    [content,target,detected,places,lookup.rows,post]);
  const [skipped,skip]=useState<string[]>([]);
  const label=(p:StudioPlace)=>JSON.stringify([p.name,p.region]);
  const cards=matches.map(label).filter(key=>!skipped.includes(key));
  const [picking,pick]=useState(false);
  const project=useTripProject();
  const [warning,flag]=useState(''),[saving,wait]=useState(false);
  const picker=useRef<HTMLInputElement>(null),pending=useRef(false);
  function files(list:FileList|null){
    if(guide||saving||!list?.length)return;
    if(list.length>1){flag('每次保存一份原件，方便分别识别。');return}
    const selected=list[0];
    if(/\.(?:txt|md)$/i.test(selected.name)){
      if(selected.size>200000){flag('文字文件过大，请选择一段摘录');return}
      wait(true);
      void selected.text().then(value=>{
        if(!value.trim()||value.includes('\u0000')||value.length+body.length+1>50000)throw Error('请上传不超过 50,000 字的纯文本摘录');
        text([body,value].filter(Boolean).join('\n'));flag('');
      }).catch(e=>flag(message(e))).finally(()=>wait(false));
      return;
    }
    if(!selected.size||selected.size>25*1024*1024||!(/\.(?:pdf|png|jpe?g|webp)$/i.test(selected.name))){
      flag('请选择 25 MB 以内的 PDF、PNG、JPEG 或 WebP 文件。');return;
    }
    choose(selected);skip([]);flag('');
  }
  async function submit(){
    if(pending.current||saving||matching||auto&&!preview)return;
    pending.current=true;wait(true);
    try{
      const result=await collectTripOriginal(note.id,{body:content,url:target,file,guide:preview,detected:extracted?.text,
        ...post&&chosen?{post:{...post,rows:chosen}}:{cards:matches.length?cards:undefined}});
      saved?.();close();go('sources');
      const total=result.studio?.collected?.[0].placeKeys?.length;
      notify(preview?'攻略已保存到素材，含 '+preview.images.length+' 张图片'+(total?'，已关联 '+total+' 张地点卡':''):total?'已关联 '+total+' 张地点卡，现有行程未改动':'已保存素材，打开原件可继续识别地点');
    }catch(e){flag(message(e));pending.current=false;wait(false)}
  }
  if(picking)return <TripProjectPicker close={()=>pick(false)} done={()=>{close();go('sources')}}/>;
  return <ModalDialog className="qds-modal qds-add-source qds-collect" aria-label={guide?'导入攻略':'添加素材'} onDismiss={close}
    initialFocus={guide?'input':'textarea'} busy={saving} dismissOnBackdrop>
    <form onSubmit={e=>{e.preventDefault();void submit()}} {...travelDropCue('source')} onDragOver={e=>e.preventDefault()}
      onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();files(e.dataTransfer.files)}}}
      onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();files(e.clipboardData.files)}}}>
      <header><b>{guide?'导入攻略':'添加素材'}</b><DialogCloseButton label="关闭" onClick={close}/></header>
      {!guide&&project&&!file&&!body&&!url&&<button type="button" className="qds-action" onClick={()=>pick(true)}><Icon name="folder" size={15}/>从项目资料引用</button>}
      <input type="text" inputMode="url" value={url} aria-label="网页链接" autoComplete="off" disabled={saving} maxLength={8192}
        onChange={e=>{link(e.target.value);flag('');skip([]);change({});if(!body)write(false)}} placeholder={guide?'粘贴攻略链接或分享口令':'原网页或地图链接（选填）'}/>
      {auto&&<>
        {!url.trim()&&<span className="qds-meta">粘贴公开链接后，自动读取标题、正文和图片。</span>}
        {!!url.trim()&&!href&&<span role="alert">请粘贴一条可公开访问的网页链接。</span>}
        {loading&&<span role="status" className="qds-meta"><LoadingDots/>正在读取标题、正文和图片…</span>}
        {quick&&!error&&!preview&&<button type="button" className="qds-text" onClick={()=>write(true)}>先存链接或手动摘录</button>}
        {error&&<div className="qds-guide-error"><p role="alert">{error}</p>
          <button type="button" className="qds-text" onClick={retry}>重新读取</button>
          <button type="button" className="qds-text" onClick={()=>write(true)}>手动摘录或仅存链接</button>
        </div>}
        {preview&&<div className="qds-guide-preview">
          <strong>{preview.title}</strong>
          <small role="status">{preview.summary?'网页摘要':'已读取'} · {preview.body.length} 字 · {preview.images.length} 张图片{preview.partial?' · 部分内容未能导入':''}</small>
          {!post&&!!preview.images.length&&<div className="qds-guide-images">{preview.images.map((src,i)=><img key={i} src={src} alt={'攻略配图 '+(i+1)}/>)}</div>}
          {post?<details><summary>查看原文和配图</summary><p className="qds-captured-text">{preview.body}</p>
            <div className="qds-guide-images">{preview.images.map((src,i)=><img key={i} src={src} alt={'攻略配图 '+(i+1)}/>)}</div>
          </details>:preview.body&&<p className="qds-captured-text" tabIndex={0}>{preview.body}</p>}
        </div>}
        {post&&<PostBoard key={target} entry="guide" rows={post.rows} album={preview} selection={selection} change={change}
          busy={matching} setBusy={match} saving={saving}/>}
      </>}
      {!auto&&quick&&!file&&<button type="button" className="qds-text" onClick={()=>{write(false);request(url)}}>读取公开页面</button>}
      {!auto&&<textarea value={body} onChange={e=>text(e.target.value)} rows={4} maxLength={50000} aria-label="素材内容" placeholder="粘贴摘录，或写下想去的地方"/>}
      {!guide&&!auto&&<>
      <input ref={picker} hidden type="file" accept=".txt,.md,application/pdf,image/png,image/jpeg,image/webp" aria-label="添加原件"
        onChange={e=>{files(e.currentTarget.files);e.currentTarget.value=''}}/>
      {file?<div className="qds-section-head"><span>{file.name} · {fileSize(file.size)}</span>
        <button type="button" className="qds-icon" aria-label="取消附件" onClick={()=>choose(undefined)}><Icon name="close" size={15}/></button></div>:
        <button type="button" className="qds-drop-original" disabled={saving} onClick={()=>picker.current?.click()}><Icon name="attachment" size={16}/>拖放或选择 PDF、图片、TXT、Markdown</button>}
      </>}
      {reading&&<span className="qds-meta" role="status"><LoadingDots/>正在本机识别文字，也可以先保存原件…</span>}
      {extracted?.partial&&extracted.text&&<span className="qds-meta">已识别部分文字，请核对地点。</span>}
      {lookup.status&&<span className="qds-meta" role="status">{lookup.status}，可先保存原件</span>}
      {(!auto||preview)&&matches.length>0?<div className="qds-import-choices">
        <span className="qds-meta" role="status">识别到 {matches.length} 处，选择要保留的地点</span>
        <div>{matches.map(p=>{
          const day=plannedVisits(plan,p.key)[0]?.day??-1;
          const state=day>=0?'已排第 '+(day+1)+' 天':studio.favorites.includes(p.key)?'已想去':'未安排';
          return <button type="button" key={label(p)} aria-pressed={cards.includes(label(p))}
            onClick={()=>skip(old=>old.includes(label(p))?old.filter(k=>k!==label(p)):[...old,label(p)])}>
            <Icon name={cards.includes(label(p))?'check-circle':'plus'} size={15}/><span>{p.name}</span><small>{state}</small>
          </button>;
        })}</div>
      </div>:!lookup.status&&!auto&&!guide&&!reading&&(file||url.trim()||body.trim())&&<span className="qds-meta">{file&&!extracted?.text?'本机未能读出文字。':'地点库暂未匹配。'}可粘贴摘录，或保存后手动关联地点。</span>}
      {warning&&<p role="alert">{warning}</p>}
      <footer><span>{auto?'保存到本次旅行的素材':'保存后再选日期'}</span><button type="submit" disabled={saving||matching||auto&&!preview||!file&&!body.trim()&&!url.trim()} className="qr-primary-action">{chosen?.length?'保存攻略和 '+chosen.length+' 张卡片':auto?'保存攻略':cards.length?'保存并生成 '+cards.length+' 张卡片':'保存原件'}</button></footer>
    </form>
  </ModalDialog>;
}

function OriginalReader({source,close,mark,material,confirm}:{source:TripOriginal;close:()=>void;mark:boolean;material?:TripProjectMaterial;confirm:(s:string)=>void}){
  const {note,studio,places,ask,busy,go,open}=useStudio();
  const {api}=useWorkdeck(),ref=source.projectRef;
  const unavailable=!!ref&&!material;
  const file=ref?material?.file:note.attachments.find(f=>f.id===source.fileId);
  const [excerpt,setExcerpt]=useState<string>();
  const body=excerpt??source.body;
  const [image,preview]=useState<{url:string;blob:Blob}>();
  const [pdf,show]=useState<Uint8Array>();
  const [page,changePage]=useState<PreviewPage>();
  const [mode,set]=useState<'read'|'search'|'review'|'archive'>(mark?'search':'read');
  const [issue,warn]=useState(''),[saving,wait]=useState(false);
  const [text,edit]=useState(''),[picture,select]=useState<string>();
  const alive=useRef(true);
  const url=publicImageLink(source.url);
  const links=attachedPlaces(studio,places,source);
  useEffect(()=>{
    alive.current=true;
    let active=true,local='';
    const read=async()=>{
      if(!ref)return readNoteFilePreview(note.id,file!);
      const {row}=await currentTripMaterial(api,note.id,source);
      if(!row.file)throw Error(unavailableMaterial);
      return readMaterialFile(collectionFile(ref.projectId,row.item,row.file));
    };
    if(file)void read().then(v=>{
      if(!active)return;
      if(v.kind==='image'){
        const blob=new Blob([new Uint8Array(v.bytes)],{type:v.mime});
        local=URL.createObjectURL(blob);preview({url:local,blob});
      }else if(v.kind==='pdf')show(new Uint8Array(v.bytes));
      else if(v.kind==='text')setExcerpt(v.text);
      else warn('这份文件暂时无法预览，可下载原件。');
    }).catch(e=>{if(active)warn(message(e))});
    return ()=>{active=false;alive.current=false;if(local)URL.revokeObjectURL(local)};
  },[note.id,file?.id]);
  async function act(save:()=>Promise<unknown>,label:string){
    if(saving)return;
    wait(true);
    try{await save();if(alive.current){close();confirm(label)}}
    catch(e){if(alive.current){warn(message(e));wait(false)}}
  }
  async function review(){
    if(saving)return;
    wait(true);warn('');
    try{
      let data:string|undefined;
      if(image){
        if(image.blob.size>8*1024*1024)throw Error('识别图片上限为 8 MB，请另存裁剪后的图片。');
        data=await new Promise<string>((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve(String(reader.result));
          reader.onerror=()=>reject(Error('图片读取失败，请重新打开。'));
          reader.readAsDataURL(image.blob);
        });
      }
      if(page&&!page.text.trim())data=page.canvas.toDataURL('image/jpeg',.88);
      if(!alive.current)return;
      select(data);
      edit([body,url&&url!==body.trim()?url:'',page?.text].filter(Boolean).join('\n').slice(0,4800));
      set('review');
    }catch(e){warn(message(e))}finally{wait(false)}
  }
  async function download(){
    if(!file)return;
    if(!ref)return downloadOutputFile(KNOWLEDGE_FILES,file);
    const {row}=await currentTripMaterial(api,note.id,source);
    if(!row.file)throw Error(unavailableMaterial);
    return downloadMaterialFile(collectionFile(ref.projectId,row.item,row.file));
  }
  async function send(){
    if(saving||busy)return;
    wait(true);
    try{
      recognitionContext(source,text,!!picture);
      if(ref)await currentTripMaterial(api,note.id,source);
      if(alive.current)ask('ideas','从我选的素材中识别具体地点，整理成可加入行程的地点卡片。只列有依据的地点，最多三处。',
      picture?[picture]:undefined,{original:{id:source.id,excerpt:text},updateView:'sources',onSaved:()=>{if(alive.current){close();go('ideas')}}});
    }catch(e){warn(message(e))}finally{wait(false)}
  }
  function attach(p:StudioPlace){
    if(links.some(l=>l.key===p.key)){warn('这份原件已关联该地点。');return}
    void act(()=>attachTripPlace(note.id,source.id,p),'已关联「'+p.name+'」，可在想法和探索中查看');
  }
  const ready=!unavailable&&(!(source.fileId||file)||!!image||!!page||!!excerpt);
  const initial=!file&&source.body.length<70&&!/[\n。！？]/.test(source.body)?source.body.trim():'';
  return <ModalDialog className="qds-modal qds-original-reader" aria-label="素材原件" onDismiss={close} busy={saving} dismissOnBackdrop>
    <header><strong>{mode==='review'?'确认识别内容':mode==='search'?'关联地点':source.title}</strong><DialogCloseButton label="关闭" onClick={close}/></header>
    <div className="qds-dialog-scroll">
      {mode==='read'&&<>
        {unavailable&&<p role="alert">{unavailableMaterial}</p>}
        {material&&<small>引用自本项目的「资料收藏」</small>}
        {file&&!image&&!pdf&&excerpt===undefined&&!issue&&<LoadingState>正在读取原件</LoadingState>}
        {image&&<img src={image.url} alt={source.title}/>}
        {pdf&&file&&<Suspense fallback={<LoadingState>正在读取 PDF</LoadingState>}><PdfPreview bytes={pdf} name={file.name} onPage={changePage}/></Suspense>}
        {file&&<button type="button" className="qds-text" onClick={()=>void download().catch(e=>warn(message(e)))}>
          <Icon name="attachment" size={14}/>下载原件 · {fileSize(file.size)}</button>}
        {source.fileId&&!file&&<p role="alert">未找到这份原件，仍可查看已关联的地点。</p>}
        {source.guide&&<>
          <small>{source.guide.summary?'网页摘要':'网页攻略'} · {source.guide.imageIds.length} 张图片{source.guide.partial?' · 部分内容':''}</small>
          {!!source.guide.imageIds.length&&<div className="qds-guide-images">{source.guide.imageIds.map(id=>{
            const photo=note.attachments.find(f=>f.id===id);
            return photo?<NoteImage key={id} noteId={note.id} file={photo}/>:<small key={id}>图片已移除</small>;
          })}</div>}
        </>}
        {body&&<p className="qds-captured-text">{body}</p>}
        {url&&<a href={url} target="_blank" rel="noreferrer">打开 {new URL(url).hostname} ↗</a>}
        {links.map(p=><button className="qds-action" type="button" key={p.key} onClick={()=>{close();open(p)}}><Icon name={placeIcon(p.point.kind||p.kind,p.name)} size={14}/>{p.name}</button>)}
      </>}
      {mode==='search'&&<><StopPlacePicker initial={initial} label="查找素材中的地点" onChoose={attach}/>
        <p className="qds-captured-text">{body||source.title}</p></>}
      {mode==='review'&&<>
        {picture&&<img src={picture} alt="交给 Agent 的图片"/>}
        <textarea aria-label="交给 Agent 的选段" rows={7} maxLength={4800} value={text} onChange={e=>edit(e.target.value)} placeholder="可补充地点线索"/>
        <small>{page?'第 '+page.page+' 页 · ':''}仅发送上方{picture?'图片和':''}选段，可编辑至 4,800 字。{picture?'读图需要连接 Codex。':''}</small>
      </>}
      {mode==='archive'&&<p>{ref?'只解除这篇笔记的引用，项目原件和已排的行程保留。':'原件会移到「已收起」。已加入行程、想去和对话的地点保留。'}</p>}
      {issue&&<p role="alert">{issue}</p>}
    </div>
    <footer>
      {mode==='read'?<>
        <button type="button" className="qds-text" onClick={()=>set('archive')}>{ref?'解除引用':'收起原件'}</button>
        <button type="button" className="qds-action" disabled={unavailable} onClick={()=>set('search')}>关联地点</button>
        {!source.guide&&<button type="button" disabled={busy||saving||!ready} className="qr-primary-action" onClick={()=>void review()}>{pdf?'识别这一页':'让 Agent 识别'}</button>}
      </>:<>
        <button type="button" className="qds-action" onClick={()=>{set('read');warn('')}}>返回原件</button>
        {mode==='review'&&<button type="button" disabled={busy||saving} className="qr-primary-action" onClick={send}>发送并识别地点</button>}
        {mode==='archive'&&(ref?<button type="button" disabled={saving} className="qds-action" onClick={()=>void act(()=>unlinkTripMaterial(note.id,source),'已解除引用，项目原件保留')}>确认解除引用</button>:
          <button type="button" disabled={saving} className="qds-action" onClick={()=>void act(()=>archiveTripOriginal(note.id,source.id,true),'已收起，可在素材页恢复')}>确认收起</button>)}
      </>}
    </footer>
  </ModalDialog>;
}

export function TripOriginals({compact=false}:{compact?:boolean}){
  const {note,studio,library,places,open,arrange,notify,addMaterial,go,plan,showDay}=useStudio();
  const project=useTripProject();
  const linkedItems=useMemo(()=>{
    const refs=new Set(studio.collected?.flatMap(c=>c.projectRef?[c.projectRef.itemId]:[]));
    return refs.size?tripProjectMaterials(library,note,project,refs):new Map<string,TripProjectMaterial>();
  },[studio.collected,library,note,project]);
  const resolve=(c:TripOriginal)=>c.projectRef?linkedItems.get(refKey(c.projectRef)):undefined;
  const [reading,read]=useState<{id:string;mark:boolean}>();
  const [notice,confirm]=useState('');
  useEffect(()=>{
    if(!notice)return;
    const cancel=window.setTimeout(()=>confirm(''),4000);
    return ()=>window.clearTimeout(cancel);
  },[notice]);
  const [filter,find]=useState('');
  const all=(studio.collected??[]).map(c=>{
    if(!c.projectRef)return c;
    const row=resolve(c);
    return {...c,title:row?.title??'项目资料已失效',body:row?.body??'',url:row?.url};
  }),live=all.filter(c=>!c.archived),archived=all.filter(c=>c.archived);
  const source=live.find(c=>c.id===reading?.id);
  if(compact&&!live.length)return null;
  const entries=compact?live.slice(0,3):live.filter(c=>!filter.trim()||
    [c.title,c.url,c.body,...attachedPlaces(studio,places,c).map(p=>p.name)].join(' ').toLowerCase().includes(filter.trim().toLowerCase()));
  return <section className="qds-originals" data-compact={compact||undefined} aria-label={compact?'收集的想法':'素材收集站'}>
    <div className="qds-heading">{compact?<h3>我的收藏 · {live.length}</h3>:<h2>素材收集站</h2>}
      <div className="qds-actions">
        {compact?<button className="qds-text" type="button" onClick={()=>go('sources')}>全部素材<Icon name="chevron-right" size={13}/></button>:<>
          <ProjectReferenceButton done={()=>find('')}/>
          <button className="qr-primary-action" type="button" onClick={addMaterial}><Icon name="plus" size={15}/>添加素材</button>
        </>}
      </div>
    </div>
    {notice&&<p className="qds-material-notice" role="status"><Icon name="check-circle" size={15}/>{notice}</p>}
    {!compact&&live.length>3&&<input type="search" aria-label="搜索素材" placeholder="搜索原文、文件名或地点" value={filter} onChange={e=>find(e.target.value)}/>}
    {!live.length&&<div className="qds-empty">
      <Icon name="attachment" size={24}/><h3>把旅行资料放在一起</h3>
      <p>可添加网页、摘录、图片或 PDF，也能在原件里关联地点。</p>
    </div>}
    {!!live.length&&!entries.length&&<p>没有找到匹配的素材。</p>}
    <div className="qds-original-grid">{entries.map(c=>{
      const linked=attachedPlaces(studio,places,c);
      const material=resolve(c),missing=!!c.projectRef&&!material;
      const file=material?.file??(!c.projectRef&&c.fileId?note.attachments.find(f=>f.id===c.fileId):undefined);
      const cover=c.guide&&note.attachments.find(f=>f.id===c.guide?.imageIds[0]);
      const type=c.guide?'攻略 · '+c.guide.imageIds.length+' 张图片':file?.name.split('.').at(-1)?.toUpperCase()||kind[c.kind];
      const meta=missing?'原件已更改或移除':[
        c.projectRef?'项目资料':'本篇笔记',type,file&&fileSize(file.size)
      ].filter(Boolean).join(' · ');
      const date=new Date(c.at).toLocaleDateString('zh-CN',{month:'short',day:'numeric'});
      return <div key={c.id} className="qds-original-card">
        <button className="qds-original-open" type="button" onClick={()=>read({id:c.id,mark:false})}
          title={(missing?'查看引用':'查看与识别')+' · '+c.title} aria-haspopup="dialog">
          {cover?<DeferredNoteImage noteId={note.id} file={cover} alt="" className="qds-guide-cover" thumbnail/>:<TripMaterialGlyph kind={c.kind} unavailable={missing}/>}
          <span className="qds-original-copy">
            <strong>{c.title}</strong>
            <span>{meta}{compact&&' · '+date}</span>
            {!compact&&c.body&&c.title!==c.body&&<small>{c.body.slice(0,170)}</small>}
          </span>
          {!compact&&<time dateTime={c.at}>{date}</time>}
          <Icon name="chevron-right" size={14}/>
        </button>
        {linked.map(p=>{
          const day=plannedVisits(plan,p.key)[0]?.day??-1;
          return <div className="qds-original-link" key={p.key}>
            <button type="button" className="qds-text" onClick={()=>open(p)}>{compact?<Icon name={placeIcon(p.point.kind||p.kind,p.name)} size={14}/>:<PlaceCover place={p}/>}<span>{p.name}</span></button>
            {!compact&&<><Favorite place={p}/>
              {day>=0?<button type="button" className="qds-text" onClick={()=>showDay(day)}>第 {day+1} 天<Icon name="chevron-right" size={14}/></button>:
                <button type="button" className="qds-action" aria-label={'安排行程 '+p.name} onClick={()=>arrange(placeItem(p))}>加入行程</button>}
            </>}
          </div>;
        })}
        {!linked.length&&!compact&&!missing&&<button type="button" className="qds-action" onClick={()=>read({id:c.id,mark:false})}>{c.guide?'查看攻略':'查看并识别地点'}</button>}
        {!linked.length&&!compact&&!c.projectRef&&c.kind==='text'&&c.body.trim().length<48&&
          <button type="button" className="qds-text" onClick={()=>read({id:c.id,mark:true})}>
            <Icon name="map-pin" size={14}/>关联地点</button>}
      </div>;
    })}</div>
    {!compact&&!!archived.length&&<details className="qds-material-history"><summary>已收起 · {archived.length}</summary>
      {archived.map(c=><div className="qds-section-head" key={c.id}><span>{c.title}</span>
        <button type="button" className="qds-text" onClick={()=>void archiveTripOriginal(note.id,c.id,false).catch(e=>notify(message(e),true))}>恢复</button></div>)}
    </details>}
    {source&&<OriginalReader source={source} confirm={compact?notify:confirm} material={resolve(source)} key={source.id+':'+!!resolve(source)} mark={!!reading?.mark} close={()=>read(undefined)}/>}
  </section>;
}
