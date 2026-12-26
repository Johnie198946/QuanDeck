import assert from 'node:assert/strict';
import test from 'node:test';
import { briefInput, briefLimit, readDailyBrief, composeDailyBrief, briefPages, composeBriefPages } from './app/daily-brief.mjs';
import { createActivityReview, dailyFacts, monthlyMetrics, removedNoteActivity, removedProjectActivity, stripActivitySources, validateGroups } from './app/activity-review.mjs';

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
    readLibrary: () => { libraryReads++; return { notes: [{ id: 'a', title: '项目稿', body: '改完第一部分', changes: [{at:noteAt,field:'正文',after:'改完第一部分'}], updatedAt: noteAt }] }; },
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
      ] } : request.outputSchema.properties.topics ? {topics:[
        {title:'项目稿',summary:'完成第一部分。',kind:'result',highlight:'第一部分',coverage:[{group:0,mention:'项目稿'}]},
        {title:'梳理流程',summary:'新增了操作步骤。',kind:'work',highlight:'操作步骤',coverage:[{group:1,mention:'梳理流程'}]},
      ]}
        : { work: '改稿并梳理流程', strengths: '有可核对的进展', gaps: '复查记录不足', next: '补一次复查' };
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
    assert.equal(calls.length, 3);
    assert.equal(scan.published().days[day].brief.topics[0].summary, '完成第一部分。');
    const monthInput = JSON.parse(calls[2].prompt.split('\n').at(-1));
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
    assert.equal(calls.length, 3);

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
        output: request.outputSchema.properties.pending ? {work:'核对了索引。',result:'已校对原文。',pending:'',
          highlights:{work:'索引',result:'已校对原文',pending:''}}
          : {groups:[{title:'核对索引',progress:'昨日校对原文。',target:-1,facts:[0]}]}};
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

const recapDate = '2026-12-16';
const at = '2026-12-16T15:59:59.999Z';
const after = '2026-12-16T16:00:00.000Z';
const connection = {connectionId:'test', tool:'codex'};
const narrative = {work:'复核了酒店接驳。',result:'末班车时间已核实。',pending:'尚需确认行李寄存。',
  highlights:{work:'酒店接驳',result:'时间已核实',pending:'确认行李寄存'}};
const source = {ref:'note:n',title:'出行准备',detail:'末班车时间已核实。',module:'notes',at};
const savedRow = {id:'old',at,title:'出行准备',details:['核对末班车'],sources:[source]};
function archive(rows = [savedRow]) {
  return {start:'2026-12-15',usage:{},reports:{},canvas:{},days:Object.fromEntries(['2026-12-15',recapDate]
    .map(date=>[date,{date,rows:structuredClone(rows),agenda:[],evidence:{notes:rows.length}}]))};
}
function setup(t, initial, options = {}) {
  const db = {value:initial};
  const requests = [];
  const receive = (request,output) => ({...request,output,sourceSessionId:'fixture',contextPolicy:'new-isolated-session',toolPolicy:'read-only-isolated'});
  const scan = createActivityReview({
    now:()=>Date.parse(after), zone:()=> 'Asia/Shanghai', dateInZone:localDate, nextDate:shift, dayBounds:bounds,
    store:{read:(_,fallback)=>structuredClone(db.value??fallback),write:(_,value)=>{db.value=structuredClone(value);}},
    boards:()=>[], projects:async()=>[], entries:()=>[], enabled:()=>true, changed:()=>{},
    connection:()=>connection, readLibrary:()=>({notes:[]}),
    ...options,
    assist:async request=>{
      requests.push(request);
      if (options.assist) return options.assist(request,receive);
      if (request.outputSchema.properties.groups) {
        const batch = JSON.parse(request.prompt.split('\n').at(-1)).evidence;
        return receive(request,{groups:[{target:-1,title:'接驳',progress:'核实班次',facts:batch.map(item=>item.index)}]});
      }
      return receive(request,narrative);
    },
  });
  t.after(()=>scan.stop());
  return {scan,db,requests};
}

test('a settled review skips the archive on idle ticks and ordinary edits, but honours invalidation and zone changes', async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  let state, reads=0, writes=0, zone='Asia/Shanghai', enabled=true;
  const {scan}=setup(t,undefined,{
    zone:()=>zone,enabled:()=>enabled,
    boards:library=>library.boards??[],
    store:{
      read:(_,fallback)=>{reads++;return structuredClone(state??fallback)},
      write:(_,value)=>{writes++;state=structuredClone(value)},
    },
  });
  const poll=async()=>{t.mock.timers.tick(30_000);await new Promise(resolve=>setImmediate(resolve));};
  await scan.check();
  const settled={reads,writes};
  const boards=[{id:'board',title:'图',board:{nodes:[{noteId:'n',x:20,y:30}],links:[]}}];
  scan.knowledgeChanged({},{});
  scan.knowledgeChanged({boards},{boards:structuredClone(boards)});
  for(let i=0;i<10;i++)await poll();
  assert.deepEqual({reads,writes},settled);
  scan.invalidate();
  enabled=false;
  await poll();
  assert.equal(reads,settled.reads);
  enabled=true;
  await poll();
  assert.ok(reads>settled.reads);
  const fresh=reads;
  await poll();
  assert.equal(reads,fresh);
  zone='Asia/Taipei';
  await poll();
  assert.ok(reads>fresh,'a zone change can keep the same local date');
  const moved=reads;
  await scan.check();
  assert.ok(reads>moved,'explicit checks remain fresh');
  scan.knowledgeChanged({},{boards});
  assert.ok(writes>settled.writes);
});

