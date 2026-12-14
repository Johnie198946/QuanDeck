import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { StoryStop, StoryTheme } from '../../../src/data/storyMap';
import { Icon } from '../../../src/components/ui/Icon';
import { LandmarkIcon, LandmarkPortrait, MapLandmarkLabel } from './StoryLandmarks';
import { Boat, Footbridge, Terrain, Trailhead, variation, StationRing, AtlasWater } from './StoryMapTerrain';
import './story-map.css';
import {ResearchExplorer, explorerFootfalls} from './ResearchExplorer';

type Insight = { summary: string; highlights: string[] };
interface Props {
  noteId: string;
  title: string;
  theme: StoryTheme;
  stops: StoryStop[];
  activeId: string | null;
  hoveredId?: string | null;
  worldSeed?: string;
  sectionInsights?: Record<string, Insight>;
  summaryStatus: string;
  onNavigate: (id: string) => void;
}

type Point = { x: number; y: number };
const mapWidth = 560;
const rowHeight = 196;
const runSpeed = 100; // SVG units per second along the road.
function hash(text: string) {
  let value = 2166136261;
  for (const c of text) value = Math.imul(value ^ c.charCodeAt(0), 16777619);
  return value >>> 0;
}

function plot(stops: StoryStop[], seed: number) {
  const rows: {stops: StoryStop[]; seed: number; chapter: number; slot: number; flip: boolean; continuation: boolean}[] = [];
  let chapter = -1;
  for (const stop of stops) {
    const previous = rows.at(-1);
    if (!previous || stop.level === 1) {
      // A title edit may change the DOM identity after reopen. Only the note and
      // structural slot place pins and terrain. The heading supplies the landmark.
      chapter++;
      const flip = (chapter % 2 === 1) !== (variation(seed, 48) > .5);
      rows.push({stops: [stop], seed: seed ^ Math.imul(chapter + 1, 65537), chapter, slot: 0, flip, continuation: false});
    } else if (previous.stops.length === 3) {
      rows.push({stops: [stop], seed: seed ^ Math.imul(previous.chapter + 1, 65537) ^ Math.imul(previous.slot + 1, 193), chapter: previous.chapter, slot: previous.slot + 1, flip: !previous.flip, continuation: true});
    } else previous.stops.push(stop);
  }
  const islands = rows.map((row, index) => {
    const placement = seed ^ Math.imul(row.chapter, 65537) ^ Math.imul(row.slot, 193);
    const y = 148 + index * rowHeight + variation(placement, 32) * 19;
    const pins = row.stops.map((_, col) => {
      const x = [96, 281, 460][col] + (variation(placement, 12 + col) - .5) * 49;
      return {x: row.flip ? mapWidth - x : x, y: y + variation(placement, col) * 28};
    });
    const min = Math.min(...pins.map(p => p.x)), max = Math.max(...pins.map(p => p.x));
    return {...row, pins, x: (max + min) / 2 + (variation(row.seed, 25) - .5) * 31, y: y - 5, rx: (max - min) / 2 + 91 + variation(row.seed, 19) * 26, ry: 88 + variation(row.seed, 67) * 26};
  });
  const points = islands.flatMap(row => row.pins);
  const roads = points.slice(1).map((to, index) => {
    const from = points[index];
    const bend = (variation(seed, 14 + index) - .5) * 48;
    if (to.y - from.y > 100) {
      const halfway = (from.y + to.y) / 2;
      return `M${from.x} ${from.y} C${from.x + bend} ${halfway} ${to.x + bend} ${halfway} ${to.x} ${to.y}`;
    }
    const sway = (to.x > from.x ? 1 : -1) * (45 + bend / 2);
    return `M${from.x} ${from.y} C${from.x + sway} ${from.y + 39} ${to.x - sway} ${to.y - 30} ${to.x} ${to.y}`;
  });
  return { islands, points, roads, height: islands.length ? 108 + islands.length * rowHeight : 0 };
}

