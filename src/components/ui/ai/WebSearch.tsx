// Adapted from Rare UI (https://rareui.com) for QuanDeck.
// Copyright (c) 2026 Swami Malode. See RARE-UI-LICENSE.txt.
import {useEffect, useId, useMemo, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent} from 'react';
import {AnimatePresence, animate, motion, useMotionValue, type AnimationPlaybackControls, type Transition, type Variants} from 'motion/react';
import {Icon} from '../Icon';
import {useReducedEffects} from '../useReducedEffects';
import {ElapsedTime} from './LatticeLoader';
import {Shimmer} from './InlineAiStatus';
import {sourceBrand, webSources, type WebSource, type SourceRow} from './webSources';
import wikipedia from '../../../assets/source-icons/wikipedia.ico';
import openstreetmap from '../../../assets/source-icons/openstreetmap.png';
import xiaohongshu from '../../../assets/source-icons/xiaohongshu.ico';
import obsidian from '../../../assets/obsidian-logo-gradient.svg';
import cursor from '../../../assets/agents/cursor.svg';
import opencode from '../../../assets/agents/opencode.svg';
import ffmpeg from '../../../assets/tools/ffmpeg.svg';
import pandoc from '../../../assets/tools/pandoc.svg';
import './web-search.css';

const COLUMNS = 4;
// each result closes this share of the gap left, so the ring fills fast early and never hits the end on its own
const STEP = 0.3;
const START = 0.08;
const CREEP = 0.25;
const CREEP_SECONDS = 4;
const RING_HOLD = 0.45;
const STACK = 4;
// hover waits a beat before acting, so a pointer just passing through never triggers it
const SPREAD_DELAY = 150;
const PREVIEW_DELAY = 300;
const LEAVE_DELAY = 150;

const SWAP: Transition = { type: "spring", duration: 0.55, bounce: 0.1 };
const POP: Transition = { type: "spring", duration: 0.5, bounce: 0.4 };
const SPREAD: Transition = { type: "spring", duration: 0.35, bounce: 0 };
const OPEN: Transition = { type: "spring", duration: 0.5, bounce: 0.08 };
const CARD: Transition = { type: "spring", duration: 0.5, bounce: 0.1 };
const STAGGER = 0.045;
const RING: Transition = { type: "spring", duration: 0.6, bounce: 0 };
const INSTANT: Transition = { duration: 0 };

const swapVariants: Variants = {
  enter: { y: 6, opacity: 0, filter: "blur(3px)" },
  center: { y: 0, opacity: 1, filter: "blur(0px)" },
  exit: { y: -6, opacity: 0, filter: "blur(3px)" },
};

const cardVariants: Variants = {
  enter: { opacity: 0, y: 8, scale: 0.97, filter: "blur(6px)" },
  center: { opacity: 1, y: 0, scale: 1, filter: "blur(0px)" },
  exit: { opacity: 0, scale: 0.97, filter: "blur(4px)" },
};

const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const RING_CIRCLE = { ...STROKE, cx: 14, cy: 14, r: 13, strokeWidth: 1.5 };

const hash = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  }
  return h >>> 0;
};

const tints = ['clay','pine','slate','ochre'] as const;
const brandIcons={wikipedia,openstreetmap,xiaohongshu,obsidian,cursor,opencode,ffmpeg,pandoc};
export function SourceMark({source,size=18}:{source:WebSource;size?:number}) {
  const brand=sourceBrand(source.host);
  const [failed,reject]=useState<string>();
  if(brand&&brand!==failed)return <span aria-hidden className="qd-web-mark" data-site={brand}
    style={{width:size,height:size}}><img alt="" src={brandIcons[brand]} width={size} height={size}
      referrerPolicy="no-referrer" onError={()=>reject(brand)}/></span>;
  return <span aria-hidden className="qd-web-mark" data-tint={tints[hash(source.host)%tints.length]}
    style={{width:size,height:size}}>{source.host[0]?.toUpperCase()}</span>;
}

function useHoverIntent(enterDelay: number) {
  const [active, setActive] = useState(false);
  const timer = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const set = (next: boolean, delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setActive(next), delay);
  };

  // touch has no hover, so a tap never leaves anything stuck open
  const hover = {
    onPointerEnter: (event: ReactPointerEvent) =>
      event.pointerType === "mouse" && set(true, enterDelay),
    onPointerLeave: () => set(false, LEAVE_DELAY),
  };

  return { active, set, hover };
}