test('first online after midnight reads yesterday only, once, across wakeups and a restart', async t=>{
  let online=false;
  const options={
    online:()=>online,
    readLibrary:()=>({notes:[
      {id:'n',title:'出行准备',body:'今日正文',updatedAt:after,changes:[
        {at:after,field:'正文',after:'今日补充'},{at,field:'正文',after:'末班车时间已核实。'}]},
      {id:'private',archivedAt:at,title:'已移除的内容',updatedAt:at,body:'已移除的内容'}]}),
    projects:async()=>[{project:{id:'p',name:'行程'},tasks:{t:{id:'t',title:'接驳',createdAt:at,
      inputs:[{id:'q',at,text:'联系酒店'},{id:'x',at:after,text:'今日任务'}]}},
      collaboration:{artifacts:[{key:'k',id:'a',title:'行李',body:'寄存窗口说明'}],
        submissions:[{id:'s',key:'k',at,artifactId:'a',unresolved:['还未确认代收'],nextSteps:['电话确认']}],
        reviews:[{id:'r',key:'k',at,submissionId:'s',verdict:'rejected',note:'未提供营业时间'}]}}],
  };
  const {scan,db,requests}=setup(t,undefined,options);
  await scan.check();
  assert.equal(requests.length,0);
  assert.match(scan.published().retryReason,/联网/);
  online=true;
  await Promise.all([scan.reconnect(),scan.reconnect(),scan.check()]);
  assert.equal(requests.length,2,'a grouping batch and a single daily paragraph');
  const input=JSON.parse(requests[1].prompt.split('\n').at(-1));
  assert.equal(input.day,recapDate);
  assert.match(JSON.stringify(input.notes),/末班车时间已核实/);
  assert.match(JSON.stringify(input.tasks),/联系酒店/);
  assert.match(JSON.stringify(input.results),/待解决 还未确认代收.*下一步 电话确认.*寄存窗口说明.*退回修改.*未提供营业时间/);
  for(const request of requests) assert.doesNotMatch(request.prompt,/今日正文|今日任务|今日补充|已移除的内容/);
  assert.equal(scan.published().retryReason,'');
  assert.deepEqual(scan.published().days[recapDate].brief,narrative);
  scan.stop();
  const restarted=setup(t,db.value,options);
  await restarted.scan.check();
  assert.equal(restarted.requests.length,0);
  assert.deepEqual(restarted.scan.published().days[recapDate].brief,narrative);
});

test('upgrade keeps older groups intact, supplements only yesterday, and purges a linked outcome',async t=>{
  let linked=true;
  const extra={ref:'project:p:outcome:g',at,noteRef:'note:g',title:'行李',detail:'成果笔记已更新 · 代收待核实'};
  const {scan,db,requests}=setup(t,archive(),{extraFacts:()=>linked?[extra]:[]});
  await scan.check();
  assert.equal(requests.length,1);
  assert.match(requests[0].prompt,/代收待核实/);
  assert.ok(!requests[0].outputSchema.properties.groups);
  const day=scan.published().days[recapDate];
  assert.deepEqual(day.rows,[savedRow]);
  assert.deepEqual(day.brief,narrative);
  assert.ok(!('briefRefs' in day),'internal source links stay out of renderer payload');
  assert.equal(scan.published().days['2026-12-15'].brief,undefined);
  linked=false;
  db.value=JSON.parse(stripActivitySources(JSON.stringify(db.value),['note:g']));
  assert.equal(scan.published().days[recapDate].brief,undefined);
  await scan.reconnect();
  assert.equal(requests.length,1,'after the last verifiable source is removed no empty request is sent');
  assert.equal(scan.published().days[recapDate].brief,undefined);
  const clean=JSON.parse(stripActivitySources(JSON.stringify(db.value),['note:n']));
  assert.deepEqual(clean.days[recapDate].rows,[]);
  assert.equal(clean.days[recapDate].brief,undefined);
  assert.equal(clean.days[recapDate].briefRefs,undefined);
});

test('keeps groups while invalid drafts retry; never clips a long answer and enforces the analysis receipt',async t=>{
  let attempt=0;
  const {requests,scan}=setup(t,undefined,{
    readLibrary:()=>({notes:[{id:'n',title:'候车',updatedAt:at,body:'核实班次',changes:[{at,field:'正文',after:'核实班次'}]}]}),
    assist:async (request,receive)=>{
      if(request.outputSchema.properties.groups)return receive(request,{groups:[{target:-1,facts:[0],title:'接驳',progress:'核实班次'}]});
      attempt++;
      if(attempt<3)return receive(request,{...narrative,work:'测'.repeat(briefLimit)});
      if(attempt===3)return {...receive(request,narrative),requestId:'stale'};
      return receive(request,narrative);
    },
  });
  await scan.check();
  assert.equal(requests.length,3);
  assert.equal(scan.published().days[recapDate].brief,undefined);
  assert.equal(scan.published().days[recapDate].briefPending,true);
  assert.equal(scan.published().days[recapDate].rows.length,1);
  assert.match(scan.published().retryReason,/重试/);
  await scan.check();
  assert.equal(requests.length,3,'cooldown');
  await scan.reconnect();
  assert.equal(scan.published().days[recapDate].brief,undefined,'wrong request receipt must not publish');
  await scan.reconnect();
  assert.equal(requests.filter(req=>req.outputSchema.properties.groups).length,1);
  assert.deepEqual(scan.published().days[recapDate].brief,narrative);
  assert.equal(scan.published().days[recapDate].briefPending,undefined);
});

