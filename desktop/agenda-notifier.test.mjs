import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createAgendaNotifier, createRunNotices, reminderMessage } from './app/agenda-notifier.mjs';

test('no idle timer without reminders, writes and preference changes arm it again', () => {
  const timers = new Map();
  let allowed = true, stale = {old:{due:500,sent:100}};
  const scheduler = createAgendaNotifier({
    projectEntries: (notes, projects) => [...notes,...projects],
    readLedger: () => stale, writeLedger: value => { stale=value; },
    enabled: () => allowed, now: () => 100, zone: () => 'UTC', onError: assert.fail,
    evaluate: rows => ({entries:rows,ledger:{},alerts:[],changed:!!Object.keys(stale).length,
      nextAt: Math.min(...rows.filter(row=>!row.done).map(row=>row.at))}),
    timer: (fn, delay) => { timers.set(fn,delay); return fn; }, cancel: id => timers.delete(id),
  });
  scheduler.setProjects([]);
  assert.deepEqual(stale,{},'stale reminders were pruned before stopping');
  scheduler.setNotes([{key:'inactive',done:true,at:101}]);
  assert.equal(timers.size,0);
  scheduler.setProjects([{key:'next',at:500}]);
  assert.deepEqual([...timers.values()],[400]);
  allowed=false;
  scheduler.check();
  assert.equal(timers.size,0);
  allowed=true;
  scheduler.check();
  assert.deepEqual([...timers.values()],[400]);
  scheduler.setProjects([]);
  assert.equal(timers.size,0);
  scheduler.stop();
});

test('main scheduler shares the clock between windows, follows writes, resume and stop', () => {
  let value = {}, time = 2000, allowed = true, active = 0;
  const notices = [], timers = new Map(), writes = [];
  const scheduler = createAgendaNotifier({
    projectEntries: (notes, plans) => [...notes,...plans],
    readLedger: () => value, writeLedger(next) {value=next;writes.push(next);},
    evaluate(entries, ledger, now) {
      const next = Object.fromEntries(entries.filter(e=>!e.done && e.at<=now).map(e=>[e.key,e.at]));
      return { ledger:next, changed:JSON.stringify(ledger)!==JSON.stringify(next),
        alerts:entries.filter(e=>next[e.key] && !ledger[e.key]), nextAt:Math.min(...entries.filter(e=>!e.done && e.at>now).map(e=>e.at)) };
    },
    notify: alerts => notices.push(alerts.map(e=>e.key)),
    enabled:()=>allowed, onError: e=>{throw e;}, now:()=>time, zone:()=>'Asia/Shanghai',
    timer: (fn, delay)=>{ timers.set(++active,{fn,delay});return active; }, cancel: id=>timers.delete(id),
  });
  scheduler.setNotes([{key:'note',at:2200}]);
  assert.equal(timers.size,0);
  scheduler.setProjects([{key:'plan',at:2200}]);
  assert.equal(timers.get(active).delay,200);
  time=2200; timers.get(active).fn();
  assert.deepEqual(notices,[['note','plan']]);
  scheduler.check();assert.equal(timers.size,1);assert.equal(writes.length,1);
  scheduler.setNotes([]);assert.deepEqual(value,{plan:2200});
  allowed=false;scheduler.setProjects([{key:'next',at:4000}]);time=4100;
  scheduler.check();assert.equal(notices.length,1);
  allowed=true;scheduler.check();assert.deepEqual(notices.at(-1),['next']);
  scheduler.stop();scheduler.check();assert.equal(timers.size,0);
});
test('notification labels reflect actual remaining minutes and group simultaneous items', () => {
  const entry={title:'检查行程',source:'日记',at:3600000};
  const warning={entry,phase:'warning'};
  assert.match(reminderMessage([warning],0).title,/60 分钟/);
  assert.match(reminderMessage([warning],20*60000).title,/40 分钟/);
  assert.match(reminderMessage([{entry,phase:'due'}],entry.at).title,/到时间/);
  assert.match(reminderMessage([{entry,phase:'overdue'}],entry.at).title,/未完成/);
  assert.match(reminderMessage([{...warning,due:entry.at + 30*60000}],entry.at).title,/30 分钟/);
  assert.match(reminderMessage([warning,warning],0).title,/2 项/);
});

