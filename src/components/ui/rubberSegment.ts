// Two-edge travel inspired by React Bits Rubber Segment. Work in track space:
// the thumb may be a vertical selector, a tab underline, or a filled capsule.
export type SegmentBox = {x: number; y: number; width: number; height: number};
export type SegmentStop = {box: SegmentBox; ms: number; ease?: string};
const ease = 'cubic-bezier(.23,1,.32,1)';
const land = 'cubic-bezier(.17,.9,.27,1)';

export function rubberStops(from: SegmentBox, to: SegmentBox, jump: number, flick = false): SegmentStop[] {
  const dx = to.x + to.width / 2 - from.x - from.width / 2;
  const dy = to.y + to.height / 2 - from.y - from.height / 2;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const distance = horizontal ? dx : dy;
  const cross = horizontal ? dy : dx;
  const crossExtent = horizontal ? to.height : to.width;
  // Wrapped rows should never cover unrelated controls on adjacent lines.
  if (Math.abs(cross) > Math.min(6, crossExtent / 2) || Math.abs(distance) < 2) {
    return [{box:from,ms:0,ease}, {box:to,ms:240}];
  }
  const axis = horizontal ? 'x' : 'y';
  const size = horizontal ? 'width' : 'height';
  const start = to[axis], end = start + to[size];
  const stretch = 1 / Math.sqrt(Math.max(1, Math.abs(jump)));
  const box = (a:number, b:number): SegmentBox => ({...to,[axis]:a,[size]:b-a});
  const lead = box(start + Math.min(0,from[axis]-start)*stretch, end + Math.max(0,from[axis]+from[size]-end)*stretch);
  const squeeze = Math.min(3, to[size] * .1, Math.abs(distance) / 6);
  const compressed = distance > 0 ? box(start+squeeze,end) : box(start,end-squeeze);
  // At the 105 ms handoff the 190 ms ease-out has covered ~98% of its travel.
  const catchUp = (key: keyof SegmentBox) => from[key] + (lead[key]-from[key]) * .98;
  const handoff = {x:catchUp('x'),y:catchUp('y'),width:catchUp('width'),height:catchUp('height')};
  if (jump === 0 || flick) {
    return [{box:from,ms:0,ease:flick?'cubic-bezier(.14,.87,.2,1.09)':land},
      {box:compressed,ms:flick?330:240,ease}, {box:to,ms:flick?490:400}];
  }
  return [
    {box:from,ms:0,ease:'cubic-bezier(.23,.62,.38,.97)'},
    {box:handoff,ms:105,ease:land},
    {box:compressed,ms:405,ease},
    {box:to,ms:565},
  ];
}

export function rubberDrag(origin:SegmentBox, dx:number, min:number, max:number, reduced:boolean):SegmentBox {
  const x = Math.max(min,Math.min(origin.x+dx,max-origin.width));
  const excess = Math.abs(origin.x+dx-x);
  const shrink = reduced ? 0 : Math.min(origin.width*.6, origin.width*excess/(origin.width/.55+excess));
  return {...origin, x: x+(origin.x+dx>x?shrink:0), width:origin.width-shrink};
}

export function rubberDestination(centers:number[], current:number, x:number, speed:number) {
  const v = Math.max(-2000,Math.min(2000,speed));
  const flick = Math.abs(v)>110;
  const projected = x + (flick?v*.093:0);
  const nearest = centers.reduce((best,c,i) => Math.abs(c-projected)<Math.abs(centers[best]-projected)?i:best,current);
  if (flick && nearest===current) {
    const direction = Math.sign(v);
    return centers.reduce((best,c,i)=>{
      const d = c-centers[current];
      return d*direction>0 && (best===current||Math.abs(d)<Math.abs(centers[best]-centers[current]))?i:best;
    },current);
  }
  return nearest;
}