export type SearchMark={id:string;icon:ReactNode};
export function WebSearchStack({
  marks,
  reduced,
  size = 20,
}: {
  marks: SearchMark[];
  reduced: boolean;
  size?: number;
}) {
  // only the icons themselves spread on hover, not the pill or card around them
  const { active: spread, hover } = useHoverIntent(SPREAD_DELAY);
  const shown = marks.slice(0, STACK);
  // the 2px plate around each icon counts in the layout, so the overlap makes room for it
  const overlap = Math.round(size * 0.3) + 4;
  // icons slide on transforms, which move in subpixels, and one padding change makes room for them
  const shift = spread ? overlap - 2 : 0;

  return (
    <motion.span
      data-slot="web-search-stack"
      {...hover}
      className="qd-web-stack"
      initial={false}
      animate={{ paddingRight: shift * Math.max(0, shown.length - 1) }}
      transition={reduced ? INSTANT : SPREAD}
    >
      <AnimatePresence initial={false}>
        {shown.map((source, i) => (
          <motion.span
            key={source.id}
            // the separator is a plate in the surface color, so the icon's soft edge blends into it instead of leaving a seam
            className="qd-web-plate"
            style={{ zIndex: STACK - i, marginLeft: i === 0 ? 0 : -overlap }}
            initial={{ scale: 0, opacity: 0, x: shift * i }}
            animate={{ scale: 1, opacity: 1, x: shift * i }}
            exit={{ scale: 0, opacity: 0 }}
            transition={reduced ? INSTANT : { default: POP, x: SPREAD }}
          >
            {source.icon}
          </motion.span>
        ))}
      </AnimatePresence>
    </motion.span>
  );
}

const siteMarks=(sources:WebSource[],size:number)=>sources.slice(0,STACK).map(source=>({
  id:source.id,icon:<SourceMark source={source} size={size}/>,
}));

function GlobeTile({
  searching,
  progress,
  reduced,
}: {
  searching: boolean;
  progress: number;
  reduced: boolean;
}) {
  const fill = useMotionValue(searching ? 0 : 1);

  useEffect(() => {
    const target = searching ? progress : 1;
    if (reduced) {
      fill.jump(target);
      return;
    }
    let mounted = true;
    let creep: AnimationPlaybackControls | undefined;
    const settle = animate(fill, target, RING);
    // between results the ring keeps edging toward the next step, so it never looks stuck
    if (searching) {
      settle.then(() => {
        if (!mounted) return;
        creep = animate(fill, target + (1 - target) * CREEP, {
          duration: CREEP_SECONDS,
          ease: "easeOut",
        });
      });
    }
    return () => {
      mounted = false;
      settle.stop();
      creep?.stop();
    };
  }, [searching, progress, reduced, fill]);

  return (
    <span className="qd-web-globe">
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        width={15}
        height={15}
        {...STROKE}
        strokeWidth={2}
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
      </svg>
      <motion.svg
        aria-hidden
        viewBox="0 0 28 28"
        className="qd-web-ring"
        initial={false}
        animate={{ opacity: searching ? 1 : 0 }}
        // a finished search holds the full ring for a beat before it fades
        transition={
          reduced
            ? INSTANT
            : { duration: 0.3, delay: searching ? 0 : RING_HOLD }
        }
      >
        <circle {...RING_CIRCLE} opacity={.12} />
        <motion.circle {...RING_CIRCLE} style={{ pathLength: fill }} />
      </motion.svg>
    </span>
  );
}

function SourceCard({source,index,reduced}:{source:WebSource;index:number;reduced:boolean}) {
  const {active,set,hover}=useHoverIntent(PREVIEW_DELAY);
  const {pathname}=new URL(source.url);
  // Keep the card footprint constant. Never display the query string or hash.
  const preview=active && pathname!=='/';
  return <a data-slot="web-search-source" className="qd-web-card" href={source.url} target="_blank" rel="noopener noreferrer"
    title={source.title+' · '+source.host} aria-label={source.title} aria-description={source.host+' · 打开原网页'} {...hover}
    onFocus={e=>{if(e.currentTarget.matches(':focus-visible'))set(true,0)}} onBlur={()=>set(false,0)}
    onKeyDown={e=>{if(e.key==='Escape')set(false,0)}}>
    <span className="qd-web-title">{source.title}</span>
    <span className="qd-web-site"><SourceMark source={source} size={18}/>
      <span className="qd-web-host">
        <AnimatePresence initial={false}>
          <motion.span key={preview?'path':'host'} variants={swapVariants} initial="enter" animate="center" exit="exit"
            transition={reduced?INSTANT:SWAP}>{preview?pathname:source.host}</motion.span>
        </AnimatePresence>
      </span>
      <span aria-hidden>{index}</span>
    </span>
  </a>;
}

const empty:SourceRow[]=[];
type Props = {startedAt?:string;rows?:readonly SourceRow[]; searching?:boolean; label?:string; defaultOpen?:boolean;
  marks?:SearchMark[];activity?:ReactNode;renderSources?:(sources:WebSource[])=>ReactNode};