test('a stale completion cannot overwrite an edit or restore a source removed while writing',async t=>{
  let title='初稿';
  const {scan,db}=setup(t,archive(),{
    readLibrary:()=>({notes:[{id:'n',title,body:'核实班次',updatedAt:at,changes:[{at,field:'正文',after:'核实班次'}]}]}),
    assist:async (request,receive)=>{
      if(title==='初稿') title='二稿';
      else db.value=JSON.parse(stripActivitySources(JSON.stringify(db.value),['note:n']));
      return receive(request,narrative);
    },
  });
  await scan.check();
  assert.equal(scan.published().days[recapDate].brief,undefined);
  await scan.reconnect();
  assert.deepEqual(scan.published().days[recapDate].rows,[]);
  assert.equal(scan.published().days[recapDate].brief,undefined);
});

test('empty days do not call the Agent; an old empty day can gain its first published outcome once', async t=>{
  const blank=setup(t);
  await blank.scan.check();
  assert.equal(blank.requests.length,0);
  assert.deepEqual(blank.scan.published().days[recapDate].rows,[]);
  const extra = [{ref:'project:p:outcome:g',at,title:'研究记录',detail:'核对了第一批数据'}];
  const {scan,requests}=setup(t,archive([]),{extraFacts:()=>extra});
  await scan.check();
  await scan.reconnect();
  assert.equal(requests.length,2);
  assert.deepEqual(scan.published().days[recapDate].brief,narrative);
});


test('Wednesday uses authored changes, dated progress and clippings, never a touched Monday body', () => {
  const monday = '2026-12-14T02:00:00Z';
  const note = {id:'report',title:'周会记录',body:'周一已经开会并确认交付',createdAt:monday,updatedAt:at,
    changes:[{at:monday,field:'正文',after:'周一已经开会并确认交付'}],
    todos:[{id:'one',text:'评审安排',createdAt:monday,progress:[{id:'p',at,text:'联系了评审人'}]},
      {id:'two',text:'演示手册',createdAt:at}],records:[{id:'a',title:'交通换乘',body:'接驳资料',createdAt:at}]};
  const library={notes:[note,{id:'old',title:'旧文',createdAt:monday,updatedAt:at,body:'上周结论'}]};
  const facts=dailyFacts(recapDate,library,[],[],localDate);
  assert.deepEqual(facts.map(s=>s.ref).sort(),['note-progress:report:p','note-record:report:a','note-todo:report:two']);
  assert.doesNotMatch(JSON.stringify(facts),/周一|上周结论/);
  assert.match(JSON.stringify(facts),/联系了评审人/);
  assert.match(JSON.stringify(facts),/收藏资料/);
  assert.match(JSON.stringify(facts),/新建待办/);
  assert.match(JSON.stringify(dailyFacts('2026-12-14',library,[],[],localDate)),/周一已经开会/);
  note.changes.push({at,field:'正文',before:'已签约',after:''},{at:after,field:'标题',before:'周会记录',after:'次日新版'});
  note.title='次日新版';
  const wednesday=JSON.stringify(dailyFacts(recapDate,library,[],[],localDate));
  assert.match(wednesday,/删除了正文内容/);
  assert.doesNotMatch(wednesday,/已签约|次日新版/);
});

test('upgrade repairs stale detail and overview together, keeps Monday and canvas, and requires each group in the prose',async t=>{
  const old=archive();
  const monday='2026-12-14T03:00:00Z';
  const stale={...source,detail:'旧的会议已汇报'};
  const prior=old.days[recapDate];
  prior.rows=[{...savedRow,details:['旧结论仍在等待'],sources:[stale]},
    {id:'canvas',title:'场地',details:['已整理'],sources:[{ref:'canvas:board',module:'ideas',at,title:'场地',detail:'场地路线'}]}];
  prior.brief={...narrative,work:'旧的会议已汇报。'};
  prior.briefRefs=[stale.ref];
  const before=structuredClone(old.days['2026-12-15']);
  let available=false,round=0;
  const notes=[{id:'n',title:'会议',createdAt:monday,body:'旧的会议已汇报',updatedAt:at,
    changes:[{at:monday,field:'正文',after:'旧的会议已汇报'}],todos:[
      {id:'t',createdAt:monday,text:'评审',progress:[{id:'p',at,text:'约定了评审时间'}]},
      {id:'d',createdAt:at,text:'演示手册'}]}];
  const keywords=['评审','演示手册','场地','算力报价'];
  const topics=keywords.map((title,group)=>({title,summary:'整理了'+title+'。',kind:'work',highlight:title,coverage:[{mention:title,group}]}));
  const options={online:()=>available,readLibrary:()=>({notes}),
    extraFacts:()=>[{ref:'task:p:t:event:1',title:'算力报价',detail:'任务公开回复 · 算力报价',at}],
    assist:async (req,reply)=>{
      assert.doesNotMatch(req.prompt,/旧的会议|旧结论/);
      const data=JSON.parse(req.prompt.split('\n').at(-1));
      if(req.outputSchema.properties.groups) {
        assert.equal(data.evidence.length,4);
        return reply(req,{groups:keywords.map(mention=>({title:mention,progress:'已记录'+mention,
          target:-1,facts:data.evidence.filter(f=>f.title.includes(mention)).map(f=>f.index)}))});
      }
      assert.equal(data.groups.length,4);
      assert.ok(req.outputSchema.properties.topics);
      if(!round++)return reply(req,{topics:topics.slice(0,1)});
      return reply(req,{topics});
    },
  };
  const {scan,db,requests}=setup(t,old,options);
  await scan.check();
  assert.equal(requests.length,0);
  assert.equal(scan.published().days[recapDate].brief,undefined);
  assert.equal(scan.published().days[recapDate].rows.length,2,'details remain available offline');
  available=true;
  await scan.reconnect();
  assert.equal(requests.length,3);
  assert.match(requests.at(-1).prompt,/未能在概述/);
  const updated=scan.published().days[recapDate];
  assert.deepEqual(updated.brief.topics.map(topic=>topic.title),keywords);
  assert.equal(updated.rows.length,4);
  assert.deepEqual(updated.brief.topics.flatMap(topic=>topic.rowIds),updated.rows.map(row=>row.id));
  assert.doesNotMatch(JSON.stringify(updated.brief),/coverage|mention/);
  assert.doesNotMatch(JSON.stringify(updated),/旧的会议|旧结论/);
  assert.deepEqual(db.value.days['2026-12-15'],before);
  scan.stop();
  const second=setup(t,db.value,options);
  await second.scan.check();
  assert.equal(second.requests.length,0);
  assert.deepEqual(second.scan.published().days[recapDate],updated);
});

