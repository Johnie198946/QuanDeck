import {travelDropCue} from './travelDrop';
import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type RefObject,type DragEvent} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {PlaceOrbit} from '../../../src/components/ui/LoadingState';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {saveTripPlace} from '../../../src/data/studioStore';
import {mapBatch,detailFields,fieldTitle,matchingPlace,pagePlace,placeClip,placeFold,samePlaceName,placeTitle,postPlace,checkedPlaceUrl,
  type PlaceClip,type PlaceDetails} from '../../../src/data/tripPlaceCapture';
import {openPlaceDraft,placeDraftKey} from '../../../src/data/placeLinkDraft';
import {shareTextLinks} from '../../../src/data/notePaste';
import type {PostSelection} from '../../../src/data/placePhotoMatch';
import {readDiscovery} from '../../../src/data/discoveryStore';
import {tripOwner} from '../../../src/data/tripContinuity';
import {useMapImport,type MapReading} from './useMapImport';
import {MapBatchTabs,MapImportPanel,MapImportWait} from './MapImportPanel';
import type {MapLink} from '../../../desktop/app/trip-map-link.mjs';
import {CaptureLocation} from './CaptureLocation';
import {CapturePhotos,droppedPictures,useCapturePhotos,type PhotoSelection} from './CapturePhotos';
import {PostPlaces} from './PostPlaces';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {desktopHost} from '../../../src/integration/desktop';
import {message,useStudio} from './context';
import './place-capture.css';

export type PlaceEditor={manual?:boolean;place?:StudioPlace;text?:string;files?:File[];saved?:(place:StudioPlace)=>void;routeSaved?:()=>void};
type Props=PlaceEditor&{mapReading?:MapReading;batch?:string[];onMapPaste?:(text:string)=>void;onMapPick?:(url:string)=>void;inline?:boolean;full?:boolean;formRef?:RefObject<HTMLFormElement|null>;done:(place:StudioPlace)=>void;
  dialogTitle?:(title?:string)=>void;replaceBatch?:(urls:string[])=>void;close?:()=>void};
const editable=[...detailFields,'coordinates'] as const;
const failed:PlaceClip={warning:'没读到公开资料，可以先填名字或粘贴原文。',fields:{}};

export function CreatePlaceButton({onClick,inline=false,label='建地点'}:{onClick:()=>void;inline?:boolean;label?:string}){
  return <button type="button" className="qds-action qds-create-place" onClick={onClick}
    aria-haspopup={inline?undefined:'dialog'} title="粘贴链接、拖入照片或手动填写">
    <Icon name="map-pin-plus" size={17}/>{label}
  </button>;
}

function readPage(url:string){
  const open=desktopHost()?.readTripGuide;
  const text=Promise.resolve().then(async()=>{
    if(!open)throw Error();
    const preview=await open(url,'place');
    const clip=pagePlace(preview,url);
    return {clip:{...clip,images:clip.warning?[]:preview.images,photoIds:preview.photoIds,matchKey:preview.matchKey},key:!clip.warning&&preview.photoKey};
  }).catch(()=>({clip:failed,key:undefined}));
  const complete=text.then(async({clip,key}):Promise<PlaceClip>=>{
    if(!key||!open)return clip;
    try{
      const {images,photoIds,matchKey}=await open(key,'place-images');
      return {...clip,images,photoIds,matchKey};
    }
    catch{return {...clip,imageIssue:true}}
  });
  return {text,complete};
}
function usePage(url?:string){
  const [attempt,setAttempt]=useState(0);
  const [result,show]=useState<{url:string;attempt:number;clip:PlaceClip;gallery?:boolean}>();
  const current=result?.url===url&&result?.attempt===attempt?result:undefined;
  const pending=useRef<{url:string;attempt:number;reading:ReturnType<typeof readPage>}|undefined>(undefined);
  function read(){
    if(!url)return;
    if(pending.current?.url===url&&pending.current.attempt===attempt)return pending.current.reading;
    const reading=readPage(url);
    pending.current={url,attempt,reading};
    return reading;
  }
  useEffect(()=>{
    if(!url)return;
    let live=true;
    const id=window.setTimeout(()=>{
      const job=read()!;
      void job.text.then(({clip,key})=>{if(live)show({url,attempt,clip,gallery:!!key})});
      void job.complete.then(clip=>{if(live)show({url,attempt,clip})});
    },250);
    return ()=>{live=false;window.clearTimeout(id)};
  },[url,attempt]);
  return {current:current?.clip,gallery:current?.gallery,loading:!!url&&!current,
    retry:()=>setAttempt(n=>n+1),read:()=>read()?.complete};
}