function Traveler({ points, paths, index, layoutKey, reading, onTravel }: {
  points: Point[];
  paths: React.RefObject<(SVGPathElement | null)[]>;
  index: number;
  layoutKey: string;
  reading: boolean;
  onTravel: (y: number) => void;
}) {
  const marker = useRef<SVGGElement>(null);
  const position = useRef({ key: '', step: index, facing: 1 });
  useLayoutEffect(() => {
    const current = position.current;
    const el = marker.current;
    if (!el) return;
    const footfalls = explorerFootfalls(el);
    const render = (point: Point, step: number, bounce = 0, facing = current.facing) => {
      el.setAttribute('transform', `translate(${point.x} ${point.y - bounce}) scale(${facing} 1)`);
      current.step = step;
      current.facing = facing;
    };
    const arrive = () => {
      el.dataset.motion = 'idle';
      delete el.dataset.following;
      render(points[index],index);
    };
    const entry = current.key === '';
    const reflow = current.key !== layoutKey;
    current.key = layoutKey;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    if ((!entry && (reflow || current.step === index)) || reduced.matches) {
      arrive();
      return;
    }
    const startStep = current.step;
    const firstSegment = Math.floor(Math.min(startStep, index));
    const endStep = Math.max(startStep, index);
    const route: {path: SVGPathElement; index: number; length: number; from: number; to: number}[] = [];
    for (let segment = firstSegment; segment < endStep && !entry; segment++) {
      const path = paths.current[segment];
      if (!path) { arrive(); return; }
      const length = path.getTotalLength();
      route.push({path, index: segment, length,
        from: Math.max(0, Math.min(startStep, index) - segment) * length,
        to: Math.min(1, endStep - segment) * length});
    }
    const forward = index > startStep;
    if (!forward) route.reverse();
    let pathLength = 0;
    const routeLegs = route.map(segment => {
      const start = pathLength;
      pathLength += segment.to - segment.from;
      return {...segment, start, end: pathLength};
    });
    const distance = entry ? 16 : pathLength;
    if (distance <= 0) { arrive(); return; }
    const duration = entry ? 380 : Math.max(500, distance * 1000 / runSpeed);
    const start = performance.now();
    let frame = 0;
    function sample(traveled: number) {
      const at = Math.max(0, Math.min(distance, traveled));
      if (entry) {
        const target = points[index];
        return {point:{x:target.x - 16 + at, y:target.y + 4 * (1 - at / 16)}, step:index};
      }
      const segment = routeLegs.find(segment => at <= segment.end) ?? routeLegs[routeLegs.length - 1];
      const local = at - segment.start;
      const length = forward ? segment.from + local : segment.to - local;
      return {point:segment.path.getPointAtLength(length), step:segment.index + length / segment.length};
    }
    const groundAt = (at: number) => sample(at).point;
    function stepAt(traveled: number) {
      const {point, step} = sample(traveled);
      const next = groundAt(traveled + .5);
      const facing = Math.abs(next.x - point.x) > .1 ? Math.sign(next.x - point.x) : current.facing;
      const lift = footfalls(groundAt, traveled, distance, facing);
      render(point, step, lift, facing);
      if (!entry) onTravel(point.y);
    }
    el.dataset.motion = 'walking';
    if (!entry) el.dataset.following = '';
    stepAt(0);
    function walk(now: number) {
      const progress = Math.min(1, (now - start) / duration);
      if (progress === 1 || reduced.matches) {
        arrive();
        if (!entry) onTravel(points[index].y);
        return;
      }
      stepAt(distance * progress);
      frame = requestAnimationFrame(walk);
    }
    frame = requestAnimationFrame(walk);
    return () => cancelAnimationFrame(frame);
  }, [points, paths, index, layoutKey, onTravel]);
  return <g ref={marker} data-traveler="" data-reading={reading || undefined} pointerEvents="none"><ResearchExplorer/></g>;
}

function HighlightedSummary({insight}: {insight: Insight}) {
  const parts = [];
  const words = [...new Set(insight.highlights.map(word => word.trim()).filter(Boolean))].sort((a,b) => b.length - a.length);
  let offset = 0;
  while (offset < insight.summary.length) {
    let at = insight.summary.length, match = '';
    for (const word of words) {
      const start = insight.summary.indexOf(word, offset);
      if (start >= 0 && start < at) { at = start; match = word; }
    }
    parts.push(insight.summary.slice(offset, at));
    if (!match) break;
    parts.push(<mark key={at} data-color={words.indexOf(match) % 4}>{match}</mark>);
    offset = at + match.length;
  }
  return <p className="qs-story-summary">{parts}</p>;
}

