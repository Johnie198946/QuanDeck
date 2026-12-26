import assert from 'node:assert/strict';
import {formatElapsed,latticeCycles,latticeDelays,period} from '../src/components/ui/ai/latticeTiming';
import {rubberDestination,rubberDrag,rubberStops} from '../src/components/ui/rubberSegment';
import {readingIndex,sailingPeriod,sailX} from '../src/components/ui/sailingPath';

// A long-running turn restored in another pane keeps both its clock and phase.
const start=Date.parse('2025-01-01T11:00:00Z');
assert.equal(formatElapsed(start,start+15999),'0:15');
assert.equal(formatElapsed(start,start+605000),'10:05');
assert.equal(formatElapsed(start,0),'0:00');
assert.equal(formatElapsed(NaN,start),'');
const steps=latticeDelays(start,start);
assert.equal(latticeCycles(start,start),6);
assert.equal(latticeCycles(start,start+2*period+90),4);
assert.equal(latticeCycles(start,start+60000),0);
assert.equal(latticeCycles(NaN,start),0);
assert.equal(steps[4],null);
assert.deepEqual([0,1,2,5,8,7,6,3].map(i=>steps[i]),[-864,-756,-648,-540,-432,-324,-216,-108]);
assert.deepEqual(latticeDelays(start,start+65),latticeDelays(start,start+65+period*100));
assert.notDeepEqual(steps,latticeDelays(start,start+108));

const a={x:3,y:3,width:58,height:28}, b={x:63,y:3,width:77,height:28};
const right=rubberStops(a,b,1);
const left=rubberStops(b,a,-1);
for(const stops of [left,right]){
  assert.equal(stops[1].ms,105);
  assert.ok(stops[1].box.width>130); // leading edge first
  assert.equal(stops[2].box.width,stops[3].box.width-3);
  assert.ok(stops.every(({box})=>box.y===3&&box.height===28));
}
assert.deepEqual(right[3].box,b);
assert.deepEqual(left[3].box,a);
assert.equal(left[1].box.x+left[1].box.width,140);
assert.equal(right[1].box.x,3);
assert.ok(rubberStops(a,b,4)[1].box.width<right[1].box.width);
assert.equal(rubberStops(a,{...a,x:40,y:37},2).length,2);
assert.equal(rubberStops(a,{...b,x:3,y:37,width:58},1)[1].box.width,58);
assert.equal(rubberStops({...a,height:2},{...b,height:2},1)[1].box.height,2);
assert.deepEqual(rubberStops(right[1].box,a,-1)[0].box,right[1].box);
assert.deepEqual(rubberStops(right[1].box,a,-1).at(-1)?.box,a);
assert.deepEqual(rubberDrag(a,-23,3,140,true),a);
const overflow=rubberDrag(a,130,3,140,false);
assert.ok(overflow.width>0&&overflow.width<58);
assert.equal(overflow.x+overflow.width,140);
assert.equal(rubberDestination([22,65,140],0,66,0),1);
assert.equal(rubberDestination([22,65,140],0,22,155),1);
assert.equal(rubberDestination([140,65,22],0,140,-155),1);
assert.equal(rubberDestination([22,65,140],2,140,900),2);
assert.equal(rubberDestination([22,65,140],0,22,-900),0);

// Track positions, including duplicate titles and the short final section.
assert.equal(readingIndex([],0,0),-1);
assert.equal(readingIndex([40,400,620],0,530),0);
assert.equal(readingIndex([40,400,620],399.5,530),1);
assert.equal(readingIndex([40,400,620],529,530),2);
assert.equal(readingIndex([40,400,620],0,0),0);
assert.equal(sailX(0),15);
assert.equal(sailX(sailingPeriod/2),25);
for(let i=0;i<1500;i+=3){
  assert.ok(sailX(i)>=15&&sailX(i)<=25);
  assert.equal(sailX(i),sailX(i+sailingPeriod));
}