export function PlaceCapture({manual,place,files,text='',inline,full,formRef,done,mapReading,batch,onMapPaste,onMapPick,dialogTitle,replaceBatch,routeSaved,close}:Props){
  const {studio,note,places,notify,jobs}=useStudio();
  const [scope]=useState(()=>({brief:studio.briefRevision,membership:studio.membershipRevision,
    transient:!!place?.added&&!places.some(p=>p.key===place.key)}));
  const [draft]=useState(()=>!manual&&!inline&&!scope.transient&&!readDiscovery(note.id)?
    openPlaceDraft(placeDraftKey(note.id,tripOwner(studio),scope.brief??0,place)):undefined);
  const [restored,setRestored]=useState(()=>{
    const data=draft?.draft;
    return data&&!text&&!files?.length&&checkedPlaceUrl(data.url)===data.url&&!placeClip(data.url).map?data:undefined;
  });
  const [extra,paste]=useState(inline?'':text||restored?.url||'');
  const beforeRoute=useRef('');
  const [expanded,expand]=useState(false);
  const [editing,focusField]=useState<typeof editable[number]>();
  const [edits,edit]=useState<PlaceDetails>(restored?.edits??{});
  const [postSelection,setPostSelection]=useState<PostSelection>(restored?.selection??{});
  const [location,setLocation]=useState<PhotoSelection>();
  const [region,setRegion]=useState('');
  const [selected,select]=useState('');
  const [pastes,resetPicker]=useState(0);
  const [confirmSource,confirm]=useState(false);
  const [error,fail]=useState('');
  const [saving,save]=useState(false);
  const lock=useRef(false);
  const original=useMemo(()=>placeClip(inline?text:'',batch),[inline,text,batch]);
  const clip=useMemo(()=>placeClip(extra,batch),[extra,batch]);
  const input={...original.fields,...clip.fields};
  const url=input.url;
  const link=clip.fields.url?clip.link:original.link;
  const useOuter=!!mapReading&&(!clip.fields.url||clip.fields.url===original.fields.url);
  const inside=useMapImport(!useOuter?link:undefined);
  const map=useOuter?mapReading:inside;
  const web=usePage(clip.map||!clip.fields.url&&original.map?undefined:url);
  const page=link?map:web;
  const candidates=map.preview?.kind==='place'?map.preview.candidates:undefined;
  const collection=candidates!==undefined||link?.kind==='place'&&link.search&&!map.preview;
  const route=!!link&&(link.kind==='route'||map.preview?.kind==='route'||link.kind==='short'&&!map.preview);
  const routeTitle=route?(link.kind==='short'&&!map.preview?'识别地图链接':'导入路线'):undefined;
  useLayoutEffect(()=>dialogTitle?.(routeTitle),[dialogTitle,routeTitle]);
  const cached=restored&&url===restored.url&&page.current===failed?restored.preview:undefined;
  const entries=page.current?.entries??(cached?restored?.entries:undefined);
  const fromWeb=cached??page.current?.fields;
  const candidate={...fromWeb,...input};
  const verified=link?.provider==='amap'&&link.kind==='place'&&map.preview?.kind==='place'&&
    !!link.place.poi&&map.preview.verifiedPoi===link.place.poi;
  if(verified&&fromWeb?.name){
    candidate.name=fromWeb.name;
    candidate.coordinates=fromWeb.coordinates||input.coordinates;
  }
  const name=edits.name??candidate.name??'';
  const available=places.filter(p=>!p.profile.catalogAt&&p.suggested);
  const post=page.current?.subject?page.current:undefined;
  const replaced=!!((link||post)&&edits.name!==undefined&&candidate.name&&!samePlaceName(edits.name,candidate.name));
  const match=replaced?matchingPlace({name},places):post?postPlace(post,places):matchingPlace({...candidate,...edits,name},places);
  const chosen=manual?undefined:place||places.find(p=>p.key===selected)||match;
  const target=(chosen&&places.find(p=>p.key===chosen.key))??chosen;
  const different=!!(target&&candidate.name&&!(post?postPlace(post,places,target):samePlaceName(candidate.name,target.name,target.local))||
    !verified&&fromWeb?.name&&input.name&&!samePlaceName(fromWeb.name,input.name,target?.local));
  const conflict=!!target&&!!candidate.address&&!!target.profile.address&&placeFold(candidate.address)!==placeFold(target.profile.address);
  const held=replaced||(different||conflict)&&!confirmSource;
  const [draftIssue,setDraftIssue]=useState(false);
  const source=place?.capture?.url;
  const savedWeb=source&&checkedPlaceUrl(source)===source&&!placeClip(source).map?source:undefined;
  const readingLink=!!draft&&!!url&&!link&&!clip.map;
  useEffect(()=>{
    if(!readingLink||!url||!draft||lock.current)return;
    // Save only the preview of a matching source. An explicit override must
    // be reviewed afresh and the original card stays unchanged on dismissal.
    const preview=cached??(held||page.current?.warning?undefined:fromWeb);
    setDraftIssue(!draft.write({url,edits,selection:postSelection,entries:entries??(!page.current?restored?.entries:undefined),
      preview:preview??(!page.current?restored?.preview:undefined)}));
  },[draft,readingLink,url,edits,held,page.current,fromWeb,cached,restored,entries,postSelection]);
  const google=edits.provider===undefined?
    target&&(target.capture?.google||target.point.placeId&&target.added?.lookup)?{point:target.point}:undefined:
    edits.provider?location:undefined;
  const hasSourcePhotos=!!url&&!link&&target?.capture?.album?.photos.some(photo=>photo.source===url);
  const album=useCapturePhotos(target,url,held||hasSourcePhotos||entries?undefined:page.current?.images,files,google,edits.catalog,edits.provider!==undefined,page.current?.origins);
  const picked:PlaceDetails={name:target?.name||name,...(replaced?edits.url:url||edits.url)&&{url:replaced?edits.url:url||edits.url},
    title:edits.title,category:!held&&link?fromWeb?.category:undefined,
    placeId:edits.provider!==undefined?edits.placeId:!held?candidate.placeId:undefined,provider:edits.provider,catalog:edits.catalog};
  for(const key of editable){
    if(edits[key]!==undefined)picked[key]=edits[key];
    else if(!held&&candidate[key]&&!(key==='coordinates'?target?.point.lat!=null||target?.point.placeId:
      target?.profile[key]||target?.capture?.fields.includes(key)&&!input[key]))
      picked[key]=candidate[key];
  }
  const count=editable.filter(k=>picked[k]&&edits[k]===undefined).length;
  const active=!!target&&jobs?.some(j=>j.id===target.turn&&j.background);
  const warning=original.warning||clip.warning||(cached&&Object.keys(cached).length?'未能重新读取，已恢复上次识别的文字，请核对。':page.current===failed&&picked.name?.trim()?
    '网页暂时无法读取，已保留链接。':page.current?.warning);
  const quick=!!(inline&&!full&&!expanded&&!url&&!count&&name&&!target&&!original.warning&&edits.provider===undefined);
  const busy=page.loading||page.gallery||active;
  const field=(key:typeof editable[number])=>picked[key]??(key==='coordinates'?
    target?.point.lat!=null&&target.point.lon!=null?target.point.lat+', '+target.point.lon:'':target?.profile[key]||'');
  // Keep the active input mounted while replacing its text, including IME composition.
  const card=!!(!inline&&!place||full||url&&!quick||place?.capture&&!place.capture.parent);
  const fields=detailFields.filter(k=>k!=='address'&&k!=='intro'&&(expanded||editing===k||field(k).trim()));
  const already=target&&studio.favorites.includes(target.key);
  const reading=!replaced&&(page.loading?(link?'正在解析地点':'正在解析网页'):page.gallery&&!held?'正在读取地点照片':'');
  const notice=!replaced&&page.current?.notice;
  const status=warning||(replaced?'已换地点，原链接资料不会带入':held?'资料与原卡不同，暂时只保留链接':notice)||
    (count?'已填入 '+count+' 项，可直接修改':active?'正在补充公开资料，只填空白项':url?'链接将保留在地点卡里':'');
  const submit=already?'保存补充':busy?'先存到想去':'存到想去';
  const update=(patch:PlaceDetails)=>{edit(e=>({...e,...patch,...patch.provider!==undefined&&{catalog:patch.catalog}}));fail('')};
  const hasEdits=!!(place||selected||Object.keys(edits).length||album.edit.add.length);
  function changeText(s:string){
    if(s!==extra)setPostSelection({});
    if(draft&&s!==extra){
      setRestored(undefined);
      if(!placeClip(s).fields.url)draft.write();
    }
    const next=placeClip(s).link;
    const urls=next?[]:mapBatch(s);
    if((next||urls.length)&&onMapPaste&&s!==text){onMapPaste(s);return}
    if(urls.length&&replaceBatch&&!hasEdits){replaceBatch(urls);return}
    if(!inline&&(next?.kind==='route'||next?.kind==='short')){
      if(!route)beforeRoute.current=extra;
      paste(s);
      return;
    }
    if(next||urls.length||clip.link){edit({});setLocation(undefined);select('')}
    paste(s);confirm(false);fail('');
  }
  function chooseLocation(patch:PlaceDetails,point:PhotoSelection['point'],thumbnail?:PhotoSelection['thumbnail']){
    setLocation(patch.provider?{point,thumbnail}:undefined);
    update(patch);
  }
  async function submitPlace(values=picked){
    if(lock.current||route||collection)return;
    if(!values.name?.trim()){fail('填个地点名就能先保存。');return}
    lock.current=true;save(true);fail('');
    try{
      const job=(page.loading||page.gallery)&&!held?page.read():undefined;
      let pending=!!job;
      const supplement=job?.then(result=>{
        pending=false;
        return hasSourcePhotos?{...result,images:[]}:result;
      });
      const saved=await saveTripPlace(note.id,{...scope,manual:manual?{region}:undefined,fields:values,target:place||target,
        ...!held&&post&&{subject:post.subject}},supplement,album.edit);
      draft?.write();
      notify(placeTitle(saved)+(already?' 的资料已更新':' 已存到想去')+(pending?'，正在后台继续解析':''));
      done(saved);
    }catch(e){lock.current=false;save(false);fail(message(e))}
  }
  if(url&&entries?.length)return <PostPlaces key={url} url={url} entries={entries} album={page.current}
    selection={postSelection} change={setPostSelection} draftIssue={draftIssue}
    reading={page.gallery} offline={!!cached} scope={scope} place={place} formRef={formRef} retry={page.retry}
    back={!inline?()=>changeText(''):undefined} discard={draft?()=>{
      if(!draft.write()){notify('未能清除草稿，请重试。',true);return}
      changeText('');edit({});setLocation(undefined);resetPicker(n=>n+1);
    }:undefined}
    done={saved=>{draft?.write();done(saved)}}/>;
  if(route&&link){
    return <CaptureRoute key={link.url} link={link} reading={map} replace={changeText} batch={batch} onSaved={routeSaved}
      back={()=>{if(batch?.length&&replaceBatch)replaceBatch([]);else paste(beforeRoute.current)}}
      leave={beforeRoute.current||hasEdits?undefined:close}/>;
  }
  if(collection)return <form className="qds-place-capture" aria-label="选择地图搜索结果" ref={formRef} onSubmit={e=>e.preventDefault()}>
    <div className="qds-map-results">
      {!inline&&<input aria-label="更换地图链接" value={extra} onChange={e=>changeText(e.target.value)}/>}
      <header><strong>{link?.kind==='place'?link.place.label:'搜索结果'}</strong>
        <button type="button" className="qds-text" disabled={map.loading} onClick={map.retry}>重新读取</button></header>
      <p role="status">{map.loading?<span className="qds-place-reading"><PlaceOrbit/>正在解析地图搜索结果</span>:map.error|| (candidates?.length?
        '找到 '+candidates.length+' 个地点，选择一处查看资料和照片。':'暂时没有读到可核对的候选地点，请打开原图复制具体地点链接。')}</p>
      {candidates?.map(item=><button type="button" key={item.url} className="qds-map-result"
        onClick={()=>onMapPick?onMapPick(item.url):changeText(item.url)}>
        <i><Icon name={placeIcon(item.category,item.name)} size={19}/>
          {item.image&&<img src={item.image} loading="lazy" referrerPolicy="no-referrer" alt="" onError={e=>{e.currentTarget.hidden=true}}/>}</i>
        <span><b>{item.name}</b><small>{[item.rating&&'★ '+item.rating,item.category,item.sponsored&&'赞助商'].filter(Boolean).join(' · ')}</small></span>
        <Icon name="chevron-right" size={15}/>
      </button>)}
      <a href={link?.url} target="_blank" rel="noreferrer">打开原图 ↗</a>
    </div>
  </form>;
  return <form className="qds-place-capture" data-card={card||undefined} aria-label="地点资料" ref={formRef} {...travelDropCue('pictures')}
    onClickCapture={e=>{if(e.target instanceof Element&&e.target.closest('button'))focusField(undefined)}}
    onPaste={e=>{
      const items=droppedPictures(e.clipboardData.files);
      if(items.length){e.preventDefault();e.stopPropagation();album.add(items);return}
      if(manual){e.stopPropagation();return}
      const text=shareTextLinks(e.clipboardData.getData('text/plain').trim());
      const onPicker=e.target instanceof HTMLInputElement&&e.target.role==='combobox';
      const source=e.target instanceof HTMLTextAreaElement&&e.target.closest('.qds-capture-paste');
      const shared=source?placeClip(text).link:undefined;
      if(text&&(shared?.kind==='route'||shared?.kind==='short'||source&&mapBatch(text).length||onPicker&&/[\r\n]|https?:\/\//iu.test(text)||
        !inline&&!(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement))){
        e.preventDefault();e.stopPropagation();
        changeText(text);
        resetPicker(n=>n+1);
      }
    }}
    onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();e.stopPropagation()}}}
    onDrop={e=>{
      const items=droppedPictures(e.dataTransfer.files);
      if(items.length){e.preventDefault();e.stopPropagation();album.add(items)}
    }}
    onSubmit={e=>{e.preventDefault();void submitPlace()}}
    onKeyDown={e=>{
      if(e.key==='Enter'&&!e.nativeEvent.isComposing&&(e.metaKey||e.ctrlKey)){
        e.preventDefault();void submitPlace();
      }
    }}>
    <div className="qds-capture-body">
      {!manual&&(expanded||!inline&&(!place||!!text||!!extra)||full&&!text)&&<label className="qds-capture-paste">
        <Icon name="link" size={16}/>
        <textarea aria-label="粘贴地点资料" placeholder="粘贴地点、路线链接或分享文字" rows={1} maxLength={8192}
          value={extra} onChange={e=>changeText(e.target.value)}
          onDrop={e=>{const value=dropText(e);if(value)changeText(value)}}/>
      </label>}
      {readingLink&&<div className="qds-capture-status">
        <span>{draftIssue?'未能保留草稿，请在关闭前保存。':restored?'已恢复未保存的链接和文字，核对后保存补充。':'链接和文字暂存为草稿，原卡未变。'}</span>
        <button type="button" className="qds-text" disabled={saving} onClick={()=>{
          if(!draft?.write()){setDraftIssue(true);return}
          changeText('');edit({});setLocation(undefined);resetPicker(n=>n+1);
        }}>放弃草稿</button>
      </div>}
      {!extra&&!text&&savedWeb&&<div className="qds-capture-status">
        <span>已保存 {new URL(savedWeb).hostname} 的链接</span>
        <button type="button" className="qds-text" onClick={()=>changeText(savedWeb)}>重新识别</button>
      </div>}
      {url&&!place&&available.length>0&&<label className="qds-capture-target">
        <Icon name={placeIcon(target?.point.kind||target?.kind||picked.category,picked.name||'')} size={14}/>
        <select aria-label="保存到哪个地点" value={selected} onChange={e=>{select(e.target.value);confirm(false);edit({});fail('')}}>
          <option value="">{match?'补到「'+match.name+'」':'新建地点'}</option>
          {available.filter(p=>p.key!==match?.key).map(p=><option key={p.key} value={p.key}>补到「{p.name}」{p.region&&' · '+p.region}</option>)}
        </select>
      </label>}
      {manual?<>
        <label className="qds-capture-line">
          <span>地点名称</span><input aria-label="地点名称" maxLength={130} autoComplete="off" required
            placeholder="具体地名或分店名" value={name} onChange={e=>update({name:e.target.value})}/>
        </label>
        <label className="qds-capture-line">
          <span>所在地区</span><input aria-label="所在地区" maxLength={64} autoComplete="off" placeholder="城市或地区，选填"
            value={region} onChange={e=>{setRegion(e.target.value);fail('')}}/>
        </label>
      </>:!quick&&<CaptureLocation key={selected+pastes} fixed={!!(place||selected)} name={picked.name||''} kind={target?.point.kind||target?.kind||picked.category||candidate.category} local={target?.local}
        region={target?.region||studio.trip?.destination} address={field('address')} cover={album.items[0]}
        reading={reading?reading+(picked.name?.trim()&&!already?'，可先保存':''):undefined}
        linkPin={!!(notice&&input.coordinates&&picked.coordinates===input.coordinates&&edits.coordinates===undefined)}
        located={!!(field('coordinates')||picked.placeId||edits.provider===undefined&&target?.point.placeId)}
        change={update} pick={chooseLocation}/>}
      {(!quick||album.items.length>0)&&<CapturePhotos album={album} failed={page.current?.imageIssue}/>}
      {!reading&&status&&<div className="qds-capture-status" role="status">
        <span>{status}</span>
        {!replaced&&!page.gallery&&(page.current===failed||!!link&&!!(notice||page.current?.imageIssue))&&<button type="button" className="qds-text" onClick={page.retry}>重试</button>}
        {readingLink&&page.current!==failed&&<button type="button" className="qds-text" onClick={()=>{confirm(false);page.retry()}}>重新识别</button>}
        {held&&!replaced&&!warning&&<button type="button" className="qds-text" onClick={()=>confirm(true)}>仍用这份资料</button>}
      </div>}
      {held&&notice&&<small className="qds-meta">{notice}</small>}
      {!held&&post&&target&&candidate.intro&&field('intro')!==candidate.intro&&<details className="qds-capture-manual">
        <summary>查看笔记中的地点简介</summary>
        <p className="qds-meta">{candidate.intro}</p>
        <button type="button" className="qds-text" onClick={()=>update({intro:candidate.intro})}>使用这段简介</button>
      </details>}
      {!replaced&&link?.provider==='amap'&&link.kind==='place'&&link.place.parentPoi&&!verified&&
        <small className="qds-meta">{original.fields.coordinates?'已按同批路线的终点编号定位，坐标为近似值。':
          '链接指向「'+(link.place.parentLabel||'场所')+'」内的子地点，请核对具体名称后保存。'}</small>}
      {held&&!replaced&&candidate.name&&<small className="qds-meta">识别为「{candidate.name}」{conflict&&' · '+candidate.address}</small>}
      {!quick&&(card||expanded||target?.capture?.title||field('intro'))&&<div className="qds-card-copy">
        {(!manual||expanded||edits.title!==undefined)&&<input aria-label="卡片标题" placeholder={picked.name||'卡片标题，默认使用地点名称'} maxLength={130}
          value={edits.title??target?.capture?.title??picked.name??''} onChange={e=>update({title:e.target.value})}/>}
        <textarea aria-label="地点简介" placeholder="写下想去的理由、看点或玩法…" rows={2} maxLength={500}
          value={field('intro')} onChange={e=>update({intro:e.target.value})}/>
      </div>}
      {fields.map(key=><label key={key} className="qds-capture-line" data-filled={!!picked[key]&&edits[key]===undefined||undefined}>
        <span>{fieldTitle[key]}</span>
        <input aria-label={'地点'+fieldTitle[key]} value={field(key)} maxLength={key==='tips'?500:260}
          onFocus={()=>focusField(key)} onBlur={e=>{
            // Keep actions under the pointer until their click is delivered.
            if(!(e.relatedTarget instanceof HTMLButtonElement))focusField(undefined);
          }}
          placeholder="选填" onChange={e=>update({[key]:e.target.value})}/>
      </label>)}
      {(expanded||full||!inline&&!place)&&<details className="qds-capture-manual">
        <summary>手填地址或坐标</summary>
        <label className="qds-capture-line"><span>地址</span><input aria-label="地点地址" maxLength={260} placeholder="选填"
          value={field('address')} onChange={e=>update({address:e.target.value,coordinates:'',placeId:undefined,provider:false})}/></label>
        <label className="qds-capture-line"><span>坐标</span><input aria-label="地点坐标" maxLength={60} placeholder="纬度, 经度"
          value={field('coordinates')} onChange={e=>update({coordinates:e.target.value,placeId:undefined,provider:false})}/></label>
      </details>}
      {!!link&&<small className="qds-map-privacy">已核实的公开地点会去重入库。照片和个人修改仅同步到你的账号。</small>}
      {error&&<span role="alert">{error}</span>}
    </div>
    <div className="qds-capture-actions">
      <button type="button" className="qds-text" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
        <Icon name={expanded?'chevron-down':'pencil'} size={14}/>{expanded?'精简':'补资料'}</button>
      <button type="submit" className="qr-primary-action" disabled={saving||!picked.name?.trim()}>
        <Icon name={already?'check':'plus'} size={15}/>{saving?'正在保存':submit}
      </button>
    </div>
  </form>;
}