export function WebSearch({startedAt,rows=empty,searching=false,label,defaultOpen=false,marks,activity,renderSources}:Props) {
  const sources = useMemo(()=>webSources(rows),[rows]);
  const reduced = useReducedEffects();
  const [manual, toggle] = useState<boolean>();
  const open = manual ?? defaultOpen;
  const [expanded, expand] = useState(false);
  const list = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const count = sources.length;
  if (!searching && !count) return null;
  // The ring is decorative. It never reports an estimated percentage.
  const completed=marks?.length||count;
  const ring = completed === 0 ? START : Math.min(.95, 1 - (1 - STEP) ** completed);
  const text = label || (searching ? '正在查找资料' : count + ' 个来源');
  const overflow = !expanded && count > COLUMNS;
  const shown = overflow ? sources.slice(0, COLUMNS - 1) : sources;
  const skeletons = searching && !overflow && !activity ? Math.max(0, COLUMNS - count) : 0;
  const icons=marks?.length?marks:siteMarks(sources,17);
  const stagger = (index:number):Transition => reduced ? INSTANT : {
    ...CARD, delay: Math.min(5, Math.max(0,index - (expanded ? COLUMNS - 1 : 0))) * STAGGER,
  };
  return <div data-slot="web-search" data-status={searching?'searching':'done'} className="qd-web">
    <button type="button" ref={trigger} data-slot="web-search-trigger" className="qd-web-summary" aria-controls={open?list:undefined} aria-expanded={open}
      onClick={()=>{toggle(!open);if(open)expand(false)}}>
      <GlobeTile searching={searching} progress={ring} reduced={reduced}/>
      <span className="qd-web-label" role="status" aria-atomic="true">
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span key={text} variants={swapVariants} initial="enter" animate="center" exit="exit"
            transition={reduced?INSTANT:SWAP}>{searching?<Shimmer reduced={reduced}>{text}</Shimmer>:text}</motion.span>
        </AnimatePresence>
      </span>
      {!!icons.length && !(open&&activity) && <WebSearchStack marks={icons} size={17} reduced={reduced}/>}
      {searching && !!count && !activity && <span className="qd-web-count">{count}</span>}
      {searching && startedAt && Number.isFinite(Date.parse(startedAt)) && <ElapsedTime start={Date.parse(startedAt)}/>}
      <motion.span className="qd-web-fold" initial={false} animate={{rotate:open?180:0}} transition={reduced?INSTANT:SWAP}>
        <Icon name="chevron-down" size={13}/>
      </motion.span>
    </button>
    <AnimatePresence initial={false}>
      {open && <motion.div key="cards" className="qd-web-reveal" id={list} onKeyDown={event=>{
        if (event.key==='Escape' && renderSources) {
          event.preventDefault();
          event.stopPropagation();
          toggle(false);
          trigger.current?.focus({preventScroll:true});
        }
      }}
        initial={{height:0,opacity:0}} animate={{height:'auto',opacity:1}} exit={{height:0,opacity:0}}
        transition={reduced?INSTANT:OPEN}>
        {activity}
        {renderSources ? renderSources(sources) : (!!count||!!skeletons)&&<ul className="qd-web-list" aria-label="网页来源">
          <AnimatePresence>
            {shown.map((source,index)=><motion.li key={source.id} variants={cardVariants}
              initial="enter" animate="center" exit="exit" transition={stagger(index)}>
              <SourceCard source={source} index={index+1} reduced={reduced}/>
            </motion.li>)}
          </AnimatePresence>
          {overflow && <motion.li variants={cardVariants} initial="enter" animate="center" transition={stagger(COLUMNS-1)}>
            <button type="button" className="qd-web-more" onClick={event=>{
              const list=event.currentTarget.closest('ul');
              const keyboard=event.detail===0;
              expand(true);
              if(keyboard) requestAnimationFrame(()=>list?.querySelectorAll('a')[shown.length]?.focus());
            }}>
              <WebSearchStack marks={siteMarks(sources.slice(COLUMNS-1),16)} reduced={reduced} size={16}/>另有 {count-shown.length} 个来源
            </button>
          </motion.li>}
          {Array.from({length:skeletons},(_,i)=><motion.li data-slot="web-search-skeleton" aria-hidden className="qd-web-loading" key={'wait'+i}
            animate={reduced?undefined:{opacity:[.45,1,.45]}} transition={{duration:1.6,delay:i*.12,repeat:1}}>
            <span/><span/><span/>
          </motion.li>)}
        </ul>}
      </motion.div>}
    </AnimatePresence>
  </div>;
}
