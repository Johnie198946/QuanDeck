import { blobFromBytes } from '../../src/data/blobFromBytes';
import { LoadingState } from '../../src/components/ui/LoadingState';
import {useEffect,useState} from 'react';
import {saveProjectDocument} from '../../src/integration/projectDocuments';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {renderToStaticMarkup} from 'react-dom/server';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {HtmlPreview} from '../../src/components/runtime/HtmlPreview';
import {Icon} from '../../src/components/ui/Icon';
import {placeKinds,placeOverview,type GuidePlace,type VenuePhoto} from '../../src/data/projections/guidePlaces';
import {outcomePictureSources,publicImageLink} from '../../src/data/outcomePictures';
import {managementOverview} from '../../src/data/projections/projectManagement';
import {mapCardForRoute,travelCardClip} from '../../src/data/maps/travelCardClip';
import {providerMapUrl} from '../../src/data/maps/readingPlace';
import {itineraryDisplayText} from '../../src/data/maps/itineraryText';
import {mapCardImage} from './map/copyMapCard';
import type {KnowledgeLibrary,KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {Snapshot} from '../../src/data/types';
import {chapterView,isGuidePhoto} from './projectGuideEdits';
import type {GuideChapter} from './projectSpaceGuideData';
import {publicationPictures} from './publicationPictures';
import {readMaterialFile} from './readMaterialFile';
import styles from './outcome-publication.css?raw';
import './outcome-web.css';

interface Props{
  library:KnowledgeLibrary;snapshot:Snapshot;note?:KnowledgeNote;versionId?:string;
  places:GuidePlace[];chapters:GuideChapter[];title:string;kind:string;date:string;management:boolean;
}
function inlineImage(blob:Blob){
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;
    reader.readAsDataURL(blob);
  });
}
function Photo({photo,cache}:{photo:VenuePhoto;cache:Map<string,string>}){
  return <figure><img loading="lazy" src={cache.get(photo.url)??photo.url} alt={photo.caption} referrerPolicy="no-referrer"/>
    <figcaption>{photo.caption} {photo.credit}{photo.source&&<> · <a href={photo.source} target="_blank" rel="noreferrer">来源 ↗</a></>}</figcaption>
  </figure>;
}
function Body({text}:{text:string}){
  // User markup is text only. All media must resolve through the current edition
  // or the explicit place gallery. Inline HTML and remote Markdown pixels are skipped.
  return <Markdown skipHtml remarkPlugins={[remarkGfm]} components={{
    img:()=>null,
    a:({href,children})=>publicImageLink(href)
      ?<a href={href} rel="noreferrer" target="_blank">{children} ↗</a>:<span>{children}</span>,
    table:({children})=><div className="scroll"><table>{children}</table></div>,
  }}>{itineraryDisplayText(text)}</Markdown>;
}