class Notice extends EventEmitter {
  shown = false;
  show() { this.shown = true; }
  close() { this.shown = false; this.emit('close'); }
}

test('withdraw shown reminders, coalesce deletion updates and prune while muted without losing catch-up', () => {
  let allowed = true, ledger = {}, clicks = 0;
  const shown = [], writes = [];
  const row = key => ({key,at:10,title:key,source:'fixture'});
  const scheduler = createAgendaNotifier({
    projectEntries:(notes,plans)=>[...notes,...plans],
    enabled:()=>allowed, readLedger:()=>ledger, writeLedger:next=>{ledger=next;writes.push(next);},
    now:()=>12, zone:()=>'UTC', timer:()=>0, cancel:()=>{}, onError:error=>{throw error;},
    evaluate(entries,last) {
      const live=entries.filter(entry=>!entry.done);
      const next=Object.fromEntries(live.map(entry=>[entry.key,{due:entry.at,sent:entry.at}]));
      return {ledger:next,changed:JSON.stringify(next)!==JSON.stringify(last),nextAt:Infinity,
        alerts:live.filter(entry=>!last[entry.key]).map(entry=>({entry,phase:'due'}))};
    },
    notify(alerts, time, silent) {
      const notice = new Notice();
      notice.on('click',()=>{ clicks++; }); notice.show();
      shown.push({notice, keys:alerts.map(a=>a.entry.key), silent});
      return notice;
    },
  });
  scheduler.setNotes([row('original')]);
  scheduler.setProjects([row('kept')]);
  assert.deepEqual(shown[0].keys,['original','kept']);
  const resume = scheduler.hold(), second = scheduler.hold();
  scheduler.setNotes([]);
  scheduler.setProjects([row('kept'),row('transient')]);
  scheduler.check(); resume(); resume();
  assert.equal(shown.length,1);
  scheduler.setProjects([row('kept')]); second();
  assert.equal(shown[0].notice.shown,false);
  shown[0].notice.emit('click');
  assert.equal(clicks,0);
  assert.equal(shown.length,2);
  assert.deepEqual(shown[1].keys,['kept']);
  assert(shown[1].silent);
  allowed=false;
  scheduler.setProjects([row('new')]);
  assert.deepEqual(ledger,{});
  assert(!shown[1].notice.shown);
  assert.equal(shown.length,2);
  scheduler.check();assert.equal(writes.length,3);
  allowed=true; scheduler.check();
  assert.deepEqual(shown[2].keys,['new']);
  assert.equal(shown[2].silent,false);
  shown[2].notice.emit('click');assert.equal(clicks,1);
  scheduler.setProjects([]);scheduler.check();
  assert.equal(shown.length,3);assert.deepEqual(ledger,{});
  scheduler.stop();
});

test('task, child and project notices close by exact identity and cannot reopen deleted work', () => {
  const snapshots = {p:{project:{id:'p'}},p2:{project:{id:'p2'}}};
  const notices = createRunNotices(id=>snapshots[id]);
  let opened=0;
  const show = (projectId,taskId,workItemId)=>{
    const notice = new Notice();
    notices.show(notice,{projectId,taskId,workItemId},()=>opened++);
    return notice;
  };
  const root=show('p','t'), child=show('p','t','c'), sibling=show('p','t','other'), other=show('p2','t');
  snapshots.p.deletedWorkItems={'t::c':{}};
  notices.refresh('p');
  assert(!child.shown && sibling.shown && root.shown);
  snapshots.p.deletedTasks={t:{}};
  root.emit('click'); notices.refresh('p');
  assert(!sibling.shown && !root.shown && other.shown);
  assert(!show('p','t').shown);
  other.emit('click'); assert.equal(opened,1);
  delete snapshots.p2; notices.refresh('p2');
  assert(!other.shown && !show('p2','t').shown);
});