export function PlaceCaptureDialog({editor,close}:{editor:PlaceEditor;close:()=>void}){
  const [heading,setHeading]=useState<string>();
  const allowBatch=!editor.place&&!editor.files?.length;
  const initial=useMemo(()=>allowBatch?mapBatch(editor.text||''):[],[allowBatch,editor.text]);
  const [batch,setBatch]=useState(initial);
  const [part,choose]=useState(0);
  function replaceBatch(urls:string[]){setBatch(urls);choose(0)}
  function done(place:StudioPlace){
    if(batch.length>1)replaceBatch(batch.filter((_,i)=>i!==part));
    else close();
    editor.saved?.(place);
  }
  const title=heading||(editor.manual?'手动添加地点':editor.place?'补充「'+placeTitle(editor.place)+'」':'创建地点');
  return <ModalDialog className="qds-modal qds-capture-dialog" aria-label={title} onDismiss={close} initialFocus={editor.manual?'input[aria-label="地点名称"]':'.qds-route-back, textarea, .qds-where-main, [role=combobox]'} dismissOnBackdrop>
    <header><strong>{title}</strong><DialogCloseButton label="取消填写" onClick={close}/></header>
    <MapBatchTabs batch={batch} part={part} choose={choose}/>
    <PlaceCapture {...editor} key={batch[part]||'draft'} text={batch[part]??(initial.length?'':editor.text)}
      batch={batch} replaceBatch={allowBatch?replaceBatch:undefined} dialogTitle={setHeading} close={close} done={done}/>
  </ModalDialog>;
}

