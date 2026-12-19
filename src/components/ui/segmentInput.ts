import {rubberDestination, rubberDrag, type SegmentBox} from './rubberSegment';

type Gesture = {
  pointer: number;
  origin: SegmentBox;
  button: HTMLElement;
  choices: HTMLElement[];
  centers: number[];
  left: number;
  right: number;
  start: number;
  scale: number;
  samples: [number,number][];
  current?: SegmentBox;
};
type Hooks = {
  selected: () => HTMLElement | undefined;
  box: (button: HTMLElement) => SegmentBox;
  buttons: () => HTMLElement[];
  move: (box:SegmentBox) => void;
  settle: (flick:boolean) => void;
  reduced: () => boolean;
};

function enabled(item:HTMLElement) {
  return item.offsetWidth > 0 && !item.matches(':disabled,[aria-disabled=true],[hidden]');
}

// The view remains the selection owner. Even a flick finishes through its
// existing button handler, so guard conditions and pending edits still apply.
export function connectSegmentInput(track:HTMLElement, hooks:Hooks) {
  let drag: Gesture|undefined;
  let suppress: number|undefined;
  const events = new AbortController();
  const opts = {signal:events.signal};
  const onKey = (event:KeyboardEvent) => {
    if (!(event.target instanceof Element) || !track.contains(event.target) || event.defaultPrevented || event.isComposing || event.shiftKey || event.altKey || event.metaKey ||
        event.ctrlKey || !(event.target instanceof HTMLElement) || !event.target.matches('[role=tab],[role=radio]')) return;
    const buttons = hooks.buttons().filter(enabled);
    const at = buttons.indexOf(event.target);
    if (at<0) return;
    const vertical = track.getAttribute('aria-orientation')==='vertical' || getComputedStyle(track).flexDirection==='column';
    const reverse = !vertical && getComputedStyle(track).direction==='rtl';
    const prev = vertical ? 'ArrowUp' : reverse ? 'ArrowRight' : 'ArrowLeft';
    const next = vertical ? 'ArrowDown' : reverse ? 'ArrowLeft' : 'ArrowRight';
    const to = event.key==='Home'?0:event.key==='End'?buttons.length-1:event.key===prev?at-1:event.key===next?at+1:null;
    if (to===null) return;
    event.preventDefault();
    const button = buttons[(to+buttons.length)%buttons.length];
    button.focus();
    if (button!==hooks.selected()) button.click();
  };
  // Listen after React's delegated handler. Respect custom/manual activation.
  track.ownerDocument.addEventListener('keydown', onKey, opts);

  function down(e: PointerEvent) {
    if (!e.isPrimary || e.button!==0 || drag || e.defaultPrevented || track.dataset.qdSegmentDrag===undefined) return;
    suppress = undefined;
    const button = hooks.selected();
    if (!button || !(e.target instanceof Element) || !button.contains(e.target) || !enabled(button)) return;
    const choices = hooks.buttons().filter(enabled);
    if (choices.length<2) return;
    const boxes = choices.map(hooks.box);
    const origin = boxes[choices.indexOf(button)];
    if (boxes.some(b=>Math.abs(b.y-origin.y)>3)) return;
    const centers = boxes.map(b=>b.x+b.width/2);
    drag={pointer:e.pointerId, origin, button, choices, centers, left:Math.min(...boxes.map(b=>b.x)),
      right:Math.max(...boxes.map(b=>b.x+b.width)), start:e.clientX,
      scale:track.offsetWidth/track.getBoundingClientRect().width, samples:[[e.timeStamp,e.clientX]]};
    try { button.setPointerCapture(e.pointerId); } catch { drag=undefined; }
  }

  function move(e:PointerEvent) {
    if (!drag || e.pointerId!==drag.pointer) return;
    const dx = (e.clientX-drag.start)*drag.scale;
    if (!drag.current && Math.abs(dx)<4) return;
    if (hooks.selected()!==drag.button || !drag.button.isConnected) return release(e);
    drag.samples.push([e.timeStamp,e.clientX]);
    if (drag.samples.length>8) drag.samples.shift();
    drag.current=rubberDrag(drag.origin,dx,drag.left,drag.right,hooks.reduced());
    track.dataset.qdSegmentHeld='';
    hooks.move(drag.current);
  }

  function release(e:PointerEvent) {
    if (!drag || e.pointerId!==drag.pointer) return;
    const last=drag;
    drag=undefined;
    delete track.dataset.qdSegmentHeld;
    if (!last.current) return;
    suppress=e.pointerId;
    const commit = e.type==='pointerup' && hooks.selected()===last.button;
    const sample = last.samples.find(([time])=>e.timeStamp-time<=100);
    const speed = sample && e.timeStamp-sample[0]>=8 ? (e.clientX-sample[1])*last.scale*1000/(e.timeStamp-sample[0]) : 0;
    hooks.settle(commit && Math.abs(speed)>110);
    if (!commit) return;
    const index=rubberDestination(last.centers,last.choices.indexOf(last.button),last.current.x+last.current.width/2,speed);
    const target=last.choices[index];
    if (target!==last.button && target.isConnected && enabled(target)) {
      target.focus({preventScroll:true});
      target.click();
    }
  }

  track.addEventListener('pointerdown',down,opts);
  track.addEventListener('pointermove',move,opts);
  track.addEventListener('pointerup',release,opts);
  track.addEventListener('pointercancel',release,opts);
  track.addEventListener('lostpointercapture',release,opts);
  track.addEventListener('click',e=>{
    // A click synthesized after release would reselect the captured button.
    if (suppress===undefined || !e.detail || ('pointerId' in e && e.pointerId!==suppress)) return;
    suppress=undefined;
    e.preventDefault();
    e.stopPropagation();
  },{...opts,capture:true});
  return () => {
    events.abort();
    if (drag?.button.hasPointerCapture(drag.pointer)) drag.button.releasePointerCapture(drag.pointer);
    delete track.dataset.qdSegmentDrag;
    delete track.dataset.qdSegmentHeld;
  };
}
