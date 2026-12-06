import assert from 'node:assert/strict';
import test from 'node:test';
import { createActivityReview, monthlyMetrics, stripActivitySources, validateGroups } from './app/activity-review.mjs';

const day = '2026-12-31', next = '2027-01-01';
const offset = 8 * 3600_000;
const localDate = ms => new Date(ms + offset).toISOString().slice(0, 10);
const shift = value => new Date(Date.parse(value) + 86_400_000).toISOString().slice(0, 10);
const bounds = value => [(Date.parse(value) - offset)];
const noteAt = '2026-12-31T14:00:00.000Z';

test('midnight catch-up matches existing agenda, creates unmatched entries, and closes the previous month once', async () => {
  let stored, time = Date.parse('2026-12-31T15:59:55Z'), available = false;
  let published = 0, libraryReads = 0;
  const calls = [];
  const options = {
    now: () => time, zone: () => 'Asia/Shanghai', dateInZone: localDate, nextDate: shift, dayBounds: bounds,
    store: { read: (_, fallback) => stored ? structuredClone(stored) : fallback, write: (_, value) => { stored = structuredClone(value); } },
    readLibrary: () => { libraryReads++; return { notes: [{ id: 'a', title: '项目稿', body: '改完第一部分', updatedAt: noteAt }] }; },
    boards: library => library.boards ?? [],
    projects: async () => [{ project: { id: 'p', name: '项目稿', createdAt: noteAt }, tasks: {} }],
    entries: () => [{key: 'plan:p:s', title: '项目稿', done: true, at: Date.parse(noteAt)}],
    scheduleDate: row => localDate(row.at), enabled: () => true, changed: () => { published++; },
    connection: () => available ? { connectionId: 'test', tool: 'codex' } : undefined,
    assist: async request => {
      calls.push(request);
      const output = request.outputSchema.properties.groups ? { groups: [
        { facts: [0, 1], target: 0, title: '原登记', progress: '已改完第一部分' },
        { facts: [2], target: -1, title: '梳理流程', progress: '新增操作步骤' },
      ] } : { work: '改稿并梳理流程', strengths: '有可核对的进展', gaps: '复查记录不足', next: '补一次复查' };
      return { ...request, output, sourceSessionId: 'fixture', contextPolicy: 'new-isolated-session', toolPolicy: 'read-only-isolated' };
    },
  };
  let scan = createActivityReview(options);
  scan.knowledgeChanged({}, { boards: [{ id: 'c', title: '梳理流程', board: {nodes: [{noteId: 'c1', displayTitle: '新增操作步骤'}], links: []} }] });
  scan.record('notes', 20, 'action.picture');
  time += 10_000;
  scan.record('notes', 10);
  await scan.check();
  assert.equal(stored.days[day], undefined);
  assert.equal(stored.usage[day].notes.seconds, 25);
  assert.equal(stored.usage[next].notes.seconds, 5);
  time += 30_000;
  await scan.check();
  assert.match(scan.published().retryReason, /等待连接/);
  assert.equal(stored.days[day], undefined);
  scan.stop();
  available = true;
  time += 5 * 60_000;
  scan = createActivityReview(options);
  try {
    await Promise.all([scan.check(), scan.check()]);
    assert.equal(calls.length, 2);
    const monthInput = JSON.parse(calls[1].prompt.split('\n').at(-1));
    assert.equal(monthInput.evidenceCoverage.reportedRows, 2);
    assert.ok(monthInput.dailyEvidence[0].rows.some(row => row.progress === '已改完第一部分'));
    assert.equal(scan.published().usage[day].notes.seconds, 25);
    assert.equal(scan.published().days[next], undefined);
    const archive = scan.published().days[day];
    assert.equal(archive.rows.find(row => row.target)?.target, 'plan:p:s');
    assert.equal(archive.rows.find(row => !row.target)?.title, '梳理流程');
    assert.equal(scan.published().reports['2026-12'].date, day);
    assert.equal(scan.published().reports['2026-12'].completed, 1);
    assert.equal(scan.published().reports['2026-12'].metrics.find(row => row.module === 'notes').seconds, 25);
    assert.ok(published >= 3);
    const previousReads = libraryReads;
    await scan.check();
    assert.equal(libraryReads, previousReads);
    assert.equal(calls.length, 2);

    const scrubbed = JSON.parse(stripActivitySources(JSON.stringify(stored), ['plan:p', 'project:p']));
    assert.equal(scrubbed.days[day].rows.length, 1);
    assert.equal(scrubbed.reports['2026-12'], undefined);
    assert.equal(scrubbed.usage[next].notes.seconds, 5);
  } finally { scan.stop(); }
});

