import {useLayoutEffect,useRef,useState,useMemo} from 'react';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import {plannedVisits,routeArrival} from '../../../src/data/studioSchedule';
import {nearbyPlaces,placeItem,pointUrl,travelDay,type StudioPlace} from '../../../src/data/travelStudio';
import {editStudio,setFavorite} from '../../../src/data/studioStore';
import {publicImageLink} from '../../../src/data/outcomePictures';
import {TripMap} from '../TripMap';
import {Gallery,Picture,useGuide} from './Pictures';
import {useStudio,message} from './context';

function Favorite({place}:{place:StudioPlace}){
  const {note,studio,notify}=useStudio();
  const checked=studio.favorites.includes(place.key);
  return <button type="button" className="qds-fave" aria-pressed={checked} aria-label={(checked?'取消想去 · ':'想去 · ')+place.name}
    onClick={()=>void setFavorite(note.id,place.key,!checked).catch(e=>notify(message(e),true))}>
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20.7 5.9c-2.7-3-6.6-2.1-8.7.8C9.9 3.8 6 2.9 3.3 5.9.2 9.6 3.1 14 6 16.8L12 22l6-5.2c2.9-2.8 5.8-7.2 2.7-10.9Z"
        stroke="currentColor" strokeWidth="1.8" fill={checked?'currentColor':'none'} strokeLinejoin="round"/>
    </svg>
  </button>;
}
export function PlaceTile({place}:{place:StudioPlace}){
  const {open,arrange,plan}=useStudio();
  const {photos,loading}=useGuide(place,!place.profile.photos.length);
  const visit=plannedVisits(plan,place.key)[0];
  const pass=!visit?routeArrival(plan,place.key):undefined;
  const day=visit?.day??pass?.day??-1;
  const date=day>=0?travelDay(plan?.schedule?.startDate,day):'';
  return <article className="qds-tile">
    <button type="button" className="qds-tile-open" aria-label={'查看'+place.name} onClick={()=>open(place)}>
      <span className={'qds-visual'+(loading?' qds-wave':'')}>
        <Picture photos={photos} alt={place.name}/>
        {photos.length>1&&<small><Icon name="picture" size={12}/>{photos.length}</small>}
        {day>=0&&<b>{date?date.slice(5).replace('-','/'):'第 '+(day+1)+' 天'} {pass?'途经':'已排'}</b>}
      </span>
      <strong>{place.name}</strong>
      <span className="qds-meta">{[place.region,place.kind].filter(Boolean).join(' · ')}</span>
      <span className="qds-summary">{place.summary||place.profile.play||place.profile.intro}</span>
    </button>
    <Favorite place={place}/>
    <button type="button" className="qds-round qds-add" aria-label={(pass?'添加停留 · ':visit?'调整安排':'安排')+place.name} onClick={()=>arrange(placeItem(place),pass?.day)}><Icon name={visit?'pencil':'plus'} size={15}/></button>
  </article>;
}

