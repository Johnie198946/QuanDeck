import symbols from '../../../desktop/app/travel-symbols.json';
import { airplanePath,motorcyclePath,transportShapes } from '../../data/maps/transportShapes';
import { createElement,type ReactNode } from "react";

export type IconName =
  | "onsen" | "landmark" | "temple" | "shrine" | "park" | "mountain" | "coast" | "camera" | "bar" | "bus" | "ferry" | "flag"
  | "bookmark"
  | "add-square"
  | "calendar-plus"
  | "document"
  | "grid"
  | "kanban"
  | "gantt"
  | "diagonal-arrow"
  | "home"
  | "bulb"
  | "bell"
  | "map"
  | "map-pin"
  | "map-pin-plus"
  | "marquee"
  | "copy"
  | "expand"
  | "contract"
  | "trash"
  | "plane"
  | "airplane" | "driving" | "cycling" | "motorcycle" | "walking"
  | "shopping-bag"
  | "fork-knife"
  | "bed"
  | "coffee"
  | "train"
  | "chevron-down"
  | "chevron-right"
  | "chevron-left"
  | "arrow-right"
  | "external"
  | "grip"
  | "plus"
  | "search"
  | "calendar"
  | "check-square"
  | "folder"
  | "user"
  | "box"
  | "chart"
  | "ask-ai"
  | "message"
  | "message-question"
  | "clock"
  | "close"
  | "check"
  | "star"
  | "pin"
  | "thumb-up"
  | "thumb-down"
  | "refresh"
  | "merge"
  | "enter"
  | "pencil"
  | "list-bullets"
  | "list-numbers"
  | "table"
  | "picture"
  | "attachment"
  | "rule"
  | "paintbrush"
  | "alert"
  | "flask"
  | "undo"
  | "dot"
  | "sliders"
  | "play"
  | "pause"
  | "reply"
  | "lock"
  | "send"
  | "inbox"
  | "x-circle"
  | "check-circle"
  | "help-circle"
  | "link";

export const airplaneGlyph = <g transform="rotate(38 12 12)">
    <path strokeWidth="1.65" d={airplanePath}/>
  </g>;

const transportGlyph=(name:'driving'|'walking'|'cycling')=>
  transportShapes[name].map(({tag,attrs},i)=>createElement(tag,{...attrs,key:i}));