test('long days preserve the last edit and hide attachment paths from the model',()=>{
  const note={id:'write',title:'记录',changes:Array.from({length:20},(_,i)=>({at,field:'正文',after:'修订'+i+'文'.repeat(50)}))};
  note.changes.push({at,field:'正文',after:'最后确认 ![图](attachment:private-note-file)'});
  const facts=dailyFacts(recapDate,{notes:[note]},[],[],localDate);
  assert.ok(facts.length>1);
  assert.match(facts[0].detail,/修订0/);
  assert.match(facts.at(-1).detail,/最后确认/);
  assert.doesNotMatch(JSON.stringify(facts),/private-note-file/);
  assert.equal(new Set(facts.map(s=>s.ref)).size,facts.length);
});

test('current evidence replaces stale inferences, and an active thread cannot crowd out another topic',()=>{
  const many=Array.from({length:80},(_,i)=>({...source,ref:'note:item'+i,title:'后续',detail:'追加说明'}));
  const early={...source,ref:'note:first',title:'独立验证',detail:'设计稿已经验收'};
  const {data}=briefInput(recapDate,[
    {...savedRow,title:'昨日待确认',details:['旧判断未验收'],sources:[early,source]},
    {...savedRow,title:'后续',sources:many}
  ],[early,...many]);
  assert.equal(data.groups.length,2);
  assert.equal(data.notes.length,40);
  assert.match(JSON.stringify(data),/设计稿已经验收/);
  assert.doesNotMatch(JSON.stringify(data),/旧判断|昨日待确认|末班车/);
});

test('daily prose is bounded in Unicode characters; empty follow-ups, privacy and input budgets',()=>{
  const paragraph=(work,phrase=Array.from(work).slice(0,2).join(''))=>readDailyBrief({work,result:'',pending:'',
    highlights:{work:phrase,result:'',pending:''}});
  assert.equal(paragraph('1.2 万元的报价已核对。','1.2 万元').highlights.work,'1.2 万元');
  assert.equal(paragraph('1,200,000 元已核对。','1,200,000 元').work,'1,200,000 元已核对。');
  assert.equal(paragraph('报价 1.2 万元已核对。','2 万元'),undefined);
  assert.equal(paragraph('还未验收。','验收'),undefined);
  assert.equal(paragraph('已付 1200 元。','200 元'),undefined);
  assert.equal(paragraph('继续对比房型。','已经预订'),undefined);
  for(const work of ['① 查价','1、查价 2、预订','1，2，3，4','(1) 查价'])assert.equal(paragraph(work),undefined);
  assert.equal(readDailyBrief({...narrative,highlights:undefined}),undefined);
  assert.equal(paragraph('核对了到站时间').work,'核对了到站时间。');
  assert.equal(paragraph('🌿'.repeat(briefLimit-1)).pending,'');
  for(const bad of ['测'.repeat(briefLimit),'1. 列表','工作：改稿','**草案**','重复\n换行','https://invalid','...',''])assert.equal(paragraph(bad),undefined);
  assert.equal(readDailyBrief({...narrative,result:narrative.work}),undefined);
  const notes=Array.from({length:250},(_,i)=>({...source,ref:'note:'+i,detail:'[链接](https://invalid) '+ '文'.repeat(600)}));
  const {data}=briefInput(recapDate,[savedRow],[...notes,
    {ref:'review:p:r',module:'projects',title:'结果',at,detail:'已退回，请补齐材料。'}]);
  assert.match(JSON.stringify(data.results),/退回/);
  assert.doesNotMatch(JSON.stringify(data),/https:|note:n/);
  assert.ok(JSON.stringify(data).length < 25000);
  assert.deepEqual(dailyFacts(recapDate,{notes:[]},[],[],localDate,[{at:after,ref:'project:p',title:'今日'}]),[]);
});

test('an app left running at midnight automatically reviews the previous local day before the next poll', async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  let time=Date.parse(after)-100;
  const {scan,requests}=setup(t,undefined,{
    now:()=>time,dayBounds:day=>[...bounds(day),...bounds(shift(day))],
    readLibrary:()=>({notes:[{id:'n',title:'接驳',body:'酒店接驳时间',updatedAt:at,changes:[{at,field:'正文',after:'酒店接驳时间'}]}]}),
  });
  await scan.check();
  assert.equal(requests.length,0);
  time+=130;
  t.mock.timers.tick(130);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(scan.published().days[recapDate].brief,narrative);
  assert.equal(requests.length,2);
  assert.equal(scan.published().days['2026-12-17'],undefined);
});

