import {useId, useLayoutEffect, useRef, useState} from 'react';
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

export function DrivingRouteAtlas({story,stops,onFocus,onOverview}:{
  story:DrivingRouteStory;stops:GoogleNotePoint[];onFocus?:(stop:GoogleNotePoint)=>void;onOverview?:()=>void
}) {
  const atlas=useRef<HTMLDivElement>(null);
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
  const centers=labelCenters(story,layout.size,layout.labels,layout.reserved);
  const points=story.stages.map(({anchor})=>({x:anchor.x*width,y:anchor.y*height}));
  const hasRoad=story.path.length>1;
  const route=hasRoad?story.path.map(p=>({x:p.x*width,y:p.y*height})):points;
  const svgPoints=route.map(p=>p.x.toFixed(2)+','+p.y.toFixed(2)).join(' ');
  const selectedStage=selected===undefined?undefined:story.stages[selected];
  function selectStage(index:number) {
    setSelected(current=>current===index?undefined:index);
    const {stopIndex}=story.stages[index];
    if(stopIndex!==undefined && stops[stopIndex])onFocus?.(stops[stopIndex]);
  }
  return <>
    <div className="qdr-pan">
      <div className="qdr-atlas" data-scene={story.scene} data-schematic={!showArtwork || undefined}
        style={!image && story.stages.length>4 ? {minWidth:story.stages.length*93}:undefined}>
        <div className="qdr-plot" ref={atlas}>
          {showArtwork ? <img className="qdr-atlas-image" src={image} alt="" draggable={false} onError={()=>setFailedImage(image)}/>
            : <AtlasPaper id={id+'-paper'}/>}
          <svg className="qdr-overlay" aria-hidden="true" viewBox={'0 0 '+width+' '+height} preserveAspectRatio="none">
            {points.map((p,i)=><line key={i} className="qdr-leader" x1={p.x} y1={p.y} x2={centers[i].x} y2={centers[i].y}/>)}
            <polyline className="qdr-route-halo" points={svgPoints}/>
            <polyline className="qdr-route-trace" data-schematic={!hasRoad || undefined} points={svgPoints}/>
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
              <span className="qdr-role" aria-hidden="true">{stage.role==='via'?i+1:role[0]}</span>
              <span className="qdr-step-name">{stepText(stage.label)}</span>
            </button>;
          })}
          <div className="qdr-credit">路线示意{hasRoad && <> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a></>}</div>
        </div>
        {!!story.unplacedStops?.length && <div className="qdr-via-stops"><span>已指定途经</span>
          {story.unplacedStops.map(via=>onFocus && stops[via.stopIndex] ?
            <button key={via.stopIndex} type="button" onClick={()=>onFocus(stops[via.stopIndex])}>
              <Icon name="map-pin" size={12}/>{via.label}
            </button> : <span key={via.stopIndex}>{via.label}</span>)}
        </div>}
      </div>
    </div>
    {selectedStage && <div className="qdr-step-detail" id={id+'-step'} aria-live="polite">
      <span>第 {(selected ?? 0)+1} 步</span><div>{stepText(selectedStage.markdown)}</div>
    </div>}
  </>;
}
