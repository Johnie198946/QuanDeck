import test from 'node:test';
import assert from 'node:assert/strict';
import {boundSelectionToolbar, selectionToolbarState} from './app/selection-toolbar.mjs';

test('external toolbar waits for a stable released selection and resists stale clicks', () => {
  let scheduled;
  let overToolbar = false;
  const events = [];
  const toolbar = selectionToolbarState({
    show:selection => events.push(selection),
    hide:() => events.push('hide'),
    pointingAtToolbar:() => overToolbar,
    schedule:(fn, ms) => { assert.equal(ms,500); scheduled = fn; return fn; },
    cancel:() => { scheduled = undefined; },
  });
  toolbar.update({id:'dragging',down:true,x:100});
  assert.equal(scheduled,undefined);
  toolbar.update({id:'first',down:false,x:100});
  assert.equal(toolbar.collect(),false);
  toolbar.update({id:'second',down:false,x:200});
  toolbar.update({id:'second',down:false,x:210});
  assert.equal(events.length,0);
  scheduled();
  assert.deepEqual(events,[{id:'second',x:210}]);
  overToolbar = true;
  toolbar.update({id:'second',down:true,x:210});
  assert.equal(toolbar.collect(),true);
  assert.equal(toolbar.collect(),false);
  toolbar.update({id:'second',down:false,x:210});
  assert.equal(scheduled,undefined);
  toolbar.update({down:false});
  toolbar.update({id:'second',down:false,x:210});
  assert.equal(typeof scheduled,'function');
  toolbar.reset();
  assert.equal(scheduled,undefined);
});

test('toolbar stays inside the source display and moves under selections near its top edge', () => {
  const area = {x:-1920,y:20,width:1920,height:1080};
  assert.deepEqual(boundSelectionToolbar({x:-1918,y:21,bottom:42},area),{x:-1920,y:46,width:156,height:56});
  assert.deepEqual(boundSelectionToolbar({x:-1,y:310,bottom:340},area),{x:-156,y:254,width:156,height:56});
});
