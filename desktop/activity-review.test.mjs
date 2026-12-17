import assert from 'node:assert/strict';
import test from 'node:test';
import { briefInput, briefLimit, readDailyBrief } from './app/daily-brief.mjs';
import { createActivityReview, dailyFacts, monthlyMetrics, stripActivitySources, validateGroups } from './app/activity-review.mjs';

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
      ] } : request.outputSchema.properties.pending ? {work:'修改项目稿并梳理流程。', result:'完成第一部分。', pending:'',
          coverage:[{group:0,mention:'项目稿'},{group:1,mention:'梳理流程'}],
          highlights:{work:'修改项目稿',result:'完成第一部分',pending:''}}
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
    assert.equal(scan.published().days[day].brief.result, '完成第一部分。');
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
  const good={work:'沟通了评审时间，梳理了演示手册和场地路线。',result:'取得了算力报价。',pending:'',
    highlights:{work:'评审时间',result:'算力报价',pending:''},
    coverage:['评审','演示手册','场地','算力报价'].map((mention,group)=>({mention,group}))};
  const options={online:()=>available,readLibrary:()=>({notes}),
    extraFacts:()=>[{ref:'task:p:t:event:1',title:'算力报价',detail:'任务公开回复 · 算力报价',at}],
    assist:async (req,reply)=>{
      assert.doesNotMatch(req.prompt,/旧的会议|旧结论/);
      const data=JSON.parse(req.prompt.split('\n').at(-1));
      if(req.outputSchema.properties.groups) {
        assert.equal(data.evidence.length,4);
        return reply(req,{groups:good.coverage.map(({mention})=>({title:mention,progress:'已记录'+mention,
          target:-1,facts:data.evidence.filter(f=>f.title.includes(mention)).map(f=>f.index)}))});
      }
      assert.equal(data.groups.length,4);
      assert.ok(req.outputSchema.properties.coverage);
      if(!round++)return reply(req,{...good,work:'沟通了评审时间。'});
      return reply(req,good);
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
  assert.equal(updated.brief.work,good.work);
  assert.equal(updated.rows.length,4);
  assert.equal(updated.brief.coverage,undefined);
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
