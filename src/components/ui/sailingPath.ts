// The cubic segments have evenly spaced y controls, so y is also the
// curve parameter. The boat follows the same continuous path as the ink.
const half = 88;
export const sailingPeriod = half * 2;
export const sailingTrail = 'M 15 0 C 15 '+half/3+',25 '+half*2/3+',25 '+half+
  ' C 25 '+half*4/3+',15 '+half*5/3+',15 '+sailingPeriod;

export function sailX(y:number) {
  const phase = Math.abs(y) % sailingPeriod;
  const t = Math.min(phase, sailingPeriod-phase)/half;
  return 15+10*t*t*(3-2*t);
}

export function readingIndex(offsets:number[], position:number, max:number) {
  if (!offsets.length) return -1;
  if (position<=1) return 0;
  if (position>=max-2) return offsets.length-1;
  let start=0, end=offsets.length;
  while (start+1<end) {
    const middle=Math.floor((start+end)/2);
    if (offsets[middle]<=position+1) start=middle;
    else end=middle;
  }
  return start;
}