test('validates source coverage and measures depth by active days and durable activity', () => {
  assert.throws(() => validateGroups({ groups: [{ facts: [0, 0], title: 'A', progress: 'B', target: -1 }] }, 2, 0), /重复/);
  assert.throws(() => validateGroups({ groups: [{ facts: [0], title: 'A', progress: 'B', target: 3 }] }, 1, 2), /有效/);
  assert.throws(() => validateGroups({ groups: [] }, 1, 0), /遗漏/);
  const usage = {
    '2026-12-01': { notes: { seconds: 350, clicks: 2, controls: { 'action.picture': 2 } } },
    '2026-12-02': { notes: { seconds: 80, clicks: 0 } },
    '2026-12-03': { notes: { seconds: 4, clicks: 1 } },
  };
  const [result] = monthlyMetrics(usage, { '2026-12-01': { evidence: { notes: 1 } } }, '2026-12');
  assert.deepEqual([result.deep, result.medium, result.shallow, result.clicks], [1, 1, 1, 3]);
});

test('a first open on the DST spring boundary summarizes the preceding calendar date from durable records only', async () => {
  const zone = 'America/New_York';
  const dateInZone = (ms, zone) => new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(ms);
  // The preceding local day is 23 hours long.
  const midnights = { '2027-03-14': '2027-03-14T05:00:00Z', '2027-03-15': '2027-03-15T04:00:00Z' };
  const time = Date.parse('2027-03-15T04:00:00Z');
  const before = new Date(time - 1000).toISOString(), after = new Date(time).toISOString();
  let stored, available = false, tick = time;
  const prompts = [];
  const scan = createActivityReview({
    zone: () => zone, dateInZone, now: () => tick, dayBounds: date => [Date.parse(midnights[date])], nextDate: shift,
    store: { read: (_, fallback) => structuredClone(stored ?? fallback), write: (_, state) => { stored = structuredClone(state); } },
    readLibrary: () => ({notes:[]}), projects: async () => [{project:{id:'A'}, tasks:{}, plans:[{
      id:'B', title:'核对索引', progress:[{id:'1',at:before,text:'昨日校对原文。'},{id:'2',at:after,text:'今日跟进。'}],
    }]}],
    entries: () => [], scheduleDate: () => '', boards: () => [], changed: () => {}, enabled: () => true,
    connection: () => available ? {connectionId:'fixture',tool:'codex'} : undefined,
    assist: async request => {
      prompts.push(request.prompt);
      return {...request, sourceSessionId:'fixture',contextPolicy:'new-isolated-session',toolPolicy:'read-only-isolated',
        output:{groups:[{title:'核对索引',progress:'昨日校对原文。',target:-1,facts:[0]}]}};
    },
  });
  try {
    await scan.check();
    assert.equal(scan.published().start,'2027-03-14');
    assert.equal(scan.published().retryDay,'2027-03-14');
    assert.match(scan.published().retryReason,/等待连接/);
    assert.deepEqual(scan.published().days,{});
    tick += 300_000;
    available = true;
    await scan.check();
    assert.deepEqual(Object.keys(scan.published().days),['2027-03-14']);
    assert.match(prompts[0],/昨日校对原文/);
    assert.doesNotMatch(prompts[0],/今日跟进/);
    const source = scan.published().days['2027-03-14'].rows[0].sources[0];
    assert.equal(source.at,before);
    assert.equal(source.ref,'plan:A:B:progress:1');
    assert.equal(source.detail,'昨日校对原文。');
  } finally { scan.stop(); }
});

test('wake-up publishes yesterday before retrying an older monthly report; completed archives are preserved', async () => {
  let stored = {start:'2026-12-31',days:{'2026-12-31':{date:'2026-12-31',rows:[],agenda:[],evidence:{}}},
    reports:{},canvas:{},usage:{'2026-12-31':{home:{clicks:1,seconds:5}}}};
  const scan = createActivityReview({
    zone: () => 'Asia/Shanghai', dateInZone: localDate, now: () => Date.parse('2027-01-02T16:01:00Z'),
    dayBounds: bounds, nextDate: shift, enabled: () => true, changed: () => {}, projects: async () => [],
    store: {read: () => structuredClone(stored),write: (_,value) => { stored = structuredClone(value); }},
    readLibrary: () => ({notes:[]}), entries: () => [], boards: () => [], connection: () => undefined,
  });
  try {
    await scan.check();
    assert.deepEqual(scan.published().days['2027-01-02'].rows,[]);
    assert.deepEqual(scan.published().days['2027-01-01'].rows,[]);
    assert.equal(scan.published().days['2027-01-03'],undefined);
    assert.equal(scan.published().reports['2026-12'],undefined);
    assert.deepEqual(scan.published().days['2026-12-31'].rows,[]);
  } finally { scan.stop(); }
});