test('a malformed summary does not block the monthly report, and only the summary is retried',async t=>{
  const initial=archive();
  initial.start=day;
  initial.days={[day]:{...initial.days[recapDate],date:day}};
  let valid=false;
  const {scan,requests}=setup(t,initial,{now:()=>Date.parse(next),
    extraFacts:()=>[{ref:'task:p:t',title:'接驳',at:noteAt,detail:'首班安排'}],
    assist:async (req,receive)=>receive(req,req.outputSchema.properties.pending?
      (valid?narrative:{work:'1、现场安排'}):{work:'核实接驳',strengths:'晚班车',gaps:'寄存',next:'联系酒店'}),
  });
  await scan.check();
  assert.ok(scan.published().reports['2026-12']);
  assert.equal(scan.published().retryDay,day);
  assert.ok(!scan.published().days[day].brief);
  valid=true;
  await scan.reconnect();
  assert.equal(requests.filter(r=>r.outputSchema.properties.strengths).length,1);
  assert.deepEqual(scan.published().days[day].brief,narrative);
});

test('home todos, follow-up progress, note questions and filed material have dated evidence without component markup',()=>{
  const monday='2026-12-14T03:00:00Z';
  const home={id:'schedule-note-2026-12-16-day',title:'日程待办',changes:[
    {at,field:'正文',after:'工程联调'},{at,field:'正文',after:'\n\n清点消防栓'},
    {at,field:'正文',after:'工程资料已送达'}],todos:[
      {id:'one',createdAt:at,text:'工程联调',progress:[{id:'x',at,text:'共复检 8 台'}]},
      {id:'two',createdAt:at,text:'清点消防栓',followup:{progress:[{id:'y',at,text:'待换线'}]}}]};
  const note={id:'travel',title:'出行',createdAt:monday,body:'周一开会',changes:[
    {at,field:'正文',after:'\x60quandeck-idea:{"id":"block","kind":"idea","fields":{"text":"住宿预算"}}\x60'},
    {at,field:'正文',after:'\x60quandeck-idea:{"id":"part","kind":"idea","fields":{"text":"'},
    {at,field:'正文',after:'"},"steps":[]}\x60'}],
    expansions:[
      {id:'a',at,sourceIdeaId:'block',question:'房费结余',answer:'还剩 80 元',selection:{quote:'不应携带组件元数据'}},
      {id:'b',at,question:'核算费用',answer:'接驳 126 元',selection:{quote:'每人 42 元'}},
      {id:'c',at:after,question:'午夜前问',answer:'次日收到'}],
    projectQuotes:[{id:'q',at,projectId:'p',text:'行程片段'}]};
  const project={id:'project-chat',title:'项目分析',projectAnalysisChat:[
    {id:'late',at:monday,answeredAt:at,status:'answered',question:'进度',reply:{text:'已校对'}},
    {id:'waiting',at,answeredAt:after,status:'answered',question:'出片',reply:{text:'午夜后答复'}}],
    records:[{id:'file',createdAt:at,project:{id:'p'},title:'调试手册',body:'先关缓存'}]};
  const facts=dailyFacts(recapDate,{notes:[home,note,project]},[{project:{id:'p',name:'星舟'},tasks:{}}],[],localDate);
  assert.equal(facts.filter(f=>f.module==='home').length,4);
  assert.deepEqual(facts.filter(f=>f.ref==='note:'+home.id).map(f=>f.detail),['正文：工程资料已送达']);
  assert.equal(facts.filter(f=>f.ref.startsWith('note-record:') && f.projectId==='p').length,2);
  const text=JSON.stringify(facts);
  assert.match(text,/想法提问.*80 元/);
  assert.match(text,/选段提问.*每人 42 元.*126 元/);
  assert.match(text,/住宿预算/);
  assert.match(text,/已校对/);
  assert.match(text,/待换线/);
  assert.doesNotMatch(text,/周一开会|quandeck-idea|steps|不应携带|次日收到|午夜后答复/);
});

test('topics require unique traceable groups, prevent cross-project mixing and reject borrowed numbers',async()=>{
  const rows=['松风住宿','松风接驳','工程换线','星舟回归','用量说明'].map((title,i)=>({
    id:'row'+i,sources:[{ref:'x'+i,module:'projects',at,title,projectName:'内部重名',
      projectId:['p','p','q','r','s'][i],detail:['余80元','共126元','2台待换线','通过9项','截图待更新'][i]}],
  }));
  const {data}=briefInput(recapDate,rows);
  const topic=(title,summary,highlight,kind,...ids)=>({title,summary,highlight,kind,
    coverage:ids.map(group=>({group,mention:rows[group].sources[0].detail}))});
  const topics=[topic('松风行程','住宿余80元，接驳共126元。','余80元','result',0,1),
    topic('工程','消防联调2台待换线。','2台待换线','pending',2),
    topic('星舟','回归通过9项。','通过9项','result',3),
    topic('材料更新','用量说明截图待更新。','截图待更新','work',4)];
  const brief=await composeDailyBrief(data,async()=>({topics}));
  assert.equal(brief.topics.length,4);
  assert.deepEqual(brief.topics.flatMap(group=>group.rows),[0,1,2,3,4]);
  assert.doesNotMatch(JSON.stringify(brief),/coverage|mention|scope/);
  for(const bad of [
    topics.slice(1),
    [...topics,{...topics[2],title:'开发副本'}],
    [topics[0],topic('工程和开发','2台待换线，通过9项。','通过9项','result',2,3),topics[3]],
    [topics[0],{...topics[1],summary:'2台待换线，另有126台待检查。'},...topics.slice(2)],
    [{...topics[0],highlight:'已预订'},...topics.slice(1)],
    [{...topics[0],summary:'1、住宿余80元，接驳共126元。'},...topics.slice(1)],
  ]) await assert.rejects(composeDailyBrief(data,async()=>({topics:bad})),/核验/);
});