export function Explore({saved=false}:{saved?:boolean}){
  const {places,studio,ask,busy,go,open}=useStudio();
  const [word,input]=useState(''),[group,choose]=useState(''),[limit,more]=useState(6);
  const [map,toggle]=useState(false);
  const [focus,select]=useState<string>();
  const [round,pick]=useState('');
  const rounds=[...studio.turns].reverse().filter(t=>t.result?.shape.places.length);
  const active=saved?places.filter(p=>studio.favorites.includes(p.key)):round?places.filter(p=>p.turn===round||p.rounds?.includes(round)):places;
  const regions=[...new Set(active.map(p=>p.region).filter(Boolean))];
  const visible=group&&regions.includes(group)?active.filter(p=>p.region===group):active;
  const list=visible.slice(0,limit),selected=list.find(p=>p.key===focus);
  const items=useMemo(()=>list.map(placeItem),[places,limit,group,saved,round,studio.favorites]);
  return <section className="qds-pad">
    <div className="qds-section-head"><h2>{saved?'我想去的地方':'探索目的地'}</h2>
      <div className="qds-actions">
        {!saved&&rounds.length>1&&<select aria-label="探索记录" value={round} onChange={e=>{pick(e.target.value);choose('');more(6)}}>
          <option value="">全部探索</option>{rounds.map(t=><option value={t.id} key={t.id}>{t.question.slice(0,21)}</option>)}
        </select>}
        {list.length>0&&<button type="button" className="qds-action" aria-pressed={map} onClick={()=>toggle(!map)}>
          <Icon name={map?'list-bullets':'map'} size={15}/>{map?'看列表':'看地图'}</button>}
      </div>
    </div>
    {!saved&&<form className="qds-discover" onSubmit={e=>{
      e.preventDefault();if(!busy){ask('explore',word.trim()||'根据我们刚才的想法，再找 6 个合适的真实地点，不要重复。');input('');choose('');pick('');more(6)}
    }}><Icon name="ask-ai" size={18}/><input aria-label="说说想玩什么" value={word} onChange={e=>input(e.target.value)}
      placeholder="说说想玩的，比如看落日、逛老街、少走路…" maxLength={2800}/>
      <button className="qr-primary-action" disabled={busy}>{busy?'查找中':!word.trim()&&list.length?'再找一批':'帮我找'}<Icon name="arrow-right" size={14}/></button>
    </form>}
    {saved&&active.length>0&&<div className="qds-section-head"><p>已选 {active.length} 处</p>
      <button type="button" className="qr-primary-action" disabled={busy} onClick={()=>ask('plan','根据最新想法和已选地点排好每天的路线、交通和住宿，整理成完整手册。')}>用想去的地方排行程<Icon name="arrow-right" size={15}/></button></div>}
    {regions.length>1&&<div className="qds-pills" role="group" aria-label="按地区查看">
      {['',...regions].map(r=><button type="button" key={r} aria-pressed={group===r} onClick={()=>{choose(r);more(6)}}>{r||'全部'}</button>)}
    </div>}
    {map&&list.length>0&&<div className="qds-map qds-explore-map">
      <TripMap items={items} scopeRoute={{from:list[0].point,stops:list.map(p=>p.point),mode:'walking',legs:[]}}
        camera={{point:selected?.point,revision:selected?list.indexOf(selected)+1:0}} onFocus={point=>select(list.find(p=>p.point.label===point.label)?.key)}/>
      {selected&&<button type="button" className="qds-action" onClick={()=>open(selected)}>查看{selected.name}<Icon name="arrow-right" size={14}/></button>}
    </div>}
    <div className="qds-grid">{list.map(place=><PlaceTile key={place.key} place={place}/>)}
      {busy&&!saved&&!list.length&&Array.from({length:6},(_,i)=><div key={i} className="qds-skeleton"><div className="qds-wave"/><b/><span/></div>)}
    </div>
    {visible.length>limit&&<button type="button" className="qds-more qds-action" onClick={()=>more(limit+6)}>再看 {Math.min(visible.length-limit,6)} 处<Icon name="chevron-down" size={14}/></button>}
    {!list.length&&!busy&&<div className="qds-empty"><Icon name="map" size={26}/>
      <h3>{saved?'把喜欢的地方留在这里':'先说说你期待的体验'}</h3>
      {saved?<button type="button" className="qds-action" onClick={()=>go('explore')}>去探索<Icon name="arrow-right" size={15}/></button>:
        <p>可以只给一个想法。查到的地点会连同实景、玩法和路线一起出现。</p>}</div>}
  </section>;
}

