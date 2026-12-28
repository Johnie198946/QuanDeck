import {useEffect,useState,type ReactNode} from 'react';
import {atlasGuideKey,guideForPlace,type AtlasGuide,type GuidePage} from '../../../src/data/atlasGuide';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {Icon} from '../../../src/components/ui/Icon';
import './visit-guide.css';

// No catalogue scan and no third-party guide request when a card is opened.
// The public guide book is shipped in independently loaded, local pages.
const pages=import.meta.glob<GuidePage>('../../../src/data/atlasGuides/*.json',{import:'default'});
const opened=new Map<string,GuidePage>();
export function useVisitGuide(place:StudioPlace){
  const bucket=atlasGuideKey(place)?.[0];
  const [,show]=useState<GuidePage>();
  useEffect(()=>{
    if(!bucket)return;
    const cached=opened.get(bucket);
    if(cached){show(cached);return}
    const read=pages['../../../src/data/atlasGuides/'+bucket+'.json'];
    let live=true;
    if(read)void read().then(page=>{
      opened.set(bucket,page);
      if(live)show(page);
    },()=>{/* The original place and its sources are still usable. */});
    return ()=>{live=false};
  },[bucket]);
  return bucket?guideForPlace(place,opened.get(bucket)):undefined;
}

export function VisitGuide({guide,children,onFacts}:{guide:AtlasGuide;children?:ReactNode;onFacts:()=>void}){
  if(!guide.reason||!guide.stops?.length)return children;
  return <section className="qds-atlas-guide" aria-label="游览攻略">
    <div className="qds-atlas-guide-title">
      <h3>推荐理由</h3>
      {guide.duration&&<span><Icon name="clock" size={14}/>建议留出 {guide.duration}</span>}
      <button className="qds-text" type="button" onClick={onFacts}>费用与时间 <Icon name="chevron-down" size={13}/></button>
    </div>
    <p>{guide.reason}</p>
    {children}
    <h3>怎么玩</h3>
    <ol>{guide.stops.map(([title,body],i)=><li key={i+title}>
      <span aria-hidden="true">{i+1}</span>
      <div><b>{title}</b><p>{body}</p></div>
    </li>)}</ol>
    {guide.choice&&<p className="qds-atlas-guide-choice"><b>怎么取舍</b>{guide.choice}</p>}
  </section>;
}

export function GuideReferences({guide}:{guide:AtlasGuide}){
  return <div className="qds-atlas-guide-refs">
    <span>攻略资料 · {guide.checked}</span>
    {guide.references.some(([,url])=>url.includes('.wikipedia.org/w/index.php?oldid='))&&
      <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">背景资料据维基百科贡献者改写 · CC BY-SA 4.0 <Icon name="external" size={11}/></a>}
    {guide.references.map(([label,url])=><a key={url} href={url} rel="noreferrer" target="_blank">{label} <Icon name="external" size={11}/></a>)}
  </div>;
}