function ChapterCard({stop, theme, seed, insight, summaryStatus, id, frame, anchor, viewport, onEnter, onLeave}: {
  stop: StoryStop; theme: StoryTheme; seed: number; insight?: Insight; summaryStatus: string; id: string;
  frame: RefObject<HTMLElement | null>; anchor: SVGGElement | undefined; viewport: RefObject<HTMLDivElement | null>;
  onEnter: () => void; onLeave: () => void;
}) {
  const card = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const pane = frame.current, node = card.current, port = viewport.current;
    if (!pane || !node || !anchor || !port) return;
    function place() {
      if (!pane || !node || !anchor) return;
      const bounds = pane.getBoundingClientRect(), pin = anchor.getBoundingClientRect();
      const inset = 8, gap = 6, toolbarBottom = 55;
      const left = pin.left - bounds.left, right = pin.right - bounds.left;
      const top = pin.top - bounds.top, bottom = pin.bottom - bounds.top;
      const rightSpace = bounds.width - inset - right - gap;
      const sideSpace = Math.floor(Math.max(left - gap - inset, rightSpace));
      let x: number, y: number;
      if (sideSpace >= 190) {
        node.style.maxWidth = sideSpace + 'px';
        node.style.removeProperty('max-height');
        const h = node.offsetHeight;
        x = rightSpace >= node.offsetWidth ? right + gap : left - gap - node.offsetWidth;
        y = Math.min(bounds.height - h - inset, Math.max(toolbarBottom, (top + bottom - h) / 2));
      } else {
        node.style.removeProperty('max-width');
        // Keep a wrapped label clickable even when a long card needs to scroll.
        const belowTop = Math.max(toolbarBottom, bottom + gap);
        const aboveBottom = Math.min(bounds.height - inset, top - gap);
        const below = bounds.height - inset - belowTop;
        const above = aboveBottom - toolbarBottom;
        const contentHeight = node.scrollHeight + node.offsetHeight - node.clientHeight;
        const placeBelow = below >= contentHeight || below >= above;
        node.style.maxHeight = Math.max(0, placeBelow ? below : above) + 'px';
        x = (left + right - node.offsetWidth) / 2;
        y = placeBelow ? belowTop : aboveBottom - node.offsetHeight;
      }
      node.style.left = Math.max(inset, Math.min(x, bounds.width - node.offsetWidth - inset)) + 'px';
      node.style.top = Math.max(inset, y) + 'px';
      node.style.visibility = bottom < 0 || top > bounds.height ? 'hidden' : 'visible';
    }
    place();
    const observer = new ResizeObserver(place);
    observer.observe(pane); observer.observe(node);
    port.addEventListener('scroll', place, {passive:true});
    return () => { observer.disconnect(); port.removeEventListener('scroll', place); };
  }, [anchor, frame, viewport, stop]);
  return <aside id={id} ref={card} role="tooltip" className="qs-story-card" onPointerEnter={onEnter} onPointerLeave={onLeave}>
    <LandmarkPortrait theme={stop.landmarkTheme || theme} landmark={stop.landmark} label={stop.title} seed={seed}/>
    <div className="qs-story-card-copy">
      <div className="qs-story-card-title">
        <LandmarkIcon theme={stop.landmarkTheme || theme} label={stop.title} landmark={stop.landmark}/>
        <h3>{stop.title}</h3>
      </div>
      <small><Icon name="ask-ai" size={13}/>Agent 摘要</small>
      {insight ? <HighlightedSummary insight={insight}/> : <p role="status">{summaryStatus}</p>}
    </div>
  </aside>;
}