test('long days retain all groups and stable drill-down IDs across summary batches',async t=>{
  const notes=Array.from({length:45},(_,i)=>({id:'n'+i,title:'事项'+i,changes:[{field:'正文',after:'核对材料'+i,at}]}));
  const {scan}=setup(t,undefined,{readLibrary:()=>({notes}),assist:async(req,receive)=>{
    const data=JSON.parse(req.prompt.split('\n').at(-1));
    if(data.evidence)return receive(req,{groups:data.evidence.map(e=>({target:-1,title:e.title,progress:e.detail,facts:[e.index]}))});
    assert.ok(data.groups.length<=32);
    return receive(req,{topics:data.groups.map(({id,facts})=>{
      const mention=data.notes.find(([n])=>n===facts[0])[1];
      return {title:mention,summary:'已核对材料。',highlight:'核对材料',kind:'work',coverage:[{group:id,mention}]};
    })});
  }});
  await scan.check();
  const result=scan.published().days[recapDate];
  assert.equal(result.rows.length,45);
  assert.deepEqual(result.brief.topics.flatMap(item=>item.rowIds),result.rows.map(row=>row.id));
});

test('two projects with the same task name cannot be grouped under a shared target',async t=>{
  const projects=['工程','软件'].map((name,i)=>({project:{id:'internal-'+i,name},tasks:{t:{id:'t',title:'复测',createdAt:at,brief:{background:name+'复测'}}}}));
  let pass=0;
  const {scan}=setup(t,undefined,{projects:async()=>projects,assist:async(req,reply)=>{
    assert.doesNotMatch(req.prompt,/internal-/);
    const data=JSON.parse(req.prompt.split('\n').at(-1));
    if(data.evidence) {
      if(!pass++)return reply(req,{groups:[{facts:[0,1],target:-1,title:'复测',progress:'各自待复测'}]});
      return reply(req,{groups:data.evidence.map(e=>({target:-1,title:e.project,facts:[e.index],progress:'已安排复测'}))});
    }
    return reply(req,{topics:data.groups.map(g=>({title:g.project,summary:'已安排复测。',highlight:'安排复测',kind:'work',coverage:[{group:g.id,mention:g.project}]}))});
  }});
  await scan.check();
  assert.equal(pass,2);
  assert.deepEqual(scan.published().days[recapDate].brief.topics.map(topic=>topic.title),['工程','软件']);
});

test('one edited note exposes each distinct paragraph or numbered item without bringing back Monday',()=>{
  const lines=['夏令营确认行李寄存','场馆复验 1.2 米消防通道','客户端 v2.1 修复闪退','用量截图已更换'];
  for(const body of [lines.join('\n\n'),lines.map((s,i)=>(i+1)+'、'+s).join('。'),
    lines.map((s,i)=>'（'+(i+1)+'）'+s).join('\n'),lines.map(s=>'- '+s).join('\n')]){
    const note={id:'scratch',title:'随手记',body:'周一已开会\n'+body,changes:[
      {at:'2026-12-14T03:00:00Z',field:'正文',after:'周一已开会'},
      {at,field:'正文',after:body+'\n```\n1. PRIVATE_CODE\n```'}]};
    const facts=dailyFacts(recapDate,{notes:[note]},[],[],localDate);
    assert.deepEqual(facts.map(f=>f.detail.replace(/^正文：|。$/gu,'')),lines);
    assert.equal(new Set(facts.map(f=>f.ref)).size,lines.length);
    assert.doesNotMatch(JSON.stringify(facts),/周一|PRIVATE_CODE/);
  }
  const long={id:'long',title:'修订',changes:[{at,field:'正文',after:'起因'+'文'.repeat(420)+'末尾待审批'}]};
  const [first]=dailyFacts(recapDate,{notes:[long]},[],[],localDate);
  assert.match(first.detail,/起因.*末尾待审批/);
});

test('known agenda project rejects a namesake in another project and repairs missing evidence once',async t=>{
  for (const empty of [false,true]) {
    let tries=0;
    const {scan}=setup(t,undefined,{
      projects:async()=>[{project:{id:'private-id',name:'行程'},tasks:{t:{id:'t',title:'接驳',createdAt:at}}}],
      entries:()=>[{title:'接驳',key:'plan:other',projectId:'other-id',source:'项目'}],
      scheduleDate:()=>recapDate,
      assist:async(req,reply)=>{
        if(!req.outputSchema.properties.groups) return reply(req,narrative);
        const {candidates,evidence}=JSON.parse(req.prompt.split('\n').at(-1));
        assert.equal(evidence.length,1);
        assert.ok(candidates[0].scope && candidates[0].scope!==evidence[0].scope);
        assert.doesNotMatch(req.prompt,/private-id|other-id/);
        const first=tries++===0;
        if (!first) assert.match(req.prompt,empty?/遗漏/:/不同项目/);
        return reply(req,{groups:first&&empty?[]:[{target:first?0:-1,title:'接驳',progress:'安排接驳',facts:[0]}]});
      },
    });
    await scan.check();
    assert.equal(tries,2);
    assert.equal(scan.published().days[recapDate].rows[0].target,undefined);
  }
});

test('autosaved clause stays with the sentence and attachment names stay out of summaries',()=>{
  const notes=[{id:'n',title:'随笔',changes:[
    {at:'2026-12-16T03:00:00Z',field:'正文',after:'更新发布材料'},
    {at:'2026-12-16T03:00:30Z',field:'正文',after:'，12 月 31 日出评审稿。\n>\n----'},
    {at,field:'附件',after:'private-file-name.png'}]}];
  assert.deepEqual(dailyFacts(recapDate,{notes},[],[],localDate).map(f=>f.detail),
    ['正文：更新发布材料，12 月 31 日出评审稿。','附件：更新附件']);
});