const search=(p:StudioPlace,site:'social'|'web'|'image')=>{
  const key=encodeURIComponent((p.region+' '+(site==='social'?p.name:p.local)).trim());
  return site==='social'?'https://www.xiaohongshu.com/search_result?keyword='+key:'https://www.google.com/search?'+(site==='image'?'tbm=isch&':'')+'q='+key;
};
export function PlaceSheet({initial,close,photo}:{initial:StudioPlace;close:()=>void;photo?:string}){
  const {places,arrange,locate,ask,busy,plan}=useStudio();
  const [stack,set]=useState<{place:StudioPlace;top:number}[]>([{place:initial,top:0}]);
  const current=stack.at(-1)!;
  const place=places.find(p=>p.key===current.place.key)||current.place;
  const {profile:p}=place;
  const scheduled=plannedVisits(plan,place.key).length>0;
  const pass=scheduled?undefined:routeArrival(plan,place.key);
  const {photos,guide,loading}=useGuide(place,p.photos.length<5||!p.address);
  const more=nearbyPlaces(place,places,stack.map(s=>s.place.key));
  const box=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{if(box.current)box.current.scrollTop=current.top},[current]);
  const back=()=>stack.length>1?set(prev=>prev.slice(0,-1)):close();
  const restaurant=/餐|料理|美食|咖啡/.test(place.kind),hotel=/酒店|旅馆|住宿|飯店/.test(place.kind),station=/车站|站点|駅/.test(place.kind);
  const address=p.address||guide?.address;
  const feeTitle=restaurant?'人均参考':hotel?'住宿参考':station?'票价':'门票与费用';
  const playTitle=restaurant?'点什么':hotel?'住在这里':station?'进站与换乘':'怎么玩';
  const play=p.play||place.summary;
  return <ModalDialog aria-label={place.name+' · 地点详情'} className="qds-modal qds-place-sheet" onDismiss={back} dismissOnBackdrop>
    <header>{stack.length>1&&<button type="button" className="qds-action" onClick={back}><Icon name="chevron-left" size={16}/>返回</button>}
      <strong>{place.name}</strong><Favorite place={place}/><DialogCloseButton label="关闭详情" onClick={close}/></header>
    <div className="qds-dialog-scroll" ref={box} key={place.key}>
      <Gallery key={place.key} first={initial.key===place.key?photo:undefined} place={place} photos={photos} loading={loading}/>
      <div className="qds-desc">
        <span className="qds-meta">{[place.region,place.kind,place.local!==place.name?place.local:''].filter(Boolean).join(' · ')}</span>
        <a href={pointUrl(place.point)} target="_blank" rel="noreferrer" className="qds-address"><Icon name="map-pin" size={15}/>{address||'在 Google 地图查看位置'}<Icon name="external" size={12}/></a>
        {play&&<><h3>{playTitle}</h3><p>{play}</p></>}
        {p.season&&<p><b>最佳时节　</b>{p.season}</p>}
        {(p.intro||p.history||guide?.summary)&&<><h3>{p.history?'简介与由来':'关于这里'}</h3><p>{p.intro||guide?.summary}</p>{p.history&&<p>{p.history}</p>}</>}
        <dl>{[[feeTitle,p.fee||'暂未核实'],['开放时间',p.hours||guide?.hours?.join(' · ')||'暂未核实'],['交通',p.transport||guide?.access],['预约',p.booking],['提醒',p.tips]]
          .map(([k,v])=>v&&<div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <div className="qds-actions qds-links">
          <a href={search(place,'social')} target="_blank" rel="noreferrer">小红书照片 <Icon name="external" size={11}/></a>
          <a href={search(place,'image')} target="_blank" rel="noreferrer">Google 图片 <Icon name="external" size={11}/></a>
          <button type="button" disabled={busy} onClick={()=>{close();ask('consult','请进一步核对 '+place.region+' '+place.local+' 的游玩和预约细节、官网开放时间与费用，补充 5 至 8 张不同角度的实景照片。')}}>补查资料</button>
          {p.links.map(([title,url])=><a key={url} href={url} target="_blank" rel="noreferrer">{title} ↗</a>)}
        </div>
        {place.sources.length>0&&<details className="qds-sources"><summary>{place.sources.length} 个来源 · {new Date(place.at).toLocaleDateString('zh-CN')}</summary>
          {place.sources.map(([id,name,url])=><a key={url+id} target="_blank" rel="noreferrer" href={url}>{name||new URL(url).hostname} ↗</a>)}
        </details>}
        {more.length>0&&<><h3>可以顺路去</h3><div className="qds-near">
          {more.map(({place:q,km})=><button type="button" key={q.key} onClick={()=>{
            const top=box.current?.scrollTop||0;
            set(prev=>[...prev.slice(0,-1),{place,top},{place:q,top:0}]);
          }}><span className="qds-visual"><Picture photos={q.profile.photos} alt={q.name}/></span>
            <b>{q.name}</b><small>直线约 {km>=1?km.toFixed(1)+' km':Math.round(km*1000)+' m'}</small></button>)}
        </div></>}
      </div>
    </div>
    <footer><button type="button" className="qds-action" onClick={()=>{close();locate(place)}}><Icon name="map" size={16}/>地图定位</button>
      <button type="button" className="qr-primary-action" onClick={()=>arrange(placeItem(place),pass?.day)}><Icon name={scheduled?'pencil':'plus'} size={16}/>{scheduled?'调整安排':pass?'添加停留':'安排到哪天'}</button></footer>
  </ModalDialog>;
}

export function Inspiration(){
  const {note,studio,places,open,notify,ask,busy}=useStudio();
  const [url,setUrl]=useState(''),[memo,change]=useState('');
  const [term,searchFor]=useState(studio.turns.slice().reverse().find(t=>t.result?.shape.area)?.result?.shape.area||'');
  const q=encodeURIComponent(term.trim());
  const shots=places.flatMap(p=>p.profile.photos.map((photo,i)=>({photo,p,i}))).sort((a,b)=>a.i-b.i);
  return <section className="qds-pad">
    <h2>找灵感</h2>
    <div className="qds-discover"><Icon name="search" size={16}/><input aria-label="搜索照片或游记" value={term} onChange={e=>searchFor(e.target.value)} placeholder="搜地点、机位或玩法"/>
      <a target="_blank" rel="noreferrer" href={'https://www.xiaohongshu.com/search_result?keyword='+q}>小红书 ↗</a>
      <a target="_blank" rel="noreferrer" href={'https://www.google.com/search?tbm=isch&q='+q}>Google 图片 ↗</a></div>
    <form className="qds-clip" onSubmit={e=>{
      e.preventDefault();
      const href=url.trim()?publicImageLink(url.trim()):'';
      if(!href&&!memo.trim()||url&&!href){notify('请粘贴公开 HTTPS 原页，或记下你的想法。',true);return}
      const title=memo.trim().slice(0,65)||(href?new URL(href).hostname:'');
      if(href&&studio.clips.some(c=>c.url===href)){notify('这个链接已经收进来了。');return}
      const clip={id:crypto.randomUUID(),url:href||'',title,body:memo.trim()};
      void editStudio(note.id,(_,s)=>s.clips.push(clip)).then(()=>{setUrl('');change('');notify('已收进这篇笔记')},e=>notify(message(e),true));
    }}>
      <input aria-label="收藏的链接" type="url" value={url} onChange={e=>setUrl(e.target.value)} placeholder="粘贴游记、地图或视频链接"/>
      <input aria-label="灵感备注" value={memo} onChange={e=>change(e.target.value)} placeholder="喜欢哪一点？"/>
      <button type="submit" className="qds-action"><Icon name="plus" size={14}/>收下</button>
    </form>
    {studio.clips.map(c=><div className="qds-clip" key={c.id}>
      {c.url?<a target="_blank" rel="noreferrer" href={c.url}>{c.title} ↗</a>:<strong>{c.title}</strong>}
      <button type="button" disabled={busy} className="qds-action" onClick={()=>ask('explore','参考这条灵感，找到实际可以到访的地点，查实景和怎么去。'+c.body+' '+c.url)}>查地点</button>
      <button type="button" aria-label="移除这条灵感" onClick={()=>void editStudio(note.id,(_,s)=>{s.clips=s.clips.filter(v=>v.id!==c.id)}).catch(e=>notify(message(e),true))}><Icon name="close" size={14}/></button>
    </div>)}
    {shots.length?<div className="qds-grid qds-inspiration">{shots.map(({p,photo})=>
      <button type="button" key={p.key+photo.url} onClick={()=>open(p,photo.url)}><span className="qds-visual"><Picture photos={[photo]} alt={photo.caption}/></span><b>{p.name}</b></button>)}</div>:
      <button className="qr-primary-action" disabled={busy} type="button" onClick={()=>ask('explore','根据我的想法和收集的灵感，查找适合的地方及实景。'+term)}>帮我找实景</button>}
  </section>;
}