function CaptureRoute({link,reading,back,replace,leave,batch,onSaved}:{
  link:MapLink;reading:MapReading;back:()=>void;replace:(text:string)=>void;leave?:()=>void;batch?:string[];onSaved?:()=>void;
}){
  const {showMapRoute}=useStudio();
  const [selected,select]=useState(0);
  const [nearby,add]=useState<string>();
  const button=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>button.current?.focus({preventScroll:true}),[]);
  const route=reading.preview?.kind==='route'?reading.preview:undefined;
  const source=link.kind==='route'?link:route;
  useEffect(()=>{
    if(source?.provider!=='amap')return;
    let active=true;
    void import('../map/tripBasemap').then(m=>{if(active)m.warmRoute(source.stops)}).catch(()=>{});
    return ()=>{active=false};
  },[source?.url]);
  function returnToPlace(){
    const dialog=button.current?.closest('dialog');
    back();
    requestAnimationFrame(()=>dialog?.querySelector<HTMLElement>('textarea, .qds-where-main, [role=combobox]')?.focus());
  }
  return <div className="qds-capture-route" onPaste={e=>{
    if(e.target instanceof Element&&e.target.closest('dialog')!==e.currentTarget.closest('dialog'))return;
    const text=e.clipboardData.getData('text/plain').trim();
    if(placeClip(text).link||mapBatch(text).length){e.preventDefault();e.stopPropagation();replace(text)}
  }}>
    <div className="qds-capture-route-head">
      <button ref={button} type="button" className="qds-text qds-route-back" onClick={returnToPlace}><Icon name="chevron-left" size={14}/>返回填写地点</button>
    </div>
    {route?<MapImportPanel key={route.checkedAt} route={route} selected={selected} select={select} close={returnToPlace} replace={replace}
      addNearby={add} onSaved={onSaved} view={leave&&(()=>{leave();showMapRoute({route,selected,batch:batch?.includes(route.url)?batch:undefined})})}/>:
      <MapImportWait link={link} reading={reading}/>}
    {nearby&&<PlaceCaptureDialog editor={{text:nearby}} close={()=>add(undefined)}/>}
  </div>;
}

