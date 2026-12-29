import assert from 'node:assert/strict';
import {toastPlacement} from '../src/components/ui/toastPlacement';

const box = (top:number, bottom:number, left=16, right=752) => ({top, bottom, left, right});

// The actual single-column project layout at 768 × 600. A longer draft grows
// up without moving the original bottom-right receipt's coordinate system.
const created = box(536,584,603);
assert.deepEqual(toastPlacement(created,[box(460,574)],600),{shift:-136,room:48});
assert.deepEqual(toastPlacement(created,[box(388,574)],600),{shift:-208,room:48});

// A split panel next to the composer and a hidden composer leave the corner free.
assert.deepEqual(toastPlacement(created,[box(460,574,16,500),box(510,510)],600),{shift:0,room:48});
assert.deepEqual(toastPlacement(created,[],600),{shift:0,room:48});

// Top capture, overlapping editors, limited height, and fixed bottom navigation.
assert.deepEqual(toastPlacement(box(255,305),[box(80,300)],600),{shift:57,room:50});
assert.deepEqual(toastPlacement(box(230,280),[box(400,600),box(10,250),box(50,210)],600),{shift:32,room:50});
assert.deepEqual(toastPlacement(box(302,480),[box(87,416)],507),{shift:15,room:67});
assert.deepEqual(toastPlacement(box(540,588),[box(0,600)],600),{shift:0,room:0});

for (const height of [405,480,560,600,768,900]) {
  for (const size of [38,48,100,174,340]) {
    for (const top of [-40,60,110,320,height-150,height+10]) {
      const input=box(top,top+125);
      const stack=box(height-16-size,height-16);
      const {shift,room}=toastPlacement(stack,[input],height);
      const bottom=stack.bottom+shift;
      assert(room>0 && room<=size);
      assert(bottom<=height-12 && bottom-room>=12);
      assert(bottom<=input.top-12 || bottom-room>=input.bottom+12);
    }
  }
}
console.log('PASS toast position, stacking, growing drafts, split view and navigation');
