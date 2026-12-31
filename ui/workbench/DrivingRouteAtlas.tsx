import {placeIcon} from '../../src/data/maps/placeSymbol';
import {useId, useLayoutEffect, useRef, useState,type ReactNode,type RefObject} from 'react';
import {AtlasModeIcon} from './routeAtlasModes';
import {Icon} from '../../src/components/ui/Icon';
import type {DrivingRouteStory} from '../../src/data/maps/drivingRouteStory';
import type {GoogleNotePoint} from '../../src/data/noteMap';
const artwork=import.meta.glob<string>('../../src/assets/driving-routes/*.{webp,png}',{eager:true,query:'?url',import:'default'});

type Point={x:number;y:number};
type Size={width:number;height:number};
type Box=Size & Point;

const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
function overlap(a:Box,b:Box) {
  return Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)) *
    Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
}

function labelCenters(story:DrivingRouteStory,size:Size,labels:Size[],reserved:Box[]):Point[] {
  const occupied=[...reserved];
  return story.stages.map(({anchor,labelAnchor},index)=>{
    const preferred=labelAnchor ?? {x:anchor.x,y:anchor.y+(index%2===0?-.20:.20)};
    const {width,height}=labels[index] ?? {width:86,height:25};
    const minX=width/2+4,minY=height/2+4;
    const x=preferred.x*size.width,y=preferred.y*size.height;
    const alternatives=[[0,0],[0,-height-5],[0,height+5],[-width*.4,0],[width*.4,0],[0,-height*2],[0,height*2]];
    let best:Box|undefined,lowest=Infinity;
    for(const [dx,dy] of alternatives) {
      const box={x:clamp(x+dx,minX,size.width-minX)-width/2,y:clamp(y+dy,minY,size.height-minY)-height/2,width,height};
      const penalty=occupied.reduce((sum,area)=>sum+overlap(box,area),0)*12+Math.hypot(dx,dy);
      if(penalty<lowest){lowest=penalty;best=box;}
      if(penalty===0)break;
    }
    const box=best!;
    occupied.push({x:box.x-3,y:box.y-3,width:width+6,height:height+6});
    return {x:box.x+width/2,y:box.y+height/2};
  });
}