export function dropText(e:DragEvent){
  if(e.dataTransfer.files.length)return;
  const text=e.dataTransfer.getData('text/uri-list').split(/\r?\n/u).find(line=>line&&!line.startsWith('#'))||
    e.dataTransfer.getData('text/plain');
  if(text){e.preventDefault();e.stopPropagation();return text.trim()}
}

// No clipboard reads on hover. Only the data in this paste or drop event
// enters the preview, and the user confirms before anything is written.
export function placeDrop(open:(value:PlaceEditor)=>void,place:StudioPlace){
  return {
    onDragOver:(e:DragEvent<HTMLElement>)=>{
      if(!e.dataTransfer.types.some(t=>t==='text/plain'||t==='text/uri-list'||t==='Files'))return;
      e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';e.currentTarget.dataset.drop='true';
    },
    onDragLeave:(e:DragEvent<HTMLElement>)=>{
      if(!e.currentTarget.contains(e.relatedTarget as Node|null))delete e.currentTarget.dataset.drop;
    },
    onDrop:(e:DragEvent<HTMLElement>)=>{
      delete e.currentTarget.dataset.drop;
      const files=droppedPictures(e.dataTransfer.files);
      if(files.length){e.preventDefault();e.stopPropagation();open({place,files});return}
      const text=dropText(e);
      if(text)open({place,text});
    },
    onPaste:(e:React.ClipboardEvent<HTMLElement>)=>{
      const files=droppedPictures(e.clipboardData.files);
      if(files.length){e.stopPropagation();e.preventDefault();open({place,files});return}
      const text=e.clipboardData.getData('text/plain').trim();
      if(text){e.stopPropagation();e.preventDefault();open({place,text})}
    },
  };
}
