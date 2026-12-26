import assert from 'node:assert/strict';
import { elapsedClock, visibleClock } from '../src/components/ui/visibleClock';

const alarms = new Map<number, { fire: () => void; delay: number }>();
let sequence = 0, now = 120_300;
const originalNow = Date.now;
let focused = true;
const page = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => focused });
const win = Object.assign(new EventTarget(), {
  setTimeout(fire: () => void, delay: number) {
    alarms.set(++sequence, { fire, delay });
    return sequence;
  },
  clearTimeout(id: number) { alarms.delete(id); },
});
function only() {
  assert.equal(alarms.size, 1);
  return [...alarms.values()][0];
}
try {
  Date.now = () => now;
  Object.assign(globalThis, { document: page, window: win });
  const everyMinute = visibleClock(60_000);
  let first = 0, second = 0;
  const a = everyMinute(() => first++);
  const b = everyMinute(() => second++);
  assert.equal(only().delay, 59_700);
  now += 59_740;
  only().fire();
  assert.equal(only().delay, 59_960, 'a late callback does not introduce drift');
  assert.equal(second, 1);
  page.hidden = true;
  page.dispatchEvent(new Event('visibilitychange'));
  win.dispatchEvent(new Event('focus'));
  assert.equal(alarms.size, 0);
  a();
  now += 86_400_000;
  page.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
  assert.equal(second, 2, 'restore once, without replaying missed ticks');
  assert.equal(first, 2);
  b();
  win.dispatchEvent(new Event('focus'));
  assert.equal(alarms.size, 0);

  let ticks = 0;
  const elapsed = elapsedClock(now - 17_235)(() => ticks++);
  const samePhase = elapsedClock(now - 8_235)(() => {});
  assert.equal(only().delay, 765);
  focused = false;
  win.dispatchEvent(new Event('blur'));
  assert.equal(only().delay, 4765, 'a visible inactive window refreshes every fifth second');
  focused = true;
  win.dispatchEvent(new Event('focus'));
  assert.equal(ticks, 3, 'focus synchronizes immediately');
  assert.equal(only().delay, 765);
  const other = elapsedClock(now - 8_345)(() => {});
  assert.equal(alarms.size, 2);
  other();
  elapsed();
  assert.equal(only().delay, 765);
  samePhase();
  win.dispatchEvent(new Event('blur'));
  win.dispatchEvent(new Event('focus'));
  assert.equal(alarms.size, 0);
  const until = now + 250;
  const due = visibleClock(60_000, 0, time => time < until ? until : Infinity)(() => {});
  assert.equal(only().delay, 250);
  now = until;
  only().fire();
  assert(only().delay > 1000, 'expired snooze never spins');
  due();
  assert.equal(alarms.size, 0);
} finally {
  Date.now = originalNow;
  Reflect.deleteProperty(globalThis, 'window');
  Reflect.deleteProperty(globalThis, 'document');
}
console.log('Visible clocks passed · sharing, visibility, elapsed time and deadlines');
