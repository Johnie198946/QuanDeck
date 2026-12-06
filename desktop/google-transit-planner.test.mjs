import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createTransitPlanner, transitPlannerUrl } from './app/google-transit-planner.mjs';

const route = { from: { label: '京都站', placeId: 'station' }, to: { label: '贵船神社', lat: 35.12, lon: 135.76 } };
test('planner opens official transit directions for the exact saved places', () => {
  const url = new URL(transitPlannerUrl(route));
  assert.equal(url.origin, 'https://www.google.com');
  assert.equal(url.pathname, '/maps/dir/');
  assert.equal(url.searchParams.get('travelmode'), 'transit');
  assert.equal(url.searchParams.get('origin_place_id'), 'station');
  assert.equal(url.searchParams.get('destination'), '35.12,135.76');
  assert.throws(() => transitPlannerUrl({ from: route.from }));
});

test('reopening the same route focuses its window and preserves its selected service', async () => {
  const loads = [];
  class Planner extends EventEmitter {
    constructor() {
      super();
      this.webContents = Object.assign(new EventEmitter(), {
        session: { setPermissionRequestHandler() {} }, setWindowOpenHandler() {},
      });
    }
    isDestroyed() { return false; }
    async loadURL(target) { loads.push(target); }
    focus() {}
    close() { this.emit('closed'); }
  }
  const open = createTransitPlanner(Planner);
  const parent = { getSize: () => [1280, 800] };
  await Promise.all([open(parent, route), open(parent, route)]);
  assert.equal(loads.length, 1);
  await open(parent, { from: route.to, to: route.from });
  assert.equal(loads.length, 2);
});

test('walking and other saved travel modes reach Google with the original places, without a Maps credential', () => {
  for (const mode of ['walking','driving','bicycling']) {
    const url = new URL(transitPlannerUrl({...route,mode,to:{label:'京都友都八喜',lat:34.99,lon:135.76,address:'京都市'}}));
    assert.equal(url.searchParams.get('travelmode'),mode);
    assert.equal(url.searchParams.get('origin_place_id'),'station');
    assert.equal(url.searchParams.get('destination'),'34.99,135.76');
    assert.equal(url.searchParams.has('key'),false);
  }
  assert.throws(()=>transitPlannerUrl({...route,mode:'arbitrary'}));
});
