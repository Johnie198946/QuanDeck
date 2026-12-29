import {useId, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {storyLandmarks, type StoryLandmark, type StoryTheme} from '../../../src/data/storyMap';
import landmarkSheet from './art/chapter-landmarks.webp';
import postcard from './art/field-postcard.webp';

interface LandmarkProps {
  theme: StoryTheme;
  landmark?: StoryLandmark;
  label: string;
}

const themeBuildings: Record<StoryTheme, StoryLandmark> = {
  city: 'market', travel: 'lighthouse', science: 'observatory', construction: 'windmill',
  growth: 'library', frontier: 'camp', atlas: 'camp',
};

// Also supplies meaningful art offline and for plans saved before individual
// landmarks were recorded. An Agent's explicit choice always takes precedence.
function buildingFor({theme, label, landmark}: LandmarkProps): StoryLandmark {
  if (landmark) return landmark;
  if (/竞品|竞争|策略|对比|战[略术]|benchmark|competitor|strategy/i.test(label)) return 'castle';
  if (/痛点|难点|问题|障碍|瓶颈|challenge|problem|barrier/i.test(label)) return 'maze';
  if (/洞察|机会|创新|灵感|主要发现|关键发现|insight|opportunit|idea|finding/i.test(label)) return 'beacon';
  if (/结论|终点|展望|总结|路线|路径|conclusion|outlook|route|journey/i.test(label)) return 'lighthouse';
  if (/市场|商业|交易|市集|market|commerce/i.test(label)) return 'market';
  if (/背景|文献|资料|概览|首页|background|overview|literature/i.test(label)) return 'library';
  if (/建设|实施|执行|工艺|落地|implementation|construction/i.test(label)) return 'windmill';
  if (/走访|访谈|出发|启程|出行|expedition|fieldwork|interview/i.test(label)) return 'camp';
  if (/调研|观测|观察|研究|分析|验证|实验|research|observation|analysis|experiment|validation/i.test(label)) return 'observatory';
  return themeBuildings[theme];
}

function Building({kind, x, floor, size}: {kind:StoryLandmark; x:number; floor:number; size:number}) {
  // All nine cutouts have the same baseline in a three-column, 256px-cell atlas.
  const index = storyLandmarks.indexOf(kind);
  const tile = useId();
  const window = [index % 3 * 256, Math.floor(index / 3) * 256, 256, 256];
  const left = x - size / 2, top = floor - size;
  return <g data-landmark={kind} aria-hidden="true">
    <defs><pattern id={tile} x={left} y={top} width={size} height={size}
      patternUnits="userSpaceOnUse" viewBox={window.join(' ')}>
      <image href={landmarkSheet} width="768" height="768"/>
    </pattern></defs>
    <rect x={left} y={top} width={size} height={size} fill={`url(#${tile})`}/>
  </g>;
}

const glyphs:Record<StoryLandmark, ReactNode> = {
  market: <><path d="m3 10 2.2-6.2h13.6L21 10M4.2 12.2v7.5h15.6v-7.5M8.5 19.5v-5.8h4.4v5.8"/><path d="M3 10c0 3 4.5 3 4.5 0 0 3 4.5 3 4.5 0 0 3 4.5 3 4.5 0 0 3 4.5 3 4.5 0M8.7 4l-1.2 6M15.3 4l1.2 6"/></>,
  observatory: <><path d="m4 11.4 10.7-5.5 2.2 4.3L6.2 15.7zM14.3 5l2.5-1.3 3.1 6.1-2.5 1.3M4.3 13l-2 1M10.5 14l2.1 1.4M13.4 15.5v4.8M13.4 15.5l-3.8 4.8M13.4 15.5l4.1 4.8"/></>,
  library: <><path d="M12 6.2C9.7 4.5 5.8 4.3 3 5.4v13c3.1-1.1 6.6-.8 9 1.2 2.4-2 5.9-2.3 9-1.2v-13c-2.8-1.1-6.7-.9-9 0.8Zm0 0v13.4"/><path d="M5.8 8.8c1.3-.3 2.5-.2 3.7.4M14.7 9.2c1.2-.6 2.4-.7 3.7-.4"/></>,
  castle: <><path d="M4.2 3.8v3h2.4v-3h2.5v5.4l-1.2 1.4v2.2h8.2v-2.2l-1.2-1.4V3.8h2.5v3h2.4v-3M4.2 6.8v2.4l1.1 1.4v9.1h13.4v-9.1l1.1-1.4V6.8"/><path d="M10.1 19.7v-2.6c0-2.5 3.8-2.5 3.8 0v2.6"/></>,
  maze: <><path d="M10 3.8H3.8v16.4h6.8m3.8 0h5.8V3.8h-6.4M8 3.8v4.4h7.9v4.1h-4.1v4.1H7.8V12H3.9m12.2 4.4h4.1"/></>,
  beacon: <><path d="M8.9 16.4c0-2.4-2.8-3.4-2.8-7a5.9 5.9 0 0 1 11.8 0c0 3.6-2.8 4.6-2.8 7zM9.4 19.1h5.2m-4 2h2.8"/><path d="m10.2 9.8 1.8 1.8 1.8-1.8M12 11.8v4.1"/></>,
  lighthouse: <><path d="m8 8.8 4-3.2 4 3.2v4.1H8zM12 4v1.5M7.3 13h9.4M9 13l-2 7h10l-2-7M8.4 16.3l7.5 1.5M8.5 8.8h7M12 9v3.3M3 8l2.4 1M21 8l-2.4 1"/></>,
  windmill: <><path d="m10.3 13.7-1.6 6.6h7.6l-1.7-6.6M7 20.3h11.2M12 10.7l-5-5L4.5 8l4.1 3m3.7-.7 4.8-5.2-2.2-2.1-3 4.4m.6 4 5 4.8 2.1-2.2-4.1-3m-4.3.9-5 5.1L4 15l4.6-3.2"/><circle cx="12" cy="11" r="1.4"/></>,
  camp: <><path d="m12 5.5 8.7 13.8H3.3L12 5.5ZM9.7 3.4l2.3 2.1 2.3-2.1M8.8 19.3l3.2-5.9 3.2 5.9M2.1 20h19.8"/></>,
};

export function LandmarkIcon({marker, ...props}:LandmarkProps & {marker?:boolean}) {
  const kind = buildingFor(props);
  return <svg className="qs-poi-icon" data-poi-icon={kind} data-landmark={marker ? kind : undefined}
    viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{glyphs[kind]}</svg>;
}

const labelMeasurements = new WeakMap<Element, () => void>();
let labelObserver: ResizeObserver | undefined;

// foreignObject retains native word wrapping for Latin and CJK titles. Measuring
// its text box keeps the SVG hit area and tooltip anchor on the visible marker.
export function MapLandmarkLabel({left,right,major,...props}:LandmarkProps & {left:number;right:number;major:boolean}) {
  const row = useRef<HTMLDivElement>(null);
  const [size,setSize] = useState({width:60,height:26});
  const maxWidth = Math.min(180,right-left);
  useLayoutEffect(()=>{
    const element = row.current;
    if (!element) return;
    const measure = () => {
      const width = element.offsetWidth, height = element.offsetHeight;
      if (width && height) setSize(old=>old.width===width && old.height===height ? old : {width,height});
    };
    measure();
    labelMeasurements.set(element,measure);
    labelObserver ??= new ResizeObserver(entries=>{
      for (const entry of entries) labelMeasurements.get(entry.target)?.();
    });
    labelObserver.observe(element);
    return () => {
      labelObserver?.unobserve(element);
      labelMeasurements.delete(element);
    };
  },[maxWidth,major,props.label]);
  const x = Math.max(left, Math.min(-size.width/2, right-size.width));
  return <>
    <rect x={x-2} y="0" width={size.width+4} height={size.height+14} fill="transparent"/>
    <foreignObject x={x} y="12" width={size.width+1} height={size.height+2} overflow="visible">
      <div ref={row} className="qs-story-poi" data-major={major || undefined} style={{maxWidth}}>
        <LandmarkIcon {...props} marker/><span className="qs-story-label-text">{props.label}</span>
      </div>
    </foreignObject>
  </>;
}

export function LandmarkPortrait({seed, ...props}: LandmarkProps & {seed:number}) {
  const x = (seed >>> 0) % 2 === 0 ? 148 : 172;
  return <svg viewBox="0 0 320 150" className="qs-story-portrait" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <image href={postcard} width="320" height="150" preserveAspectRatio={x < 160 ? 'xMinYMid slice' : 'xMaxYMid slice'}/>
    <ellipse cx={x + 4} cy="132" rx="53" ry="7" fill="var(--qd-violet-deep)" opacity=".18"/>
    <Building kind={buildingFor(props)} x={x} floor={135} size={125}/>
  </svg>;
}