// A long project and short unrelated items straddle both the old and new page limits.
test('a late manual decision survives routine changes and a conflicting generated report across pages',async()=>{
  const make=(i,projectId='private-trip')=>({id:'r'+i,sources:[{ref:'task:'+projectId+':'+i,
    at,module:'projects',projectName:projectId==='private-trip'?'晨风行程':'南门工程',projectId,
    title:'行李寄存',detail:'参考资料'}]});
  const rows=Array.from({length:44},(_,i)=>make(i));
  rows[14]=make(14,'private-site');
  const first=rows[0].sources[0],last=rows.at(-1).sources[0];
  rows[0].sources.unshift({...first,ref:'plan:private-trip:a:progress:x',detail:'我选择松柏旅馆，尚未预订。'});
  rows[1].sources.push(...Array.from({length:70},(_,i)=>({...first,ref:'task:private-trip:r'+i,detail:'更新参考价格'})));
  rows.at(-1).sources.push({...last,ref:'project:private-trip:outcome:report',detail:'新版手册仍写首晚酒店未定。'});
  const facts=rows.flatMap(r=>r.sources);
  const {pages,refs}=briefPages(recapDate,rows,facts);
  assert.equal(pages.length,2);
  assert.equal(refs.length,facts.length);
  let requests=0;
  const answer=await composeBriefPages(recapDate,pages,rows,facts,async prompt=>{
    const input=JSON.parse(prompt.split('\n').at(-1));
    requests++;
    assert.doesNotMatch(prompt,/private-trip|private-site/);
    if (input.part===1 || input.consolidate) {
      assert.ok(input.tasks.some(([n,,detail])=>input.progress.includes(n)&&detail.includes('我选择松柏旅馆')));
    }
    if (input.consolidate) {
      assert.doesNotMatch(prompt,/只在中间稿|南门工程/);
      assert.match(prompt,/新版手册仍写首晚酒店未定/);
    }
    const topics=[...new Set(input.groups.map(g=>g.project))].map(project=>{
      const summary=input.consolidate?'已选择松柏旅馆，尚未预订。':'只在中间稿。';
      return {title:project,summary,highlight:input.consolidate?'尚未预订':'中间稿',kind:'pending',
        coverage:input.groups.filter(g=>g.project===project).map(g=>({group:g.id,mention:project}))};
    });
    return {topics};
  });
  assert.equal(requests,3);
  assert.equal(answer.topics.length,2);
  assert.equal(answer.topics[0].summary,'已选择松柏旅馆，尚未预订。');
  assert.deepEqual(answer.topics[1].rowIds,['r14']);
  assert.deepEqual(answer.topics.flatMap(t=>t.rowIds).sort(),rows.map(r=>r.id).sort());
  assert.doesNotMatch(JSON.stringify(answer),/coverage|sources|group|private-/);
});

test('anonymous scope numbers restarting on another page cannot mix identically named projects',async()=>{
  const rows=Array.from({length:34},(_,i)=>({id:'r'+i,sources:[{ref:'task:'+i,
    at,module:'projects',title:'已安排复测',detail:'复测',projectName:'测试项目',projectId:i<32?'site':'app'}]}));
  const facts=rows.flatMap(r=>r.sources);
  const {pages}=briefPages(recapDate,rows,facts);
  let calls=0;
  const result=await composeBriefPages(recapDate,pages,rows,facts,async prompt=>{
    const data=JSON.parse(prompt.split('\n').at(-1));
    assert.equal(data.groups[0].scope,1);
    calls++;
    return {topics:[{title:'测试项目',summary:'已安排复测。',highlight:'复测',kind:'work',
      coverage:data.groups.map(g=>({group:g.id,mention:'复测'}))}]};
  });
  assert.equal(calls,2);
  assert.deepEqual(result.topics.map(t=>t.rowIds),[rows.slice(0,32),rows.slice(32)].map(section=>section.map(r=>r.id)));
});

test('upgrading yesterday keeps every dated row and prior day, replaces only the v3 multi-page brief, and runs once',async t=>{
  const notes=Array.from({length:24},(_,i)=>({id:'n'+i,title:'旅行手册',changes:[{field:'正文',after:'校对行程安排',at}]}));
  const rows=notes.map(n=>({id:'row'+n.id,at,title:n.title,sources:[{...source,ref:'note:'+n.id}]}));
  const old=archive(rows);
  const historical=structuredClone(old.days['2026-12-15']);
  Object.assign(old.days[recapDate],{recapVersion:3,briefRefs:['note:n0'],brief:{topics:[
    {title:'同一行程',summary:'旧稿一'},{title:'同一行程',summary:'旧稿二'}]}});
  let online=false;
  const options={online:()=>online,readLibrary:()=>({notes}),assist:async(req,reply)=>{
    const data=JSON.parse(req.prompt.split('\n').at(-1));
    assert.doesNotMatch(req.prompt,/旧稿/);
    assert.equal(data.groups.length,24);
    return reply(req,{topics:[{title:'旅行手册',summary:'校对行程安排。',kind:'work',highlight:'行程安排',
      coverage:data.groups.map(g=>({group:g.id,mention:'行程安排'}))}]});
  }};
  const {scan,requests,db}=setup(t,old,options);
  await scan.check();
  assert.equal(scan.published().days[recapDate].brief,undefined);
  assert.deepEqual(scan.published().days[recapDate].rows,rows);
  online=true;
  await scan.check();
  assert.equal(requests.length,1);
  assert.equal(db.value.days[recapDate].recapVersion,4);
  assert.equal(db.value.days[recapDate].brief.topics.length,1);
  assert.deepEqual(db.value.days[recapDate].brief.topics[0].rowIds,rows.map(r=>r.id));
  assert.deepEqual(db.value.days['2026-12-15'],historical);
  const again=setup(t,db.value,options);
  await again.scan.check();
  assert.equal(again.requests.length,0);
  const short=archive();
  Object.assign(short.days[recapDate],{recapVersion:3,brief:narrative});
  const single=setup(t,short,options);
  await single.scan.check();
  assert.equal(single.requests.length,0);
  assert.deepEqual(single.scan.published().days[recapDate].brief,narrative);
});