export default function StoryMap({ noteId, theme, title, stops, activeId, hoveredId, worldSeed, sectionInsights, summaryStatus, onNavigate }: Props) {
  const seed = hash(noteId + '|' + (worldSeed || ''));
  const geometry = useMemo(() => plot(stops, seed), [stops, seed]);
  const { islands, points, roads } = geometry;
  const layoutKey = JSON.stringify(points);
  const index = Math.max(0, stops.findIndex(stop => stop.id === activeId));
  const paths = useRef<(SVGPathElement | null)[]>([]);
  const frame = useRef<HTMLElement>(null), viewport = useRef<HTMLDivElement>(null);
  const nodes = useRef(new Map<string, SVGGElement>());
  const manualScroll = useRef(false);
  const [portHeight, setPortHeight] = useState(560);
  const [localHover, setLocalHover] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const symbols = useId();
  const cardId = localHover ?? hoveredId;
  const cardStop = cardId && cardId !== dismissed ? stops.find(stop => stop.id === cardId) : undefined;

  useLayoutEffect(() => {
    const pane = viewport.current;
    if (!pane) return;
    const measure = () => { if (pane.clientWidth) setPortHeight(Math.ceil(mapWidth * pane.clientHeight / pane.clientWidth)); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => observer.disconnect();
  }, []);
  const worldHeight = Math.max(portHeight, geometry.height || 290);
  const offsetY = geometry.height ? (worldHeight - geometry.height) * .48 : 0;
  const followTraveler = useCallback((y: number) => {
    const pane = viewport.current;
    if (pane && !manualScroll.current) pane.scrollTo({top: (y + offsetY - 18) * pane.clientWidth / mapWidth - pane.clientHeight / 2, behavior: 'instant'});
  }, [offsetY]);
  const cameraIndex = hoveredId ? stops.findIndex(stop => stop.id === hoveredId) : index;
  const cameraY = points[cameraIndex]?.y;
  useLayoutEffect(() => {
    const pane = viewport.current;
    if (!pane || cameraY === undefined) return;
    // During chapter navigation the camera follows the moving traveler.
    if (pane.querySelector('[data-traveler][data-motion="walking"][data-following]')) return;
    const scale = pane.clientWidth / mapWidth;
    pane.scrollTo({top: (cameraY + offsetY - 18) * scale - pane.clientHeight / 2,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
  }, [cameraY, offsetY, portHeight]);
  useEffect(() => () => clearTimeout(leaveTimer.current), []);
  useEffect(() => { setDismissed(null); }, [hoveredId]);
  useEffect(() => {
    if (!cardId) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { clearTimeout(leaveTimer.current); setDismissed(cardId); setLocalHover(null); }
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [cardId]);
  function show(id: string) { clearTimeout(leaveTimer.current); setDismissed(null); setLocalHover(id); }
  function leave() { clearTimeout(leaveTimer.current); leaveTimer.current = setTimeout(() => setLocalHover(null), 210); }
  function close() { clearTimeout(leaveTimer.current); setDismissed(cardId ?? null); setLocalHover(null); }
  function go(i: number) {
    if (!stops[i]) return;
    manualScroll.current = false;
    onNavigate(stops[i].id);
  }
  const emptyX = 220 + variation(seed, 31) * 115;
  const emptyY = Math.max(115, worldHeight * .52);
  return <section className="qs-story" aria-label={title ? title + '的叙事地图' : '叙事地图'} ref={frame}
    tabIndex={0}
    onPointerDown={e => { if (!(e.target as Element).closest('.qs-story-stop,.qs-story-card')) close(); }}
    onKeyDown={e => {
      if (e.altKey || e.shiftKey || e.metaKey || e.ctrlKey) return;
      if (e.key === 'Escape') { close(); e.preventDefault(); }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const next = index + (e.key === 'ArrowRight' ? 1 : -1);
        if (stops[next]) { go(next); nodes.current.get(stops[next].id)?.focus({preventScroll:true}); }
      }
    }}>
    <div className="qs-story-viewport" ref={viewport}
      onWheel={() => { manualScroll.current = true; }}
      onTouchMove={() => { manualScroll.current = true; }}>
      <svg data-world="" viewBox={`0 0 ${mapWidth} ${worldHeight}`} role="group" aria-label="章节路线">
        <AtlasWater height={worldHeight} seed={seed}/>
        <Terrain x={variation(seed, 5) < .5 ? 52 : 497} y={portHeight * .177} rx={58} ry={29} seed={seed} theme={theme}/>
        <Terrain x={variation(seed, 6) < .5 ? -9 : 574} y={worldHeight + 14} rx={152} ry={84} seed={seed + 8} theme={theme}/>
        <g transform={`translate(0 ${offsetY})`}>
          {islands.map((island, row) => <g key={island.stops[0].id}>
            {island.continuation && <Terrain x={island.pins[0].x} y={island.y - rowHeight / 2} rx={49} ry={68} seed={island.seed} theme={theme}/>}
            <Terrain {...island} x={island.x * .79 + 280 * .21} rx={Math.max(169, island.rx + 46)}
              ry={island.ry + 37} theme={theme}/>
            {island.stops.length < 3 && <g>
              <Terrain x={island.flip ? 49 : 511}
                y={island.y - 62 + variation(island.seed, 15) * 82}
                rx={42 + variation(island.seed, 27) * 57} ry={54} seed={island.seed + 8} theme={theme}/>
              {row % 4 === 1 && <Boat x={island.flip ? 91 : 467} y={island.y + 62} size={.78}/>}
            </g>}
          </g>)}
          <g fill="none" strokeLinecap="round" aria-hidden="true">
            {roads.map((d, i) => <g key={i}>
              <path d={d} stroke={i < index ? '#98a397' : '#b6bdb1'} strokeWidth="7.8"/>
              <path d={d} ref={el => { paths.current[i] = el; }} stroke="#fffefa" strokeWidth="5.8"/>
              {i < index && <path d={d} stroke="#7a8679" strokeWidth="1.15" strokeDasharray="1 5"/>}
              {points[i + 1].y - points[i].y > 100 && <Footbridge d={d}/>}
            </g>)}
          </g>
          {stops.map((stop, i) => {
            const { x, y } = points[i];
            const neighbors = [points[i-1],points[i+1]].filter(p=>p && Math.abs(p.y-y)<rowHeight/2);
            const left = Math.max(6-x, ...neighbors.filter(p=>p.x<x).map(p=>(p.x-x)/2+4));
            const right = Math.min(mapWidth-6-x, ...neighbors.filter(p=>p.x>x).map(p=>(p.x-x)/2-4));
            return <g key={stop.id} ref={el => { if (el) nodes.current.set(stop.id, el); else nodes.current.delete(stop.id); }}
              className="qs-story-stop" role="button" tabIndex={0} aria-label={stop.title}
              aria-describedby={cardStop?.id === stop.id ? symbols + '-card' : undefined}
              aria-current={i === index ? 'step' : undefined} transform={`translate(${x} ${y})`}
              onPointerEnter={() => show(stop.id)} onPointerLeave={leave} onFocus={() => show(stop.id)} onBlur={leave}
              onClick={() => { go(i); show(stop.id); }}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(i); show(stop.id); } }}>
              <StationRing active={i===index}/>
              <MapLandmarkLabel theme={stop.landmarkTheme || theme} label={stop.title} landmark={stop.landmark}
                major={stop.level===1} left={left} right={right}/>
            </g>;
          })}
          {!!points.length && <Traveler points={points} paths={paths} index={index} layoutKey={layoutKey} reading={!!cardStop} onTravel={followTraveler}/>}
        </g>
        {!points.length && <g>
          <Terrain x={emptyX} y={emptyY} rx={247} ry={160} seed={seed + 7} theme={theme}/>
          <Terrain x={emptyX < 278 ? 504 : 49} y={emptyY - 139} rx={132} ry={83} seed={seed + 9} theme={theme}/>
          <Terrain x={emptyX < 278 ? 51 : 491} y={emptyY + 147} rx={103} ry={71} seed={seed + 12} theme={theme}/>
          <g transform={`translate(${emptyX} ${emptyY})`}><Trailhead/></g>
          <Boat x={emptyX + (emptyX < 278 ? 143 : -143)} y={emptyY + 191}/>
          <g transform={`translate(${emptyX + 7} ${emptyY + 26})`} data-traveler="" data-motion="idle"><ResearchExplorer/></g>
        </g>}
      </svg>
    </div>
    {cardStop && <ChapterCard id={symbols + '-card'} stop={cardStop} theme={theme} seed={hash(cardStop.title) ^ seed}
      insight={sectionInsights?.[cardStop.id]} summaryStatus={summaryStatus} frame={frame} anchor={nodes.current.get(cardStop.id)} viewport={viewport}
      onEnter={() => clearTimeout(leaveTimer.current)} onLeave={leave}/>}
  </section>;
}