const PATHS: Record<IconName, ReactNode> = {
  walking: transportGlyph('walking'),
  cycling: transportGlyph('cycling'),
  motorcycle: <path d={motorcyclePath}/>,
  driving: transportGlyph('driving'),
  onsen: <path d={symbols.onsen}/>,
  landmark: <path d={symbols.landmark}/>,
  temple: <path d={symbols.temple}/>,
  shrine: <path d={symbols.shrine}/>,
  park: <path d={symbols.park}/>,
  mountain: <path d={symbols.mountain}/>,
  coast: <path d={symbols.coast}/>,
  camera: <path d={symbols.camera}/>,
  bar: <path d={symbols.bar}/>,
  bus: <path d={symbols.bus}/>,
  ferry: <path d={symbols.ferry}/>,
  flag: <path d={symbols.flag}/>,
  "shopping-bag": <path d={symbols["shopping-bag"]}/>,
  "fork-knife": <path d={symbols["fork-knife"]}/>,
  bed: <path d={symbols["bed"]}/>,
  coffee: <path d={symbols["coffee"]}/>,
  train: <path d={symbols["train"]}/>,
  "map-pin": <path d={symbols["map-pin"]}/>,
  "map-pin-plus": <path d="M20 10c0 5.2-8 12-8 12s-8-6.8-8-12a8 8 0 1 1 16 0ZM9 10h6m-3-3v6"/>,
  map: <path d="M3 5l6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15" />,
  bookmark: <path d="M6 4h12v16l-6-4-6 4z" />,
  "thumb-up": <path d="M7 10v10H3V10Zm0 1 5-8c2.4 0 3 1.1 2.5 3.1l-.8 3.4H20a1.5 1.5 0 0 1 1.5 1.8l-1.3 6.9A2 2 0 0 1 18.2 20H10L7 19"/>,
  "thumb-down": <path transform="rotate(180 12 12)" d="M7 10v10H3V10Zm0 1 5-8c2.4 0 3 1.1 2.5 3.1l-.8 3.4H20a1.5 1.5 0 0 1 1.5 1.8l-1.3 6.9A2 2 0 0 1 18.2 20H10L7 19"/>,
  "ask-ai": <><path d="M14 4H6a3 3 0 0 0-3 3v7a3 3 0 0 0 3 3h1v4l5-4h4a3 3 0 0 0 3-3v-2"/><path d="m18 2 1.1 3.1L22 6.3l-2.9 1.1L18 10.5l-1.1-3.1L14 6.3l2.9-1.2Z"/></>,
  "list-bullets": <><path d="M9 5h12M9 12h12M9 19h12"/>{[5,12,19].map(y => <circle key={y} cx="3.5" cy={y} r="1.5" fill="currentColor" stroke="none"/>)}</>,
  "list-numbers": <><path d="M10 6h11M10 17h11"/><path strokeWidth="1.5" d="m2.7 4.5 1.8-1V9m-1.7 0h3.3m-3.5 6a1.75 1.75 0 1 1 3.2 1c-.6.9-2.1 1.8-3.2 3.5h3.8"/></>,
  table: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/></>,
  picture: <><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 18 5-5 3 3 4-6 5 7"/></>,
  attachment: <path d="m9 13 6-6a2.2 2.2 0 0 1 3 3l-8 8a4.2 4.2 0 0 1-6-6l8-8a5.7 5.7 0 0 1 8 8l-8 8" />,
  rule: <path d="M3 12h18"/>,
  paintbrush: <><rect x="3" y="3.5" width="14" height="6" rx="1.5"/><path d="M17 6.5h2.5v6L11 14v2"/><rect x="9" y="16" width="4" height="6" rx="1.5"/></>,
  "add-square": <path d="M4 4h16v16H4zM7.5 12h9M12 7.5v9" />,
  "calendar-plus": <path d="M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18M12 13v5m-2.5-2.5h5" />,
  "document": <path d="M5 21V3h10l4 4v14H5zm9-18v6h5M8 13h8M8 17h6" />,
  kanban: <path d="M4 3.5h16A1.5 1.5 0 0 1 21.5 5v14a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 19V5A1.5 1.5 0 0 1 4 3.5ZM7 8v7m5-7v4m5-4v9" />,
  gantt: <path d="M3 3.5v17h18M6.5 6h6m-3 5h7m-2.5 5h6" />,
  grid: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
  "diagonal-arrow": <path d="M6 18 18 6M7 6h11v11" />,
  home: <path d="M3 11L12 3L21 11M5 9.5V20H10V14.5H14V20H19V9.5" />,
  bulb: <><path d="M9 18h6m-5 3h4M8.5 15.5C8.5 13.8 6 12.4 6 9.3a6 6 0 1 1 12 0c0 3.1-2.5 4.5-2.5 6.2Z"/></>,
  bell: <><path d="M5 17h14l-2-3v-4a5 5 0 0 0-10 0v4Zm5 3a2 2 0 0 0 4 0"/></>,
  trash: <><path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6" /></>,
  marquee: <rect x="3" y="4" width="18" height="16" rx="2" strokeDasharray="4 3"/>,
  copy: <><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></>,
  expand: <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />,
  contract: <path d="M3 8h5V3m8 0v5h5M8 21v-5H3m13 5v-5h5" />,
  pause: <><path d="M8 5v14"/><path d="M16 5v14"/></>,
  play: <path d="M8 5.5v13l10-6.5Z" />,
  reply: (
    <>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5A5.5 5.5 0 0 1 20 14.5V20" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  send: <path d="m5 11 7-7 7 7M12 4v16" />,
  inbox: (
    <>
      <path d="M4 13h4l1.5 3h5L16 13h4" />
      <path d="M5.5 5h13L20 13v6H4v-6Z" />
    </>
  ),
  "x-circle": (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m9 9 6 6M15 9l-6 6" />
    </>
  ),
  "check-circle": (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.5 12.2 2.4 2.4 4.6-4.9" />
    </>
  ),
  "help-circle": (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.7 9.5a2.4 2.4 0 0 1 4.6.9c0 1.6-2.3 2-2.3 3.3" />
      <path d="M12 16.6h.01" />
    </>
  ),
  link: (
    <>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </>
  ),
  airplane: airplaneGlyph,
  plane: <path d="M21 3 3.5 10a.75.75 0 0 0 .07 1.42L11 13l1.58 7.47a.75.75 0 0 0 1.42.06L21 3Zm0 0L11 13" />,
  "chevron-down": <path d="M6 9l6 6 6-6" />,
  "chevron-right": <path d="M9 6l6 6-6 6" />,
  "chevron-left": <path d="M15 6l-6 6 6 6" />,
  "arrow-right": (
    <>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </>
  ),
  external: (
    <>
      <path d="M7 17 17 7" />
      <path d="M8 7h9v9" />
    </>
  ),
  grip: (
    <>
      {[6, 12, 18].map((y) => (
        <g key={y}>
          <circle cx="9" cy={y} r="1.1" fill="currentColor" stroke="none" />
          <circle cx="15" cy={y} r="1.1" fill="currentColor" stroke="none" />
        </g>
      ))}
    </>
  ),
  plus: <path d="M5 12h14M12 5v14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </>
  ),
  calendar: <path d="M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M7.5 3v4m9-4v4M3 10h18" />,
  "check-square": <path d="M4.5 3.5h15a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1ZM7.5 12l3 3 6-6" />,
  folder: <path d="M3 6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm0 4h18" />,
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.8" />
      <path d="M4.5 20c.9-3.9 3.6-6 7.5-6s6.6 2.1 7.5 6" />
    </>
  ),
  box: (
    <>
      <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9Z" />
      <path d="m4 7.5 8 4.5 8-4.5M12 12v9" />
    </>
  ),
  chart: <path d="M4 3v17h17M8 16V9m5 7V5m5 11v-4" />,
  "message-question": <><path d="M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-7l-5 3v-3a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Z"/><path d="M10 9a2 2 0 1 1 3 1.7c-.7.4-1 .8-1 1.3m0 3h.01"/></>,
  message: (
    <path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 3v-3H5A1.5 1.5 0 0 1 3.5 16V7A1.5 1.5 0 0 1 5 5.5Z" />
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  close: (
    <>
      <path d="m6 6 12 12" />
      <path d="M18 6 6 18" />
    </>
  ),
  check: <path d="M5 12l4.5 4.5L19 7" />,
  star: <path d={symbols["star"]}/>,
  pin: (
    <>
      <path d="M9 4h6l-1 5 3 3v2H7v-2l3-3Z" />
      <path d="M12 14v6" />
    </>
  ),
  refresh: (
    <>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
      <path d="M19.5 4.5v4h-4" />
    </>
  ),
  merge: (
    <>
      <path d="M6 4v5a5 5 0 0 0 5 5h7" />
      <path d="m15 11 3 3-3 3" />
      <path d="M6 20v-4" />
    </>
  ),
  enter: <path d="M20 6v9H4m5-5-5 5 5 5" />,
  pencil: <path d="M4 16L15.8 4.2a2 2 0 0 1 2.8 0l1.2 1.2a2 2 0 0 1 0 2.8L8 20l-5 1zM13.5 6.5l4 4M4 16l4 4" />,
  alert: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5v5.5" />
      <circle cx="12" cy="16.3" r=".9" fill="currentColor" stroke="none" />
    </>
  ),
  flask: (
    <>
      <path d="M9.5 3.5h5M10.5 3.5v6L5 19a1.5 1.5 0 0 0 1.3 2.2h11.4A1.5 1.5 0 0 0 19 19l-5.5-9.5v-6" />
      <path d="M7.5 15h9" />
    </>
  ),
  undo: (
    <>
      <path d="M9 7 5 11l4 4" />
      <path d="M5 11h9.5a4.5 4.5 0 0 1 0 9H12" />
    </>
  ),
  dot: <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />,
  sliders: (
    <>
      <path d="M5 7h9M18 7h1M5 17h3M12 17h7" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </>
  ),
};

export function Icon({
  name,
  size = 18,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-qd-close-glyph={name === 'close' || undefined}
      className={className}
    >
      {PATHS[name]}
    </svg>
  );
}