test('one umbrella project can keep different lines of work separate across batches',async()=>{
  const rows=Array.from({length:36},(_,i)=>({id:'r'+i,sources:[{ref:'task:'+i,
    at,module:'projects',title:i%2?'门禁工程':'客户端开发',detail:'安排复测',projectName:'园区更新',projectId:'p'}]}));
  const facts=rows.flatMap(r=>r.sources);
  const {pages}=briefPages(recapDate,rows,facts);
  let merged=0;
  const result=await composeBriefPages(recapDate,pages,rows,facts,async prompt=>{
    const data=JSON.parse(prompt.split('\n').at(-1));
    if(data.consolidate==='project')merged++;
    const titles=new Map(data.tasks.map(([n,title])=>[n,title]));
    return {topics:['门禁工程','客户端开发'].map(title=>({title,summary:'安排复测。',highlight:'复测',kind:'work',
      coverage:data.groups.filter(g=>titles.get(g.facts[0])===title).map(g=>({group:g.id,mention:title}))}))};
  });
  assert.equal(merged,1);
  assert.equal(result.topics.length,2);
  for(const topic of result.topics)
    assert.deepEqual(topic.rowIds,rows.filter(r=>r.sources[0].title===topic.title).map(r=>r.id));
});

test('a long list or an ungrounded mention is retried with explicit advice to use a shared project name', async()=>{
  const rows=Array.from({length:30},(_,i)=>({id:'r'+i,sources:[{ref:'task:'+i,
    at,module:'projects',title:'备忘'+i,detail:'路线资料',projectName:'晨风行程',projectId:'trip'}]}));
  const {data}=briefInput(recapDate,rows);
  const coverage=data.groups.map(g=>({group:g.id,mention:'晨风行程'}));
  const topic={title:'晨风行程',summary:'整理了路线资料。',highlight:'路线资料',kind:'work',coverage};
  for(const invalid of [{...topic,summary:'整理了路线资料，'+'重复内容'.repeat(16)+'。'},
    {...topic,coverage:coverage.map(pair=>pair.group===1?{group:1,mention:'并无此词'}:pair)}]){
    let calls=0;
    const result=await composeDailyBrief(data,async prompt=>{
      if(!calls++)return {topics:[invalid]};
      assert.match(prompt,/共同关键词|共同使用原项目名/);
      return {topics:[topic]};
    });
    assert.equal(calls,2);
    assert.equal(result.topics[0].rows.length,30);
  }
});

test('deletion clears agenda and derived summaries by ID while preserving audit records and unrelated entries', () => {
  const before = {
    project:{id:'p',name:'画展'}, tasks:{t:{id:'t',title:'布展'}},
    plans:[{id:'x',completedAt:noteAt,title:'布展'},{id:'y',completedAt:noteAt,title:'布展'}],
    collaboration:{
      tasks:{t:{taskId:'t',title:'布展'}},
      checkpoints:[{key:'t',id:'c',at:noteAt,completed:['展厅']}],
      submissions:[{key:'t',id:'s',at:noteAt}],reviews:[{key:'t',submissionId:'s',id:'r',at:noteAt,verdict:'accepted'}],
    },
  };
  const after = structuredClone(before);
  after.deletedTasks={t:{task:after.tasks.t}};
  delete after.tasks.t;
  after.plans[0].cancelled=true;
  const prefixes=removedProjectActivity(before,after);
  assert.deepEqual(prefixes,['task:p:t','plan:p:x','checkpoint:p:c','submission:p:s','review:p:r']);
  assert.deepEqual(removedProjectActivity(after,after),[]);
  assert.deepEqual(dailyFacts(day,{notes:[]},[after],[],localDate).map(f=>f.ref),['plan:p:y:complete']);
  assert.equal(after.collaboration.reviews.length,1);
  const removed=removedNoteActivity([{id:'n',todos:[{id:'t',progress:[{id:'progress'}]},{id:'t:2'}],expansions:[{id:'a'}]}],
    [{id:'n',todos:[{id:'t:2'}],expansions:[]}]);
  const refs=['task:p:t:start','plan:p:x:complete','checkpoint:p:c','note-todo:n:t','note-progress:n:progress','note-answer:n:a','note-outcome:n:t','note:n','task:q:t','note-todo:n:t:2'];
  const rows=refs.map(ref=>({sources:[{ref,module:'notes'}]}));
  const raw=JSON.stringify({days:{[day]:{date:day,rows,agenda:[{key:'note:n:t'},{key:'note:n:t:2'}],brief:{}}},reports:{'2026-12':{}}});
  const saved=JSON.parse(stripActivitySources(raw,prefixes,removed));
  assert.deepEqual(saved.days[day].rows,rows.slice(-3));
  assert.deepEqual(saved.days[day].agenda,[{key:'note:n:t:2'}]);
  assert.equal(saved.days[day].brief,undefined);
  assert.deepEqual(saved.reports,{});
});