async function buildPage({snapshot,library,note,versionId,places,chapters,title,kind,date,management}:Props,signal:AbortSignal){
  const pictures=outcomePictureSources(library,snapshot);
  const model=management?managementOverview(snapshot,library):undefined;
  const used=new Set(places.flatMap(p=>p.photos.map(pic=>pic.url)));
  const seen=new Set<string>();
  const pages=[];
  let available=12*1024*1024,omitted=0;
  for(const chapter of chapters){
    signal.throwIfAborted();
    const {title:heading,text,displayFigure,edit}=chapterView(note,versionId,chapter);
    const images:VenuePhoto[]=[];
    if(displayFigure&&isGuidePhoto(displayFigure.url))images.push({url:displayFigure.url,caption:displayFigure.caption||heading});
    for(const id of chapter.pictureIds??[]){
      if(seen.has(id))continue;
      seen.add(id);
      const picture=pictures.get(id);
      if(!picture)continue;
      if('url' in picture){
        if(!used.has(picture.url)){images.push({...picture,caption:picture.title});used.add(picture.url);}
      }else{
        try{
          if(!(available>0)){omitted++;continue;}
          const preview=await readMaterialFile(picture.file,true);
          signal.throwIfAborted();
          if(preview.kind!=='image'||!/^image\/(?:png|jpeg|webp|avif|gif)$/.test(preview.mime)||preview.bytes.length>available){omitted++;continue;}
          const url=await inlineImage(blobFromBytes(preview.bytes, preview.mime));
          available-=preview.bytes.length;
          images.push({url,caption:picture.title});
        }catch{omitted++;}
      }
    }
    pages.push({title:heading,text,images,sources:edit?.sourceEdition?.sources??chapter.outcome?.sources??[]});
  }
  const cache=await publicationPictures(used,signal);
  const gallery=[...places.flatMap(row=>row.photos),...pages.flatMap(p=>p.images)];
  const lead=gallery.find(p=>cache.has(p.url)||isGuidePhoto(p.url));
  const pointCount=places.filter(p=>p.point.lat!=null&&p.point.lon!=null).length;
  let map:string|undefined;
  if(pointCount>1){
    const route=placeOverview(places);
    const blob=await mapCardImage(travelCardClip(mapCardForRoute(route,'地点分布'),undefined,route));
    if(blob)map=await inlineImage(blob);
  }
  signal.throwIfAborted();
  const tree=<html lang="zh-CN"><head>
    <meta charSet="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>
    <meta httpEquiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; img-src data: https:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"/>
    <meta name="referrer" content="no-referrer"/><title>{title}</title><style>{styles}</style>
  </head><body>
    <header id="top" className={lead?'hero image':'hero'}>
      {lead&&<img src={cache.get(lead.url)??lead.url} alt={lead.caption} loading="lazy" referrerPolicy="no-referrer"/>}
      <div><small>QuanDeck　/　{kind}　{date}</small><h1>{title}</h1>
      <p>{[places.length?places.length+' 个地点':'',pages.length?pages.length+' 个章节':'',model?model.info.completed+' / '+model.info.total+' 项任务完成':''].filter(Boolean).join('　·　')}</p></div>
    </header>
    <nav><a href="#top">概览</a>{!!places.length&&<a href="#places">地点与地图</a>}
      {model&&<a href="#progress">项目进度</a>}
      {pages.map((page,i)=><a key={i} href={'#chapter-'+i}>{page.title}</a>)}
    </nav>
    <main>
      {!!places.length&&<section id="places">
        <h2>地点与地图</h2>
        <div className={map?'places with-map':'places'}>
          <div>{places.map((place,i)=><article key={place.id} id={'venue-'+i}>
            <div className="place-copy">
              <small>{[placeKinds[place.kind]||'地点',place.area,place.days.length?place.days.map(n=>'Day '+n).join('、'):'候选'].filter(Boolean).join(' · ')}</small>
              <h3><b>{i+1}</b>{place.point.label}</h3>
              {place.description&&place.description!==place.point.label&&<p>{place.description}</p>}
              {place.details.map(detail=><p key={detail}>{detail}</p>)}
              <a href={providerMapUrl('google',place.point)} target="_blank" rel="noreferrer">{place.point.address||'查看地图'} ↗</a>
              {place.source&&<>　<a href={place.source} target="_blank" rel="noreferrer">地点来源 ↗</a></>}
            </div>
            {!!place.photos.length&&<div className="album">{place.photos.map(photo=><Photo cache={cache} key={photo.url} photo={photo}/>)}</div>}
          </article>)}</div>
          {map&&<aside><img src={map} alt="地点分布示意图" loading="lazy"/><small>编号与地点列表对应。未核实坐标的地点只列名称。</small></aside>}
        </div>
      </section>}
      {model&&<section id="progress"><h2>项目进度</h2><p>{model.info.goal}</p>
        {model.rows.map(row=><article key={row.key}><small>{[row.group,row.owner,row.status,row.due?.slice(0,10)].filter(Boolean).join(' · ')}</small>
          <h3>{row.title}</h3>{row.evidence.deliverable&&<strong>{row.evidence.deliverable}</strong>}
          {row.latest&&<p>{row.latest.text}</p>}{row.latest?.nextStep&&<p>下一步 · {row.latest.nextStep}</p>}</article>)}
      </section>}
      {pages.map((page,i)=><section className="chapter" id={'chapter-'+i} key={i}>
        <small>第 {i+1} 章</small><h2>{page.title}</h2>
        {!!page.images.length&&<div className="album">{page.images.map(image=><Photo cache={cache} photo={image} key={image.url}/>)}</div>}
        <Body text={page.text}/>
        {!!page.sources.length&&<details><summary>整理依据 · {page.sources.length}</summary>
          {page.sources.map(source=><p key={source.id}>{source.id} · {source.title}　{source.status}</p>)}</details>}
      </section>)}
      {cache.size<used.size&&<p>部分图片保留在线链接，需要联网查看。</p>}
      {!!omitted&&<p>另有 {omitted} 张本地图片超出网页容量或暂不可用，可回图文查看。</p>}
      <footer><a href="#top">回到开头 ↑</a></footer>
    </main>
  </body></html>;
  return '<!doctype html>'+renderToStaticMarkup(tree);
}

export default function OutcomeWeb(props:Props){
  const [document,set]=useState(''),[error,fail]=useState('');
  const [busy,saving]=useState(false);
  const {toast}=useWorkdeck();
  const {snapshot,library,versionId,management,title,kind,date}=props;
  const chapters=JSON.stringify(props.chapters.map(c=>[c.id,c.title,c.text,c.pictureIds]));
  useEffect(()=>{
    const controller=new AbortController();
    fail('');
    void buildPage(props,controller.signal).then(html=>{
      if(!controller.signal.aborted)set(old=>old===html?old:html);
    }).catch(()=>{if(!controller.signal.aborted)fail('网页排版暂未完成，请切回图文查看。');});
    return ()=>controller.abort();
  },[snapshot,library,versionId,management,title,kind,date,chapters]);
  async function save(){
    if(busy||!document)return;
    saving(true);
    try {
      const path=await saveProjectDocument({projectId:snapshot.project.id,title,format:'html',text:document});
      if(path)toast('已保存到 '+path);
    }catch(reason){toast(reason instanceof Error?reason.message:'网页保存失败。','error');}
    finally{saving(false);}
  }
  return <div className="qow-browser" aria-label="成果网页">
    <header><Icon name="bookmark" size={15}/><strong>{title}</strong>{document&&<button type="button" disabled={busy} onClick={()=>void save()}>保存 HTML</button>}</header>
    {error?<p role="alert">{error}</p>:document?<HtmlPreview name={title} html={document} showSourcePhotos/>:<LoadingState>正在排版</LoadingState>}
  </div>;
}