function plain(text:string) {
  return text.replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/\*\*|__|`/g,'');
}

function stepText(markdown:string) {
  return markdown.split(/(\*\*.+?\*\*)/g).map((text,index)=>text.startsWith('**')?
    <strong key={index}>{plain(text)}</strong>:plain(text));
}

function AtlasPaper({id}:{id:string}) {
  return <svg className="qdr-paper" aria-hidden="true" viewBox="0 0 1000 420" preserveAspectRatio="none">
    <defs><pattern id={id} width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#a6afa1"/></pattern></defs>
    <rect width="1000" height="420" fill="#f3f0e5"/><rect width="1000" height="420" fill={'url(#'+id+')'} opacity=".36"/>
    <g fill="none" stroke="#a0ad94" strokeWidth="1.4" opacity=".56">
      {Array.from({length:12},(_,i)=><path key={i} transform={'translate('+(-i*12)+' '+(-i*8)+')'} d="M-30 237 C 12 231 54 222 65 163 S 117 102 175 95 S 225 54 251 24 S 312 -1 380 -10"/>)}
      {Array.from({length:12},(_,i)=><path key={i} transform={'translate('+(i*14)+' '+(i*8)+')'} d="M535 455 C 598 388 654 417 709 349 S 795 336 850 271 S 921 195 1040 157"/>)}
    </g>
  </svg>;
}

// Keep the pager outside the scrolling content, so the next group of
// stops is also reachable with a mouse or keyboard on a narrow panel.
function RoutePages({pan,count,size}:{pan:RefObject<HTMLDivElement|null>;count:number;size:Size}){
  const [view,update]=useState<{first:number;last:number;prev?:number;next?:number}>();
  useLayoutEffect(()=>{
    const node=pan.current, drawing=node?.firstElementChild;
    if(!node||!drawing)return;
    function measure(){
      if(!node||!node.clientWidth||node.scrollWidth<=node.clientWidth+1){update(undefined);return}
      const left=node.scrollLeft,right=left+node.clientWidth;
      const cells=Array.from(node.querySelectorAll<HTMLElement>('.qdr-stage'),el=>{
        return {left:el.offsetLeft-el.offsetWidth/2,right:el.offsetLeft+el.offsetWidth/2};
      });
      const first=Math.max(0,cells.findIndex(c=>c.left>=left-1));
      let last=first;
      while(cells[last+1]&&cells[last+1].right<=right+1)last++;
      update({first,last,prev:left>1?Math.max(0,(cells[first-1]?.right??0)+12-node.clientWidth):undefined,
        next:right<node.scrollWidth-1?Math.min(node.scrollWidth-node.clientWidth,(cells[last+1]?.left??node.scrollWidth)-12):undefined});
    }
    measure();
    const obs=new ResizeObserver(measure);
    obs.observe(node);obs.observe(drawing);
    node.addEventListener('scroll',measure,{passive:true});
    return ()=>{obs.disconnect();node.removeEventListener('scroll',measure)};
  },[pan,count,size]);
  function turn(left?:number){
    if(left!=null)pan.current?.scrollTo({left,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }
  if(!view)return null;
  return <div className="qdr-pages" role="group" aria-label="路线图翻页">
    <button type="button" aria-label="查看前面的站点" disabled={view.prev==null} onClick={()=>turn(view.prev)}><Icon name="chevron-left" size={15}/></button>
    <span>{view.first+1}{view.last!==view.first?'–'+(view.last+1):''} / {count}</span>
    <button type="button" aria-label="查看后面的站点" disabled={view.next==null} onClick={()=>turn(view.next)}><Icon name="chevron-right" size={15}/></button>
  </div>;
}

export function DrivingRouteAtlas({story,stops,onFocus,onOverview,stopVisual}:{
  stopVisual?:(index:number)=>ReactNode;
  story:DrivingRouteStory;stops:GoogleNotePoint[];onFocus?:(stop:GoogleNotePoint)=>void;onOverview?:()=>void
}) {
  const atlas=useRef<HTMLDivElement>(null);
  const pan=useRef<HTMLDivElement>(null);
  const [layout,setLayout]=useState<{size:Size;labels:Size[];reserved:Box[]}>({size:{width:660,height:275},labels:[],reserved:[]});
  const [selected,setSelected]=useState<number>();
  const [failedImage,setFailedImage]=useState<string>();
  const id=useId();
  const image=story.asset && artwork['../../src/assets/driving-routes/'+story.asset];
  const showArtwork=image && failedImage!==image;
  useLayoutEffect(()=>{
    const node=atlas.current;
    if(!node)return;
    function measure() {
      const bounds=node!.getBoundingClientRect();
      if(bounds.width<1 || bounds.height<1)return;
      const labels=Array.from(node!.querySelectorAll('.qdr-stage'),el=>{
        const {width,height}=el.getBoundingClientRect();return {width,height};
      });
      const reserved=Array.from(node!.querySelectorAll('.qdr-atlas-caption,.qdr-expand,.qdr-credit'),el=>{
        const box=el.getBoundingClientRect();
        return {x:box.left-bounds.left-3,y:box.top-bounds.top-3,width:box.width+6,height:box.height+6};
      });
      setLayout({size:{width:bounds.width,height:bounds.height},labels,reserved});
    }
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(node);
    node.querySelectorAll('.qdr-stage,.qdr-atlas-caption,.qdr-credit').forEach(el=>observer.observe(el));
    return ()=>observer.disconnect();
  },[story,showArtwork]);
  const {width,height}=layout.size;
  const points=story.stages.map(({anchor})=>({x:anchor.x*width,y:anchor.y*height}));
  const reserved=stopVisual&&!image?[...layout.reserved,...points.map(p=>({x:p.x-9,y:p.y-9,width:18,height:18}))]:layout.reserved;
  const centers=labelCenters(story,layout.size,layout.labels,reserved);
  const hasRoad=!!story.sourceRoads && story.path.length>=3;
  const route=story.path.map(p=>({x:p.x*width,y:p.y*height}));
  const svgPoints=route.map(p=>p.x.toFixed(2)+','+p.y.toFixed(2)).join(' ');
  const selectedStage=selected===undefined?undefined:story.stages[selected];
  function selectStage(index:number) {
    setSelected(current=>current===index?undefined:index);
    const {stopIndex}=story.stages[index];
    if(stopIndex!==undefined && stops[stopIndex])onFocus?.(stops[stopIndex]);
  }
  return <>
    {stopVisual&&!image&&<RoutePages pan={pan} count={story.stages.length} size={layout.size}/>}
    <div className="qdr-pan" ref={pan}>
      <div className="qdr-atlas" data-scene={story.scene} data-schematic={!showArtwork || undefined}
        data-visual-stops={!image&&!!stopVisual||undefined}
        style={!image && (story.stages.length>4||stopVisual) ? {minWidth:story.stages.length*(stopVisual?96:93)}:undefined}>
        <div className="qdr-plot" ref={atlas}>
          {showArtwork ? <img className="qdr-atlas-image" src={image} alt="" draggable={false} onError={()=>setFailedImage(image)}/>
            : <AtlasPaper id={id+'-paper'}/>}
          <svg className="qdr-overlay" aria-hidden="true" viewBox={'0 0 '+width+' '+height} preserveAspectRatio="none">
            {points.map((p,i)=><line key={i} className="qdr-leader" x1={p.x} y1={p.y} x2={centers[i].x} y2={centers[i].y}/>)}
            {hasRoad && <>
              <polyline className="qdr-route-halo" points={svgPoints}/>
              <polyline className="qdr-route-trace" points={svgPoints}/>
            </>}
            {points.map((p,i)=><circle key={i} className="qdr-route-node" data-stage-index={i} data-role={story.stages[i].role}
              cx={p.x} cy={p.y} r={story.stages[i].role==='via'?3.4:5}/>)}
            {points.map((p,i)=><circle key={i} className="qdr-node-hit" data-stage-index={i}
              cx={p.x} cy={p.y} r={13} onClick={()=>selectStage(i)}/>)}
          </svg>
          <div className="qdr-atlas-caption">
            <AtlasModeIcon mode="driving" size={15}/>
            <span>驾车路线</span>{story.caption && <span className="qdr-region">{story.caption}</span>}
          </div>
          {onOverview && <button className="qdr-expand" type="button" aria-label="在右侧地图查看整条路线" title="查看整条路线" onClick={onOverview}>
            <Icon name="expand" size={15}/></button>}
          {story.stages.map((stage,i)=>{
            const point=stage.stopIndex===undefined?undefined:stops[stage.stopIndex];
            const role={origin:'起点',via:'途经',destination:'终点'}[stage.role];
            const label=role+'：'+(point?.label ?? plain(stage.label));
            return <button key={i} type="button" className="qdr-stage" data-role={stage.role} data-stage-index={i}
              data-active={selected===i || undefined} style={{left:centers[i].x,top:centers[i].y}}
              aria-label={label} aria-description={plain(stage.markdown)} title={plain(stage.markdown)}
              aria-expanded={selected===i} aria-controls={selected===i?id+'-step':undefined}
              onClick={()=>selectStage(i)}>
              {!image&&stage.stopIndex!=null&&stopVisual?.(stage.stopIndex)}
              <span className="qdr-role" aria-hidden="true">{stage.role==='via'?i+1:role[0]}</span>
              <Icon name={point?placeIcon(point.kind,point.label):'driving'} size={14}/>
              <span className="qdr-step-name">{stepText(stage.label)}</span>
            </button>;
          })}
          <div className="qdr-credit">{hasRoad?'道路走向':'停靠顺序'}{hasRoad && <> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a></>}</div>
        </div>
        {!!story.unplacedStops?.length && <div className="qdr-via-stops"><span>已指定途经</span>
          {story.unplacedStops.map(via=>onFocus && stops[via.stopIndex] ?
            <button key={via.stopIndex} type="button" onClick={()=>onFocus(stops[via.stopIndex])}>
              <Icon name={placeIcon(stops[via.stopIndex].kind,via.label)} size={12}/>{via.label}
            </button> : <span key={via.stopIndex}><Icon name={placeIcon(undefined,via.label)} size={12}/>{via.label}</span>)}
        </div>}
      </div>
    </div>
    {selectedStage && <div className="qdr-step-detail" id={id+'-step'} aria-live="polite">
      <span>第 {(selected ?? 0)+1} 步</span><div>{stepText(selectedStage.markdown)}</div>
    </div>}
  </>;
}
