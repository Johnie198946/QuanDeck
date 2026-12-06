import assert from 'node:assert/strict';
import { noteDispatchPictureChoices, noteDispatchFileChoices } from '../src/data/noteDispatchPictures';
import { projectKnowledgeCandidates } from '../src/data/projectKnowledgeCandidates';
import { buildKnowledgeIndex, buildNoteGraph, buildPersonalNoteGraph, knowledgeRelations, recommendKnowledge, searchKnowledge } from '../src/data/knowledgeIndex';
import { makeSelection, locateSelection, noteLinks, sharedNoteText, emptyKnowledge, parseKnowledge, updateNote, type KnowledgeNote } from '../src/data/knowledgeNotes';
import { readingTextUpdates } from '../ui/workbench/readingUpdates';
import { scheduleEntries } from '../src/data/agendaSchedule';
import { directPlace, manualPlace, searchOnline } from '../ui/workbench/placeSuggestions';
import { itineraryLink, itineraryUrl, notePlaces, preferredReadingLocation, setNoteItinerary } from '../ui/workbench/readingPlace';
import { exploreNoteLayers } from '../src/data/personalNoteGraph';
import { collectNoteSelection, fileNoteQuote, createScheduleTodo, readKnowledge, saveNoteCover, saveNoteGraphLinks } from '../src/data/knowledgeStore';
import { eraseKnowledgeNote } from '../src/data/deleteKnowledgeNote';
import { createEmptySnapshot } from '../src/data/projectStorage';

const at = '2025-11-24T12:00:00Z';
function note(id: string, title: string, body: string): KnowledgeNote {
  return { id, title, body, createdAt: at, updatedAt: at, revision: 1, attachments: [], expansions: [], history: [] };
}
const first = note('a', '京都红叶路线', '12 月出行，安排京都红叶路线。\n预算：3000 元\n链接 https://example.test/kyoto');
const other = note('b', '京都红叶路线备选', '京都红叶路线。\n预算：5000 元\n链接 https://example.test/kyoto');
const actual = createEmptySnapshot({ id: 'water', name: '地下水治理', description: '在地下水治理方案核对预算' });
actual.project.createdAt = at;
const ignore = createEmptySnapshot({ id: 'later', name: '地下水治理方案 · 新版', description: '新资料' });
ignore.project.createdAt = '2026-03-12T10:00:00Z';
const library = emptyKnowledge();
library.notes = [first, other, { ...note('old', '海边潮汐', '海鸥和潮汐'), archivedAt: at }, note('title', '标题即笔记', '')];
const index = buildKnowledgeIndex(library, [actual, ignore]);
assert.deepEqual(searchKnowledge(index, '帮我找去年做过的地下水治理方案', 20, 2026).map(item => item.projectId), ['water']);
assert.deepEqual(searchKnowledge(index, '京都红叶路线').map(item => item.noteId).sort(), ['a', 'b']);
assert.equal(searchKnowledge(index, '海边潮汐')[0].noteId, 'old');
assert.ok(recommendKnowledge(index, '想研究京都红叶路线').some(source => source.noteId === 'a'));
assert.equal(recommendKnowledge(index, '安排一项完全不同的说明').length, 0);
const relation = knowledgeRelations(first, index, library)[0];
assert.equal(relation.kind, '冲突');
assert.deepEqual(relation.evidence.slice(0, 2), ['预算：3000 元', '预算：5000 元']);
assert.equal(knowledgeRelations(other, index, library)[0].evidenceKey, relation.evidenceKey);
const graph = buildNoteGraph(library);
assert.deepEqual(graph.notes.map(item => item.id), ['a', 'b', 'old', 'title']);
assert.equal(graph.edges.length, 1, 'one edge per pair and isolated nodes remain present');
assert.equal(graph.edges[0].relation.evidenceKey, relation.evidenceKey);
library.decisions.push({ evidence: relation.evidenceKey, result: 'dismissed', at });
assert.equal(knowledgeRelations(first, index, library).length, 0);
assert.equal(knowledgeRelations(other, index, library).length, 0);
assert.equal(buildNoteGraph(library).edges.length, 0);
assert.equal(buildNoteGraph(library, true).edges.length, 1);
const busy = { ...emptyKnowledge(), notes: Array.from({ length: 12 }, (_, i) => note('related-' + i, '地点 ' + i, '共享线索 https://example.test/one')) };
assert.equal(buildNoteGraph(busy).edges.length, 66, 'all pairs with evidence, including beyond old 8-edge cutoff');
const unrelated = { ...emptyKnowledge(), notes: [
  note('woods', '森林栖息地', '链接 https://example.test/wood\n预算：3000 元'),
  note('chem', '化学课程', '链接 https://example.test/chem\n预算：7000 元'),
] };
assert.equal(buildNoteGraph(unrelated).edges.length, 0, 'a host name and generic budget terms are not evidence of a conflict');
const screenshotNotes = { ...emptyKnowledge(), notes: [
  note('home', '首页问题', '如图，奇怪。![image.png](attachment:one)'),
  note('editor', '编辑器问题记录', '截图很奇怪。![image.png](attachment:two)'),
] };
assert.equal(buildNoteGraph(screenshotNotes).edges.length, 0, 'image placeholders and generic feedback do not establish a relationship');
const revision = updateNote(first, { title: first.title, body: first.body.replace('3000', '4500') }, '2026-11-24T12:00:00Z');
assert.equal(revision.revision, 2);
assert.deepEqual(revision.history, first.history);
assert.deepEqual(revision.changes, [{ at: '2026-11-24T12:00:00Z', field: '正文', before: '30', after: '45' }]);
const multiple = updateNote({ ...first, body: '首行\n删除这一行\n锚点甲\n预算200元\n锚点乙' },
  { title: first.title, body: '首行\n锚点甲\n预算300元\n锚点乙\n新加一行' }, '2026-11-24T12:00:00Z');
assert.deepEqual(multiple.changes?.map(change => [change.before, change.after]), [['删除这一行', ''], ['2','3'], ['', '新加一行']]);
assert.equal(knowledgeRelations(revision, index, library)[0].kind, '冲突', 'changed evidence can reappear');
// The reader uses the text present when the user opened the note, including
// across idle saves, navigation away and a later visit after reopening the app.
{
  let draft = note('personal', '未命名', '');
  const save = (visit: string, body: string, title = draft.title) => {
    draft = updateNote(draft, { title, body, editVisit: visit }, at);
  };
  const updates = () => readingTextUpdates(draft, draft.changes ?? []);
  save('create', '预算100元', '出游计划');
  save('create', '预算200元');
  save('create', '预算200元\n路线甲', '行程');
  assert.deepEqual(updates(), [], 'first writing and multiple idle saves have no update badges');
  save('reopen', draft.body + '\n新增草稿');
  save('reopen', draft.body.replace('新增草稿', '新增终稿') + '\n![截图](attachment:test)');
  assert.deepEqual(updates(), [], 'new paragraphs, edits to them and pictures are additions');
  save('reopen', draft.body.replace('200', '300'));
  assert.deepEqual(updates().map(({before, text}) => [before,text]), [['2','3']]);
  const pin = updates()[0].ranges![0];
  assert.equal(draft.body.slice(pin.start, pin.end), '3');
  save('reopen', draft.body.replace('300','200'));
  assert.deepEqual(updates(), [], 'undo to entry text removes an update');
  save('third', draft.body.replace('路线甲','路线乙'));
  assert.deepEqual(updates().map(({before, text}) => [before,text]), [['甲','乙']]);
  save('fourth', draft.body.replace('新增终稿\n',''));
  assert.ok(updates().some(u => u.before?.includes('新增终稿') && !u.text), 'old deletion survives reopening');
  const legacy = note('legacy', '笔记', '甲新版');
  legacy.changes = [{at,field:'标题',before:'未命名',after:'笔记'}, {at,field:'正文',before:'',after:'甲旧版'},
    {at,field:'附件',before:'',after:'截图.png'}, {at,field:'正文',before:'旧',after:'新'}];
  assert.deepEqual(readingTextUpdates(legacy, legacy.changes).map(u=>u.text), ['新']);
  draft = note('mixed', '笔记', '甲');
  save('visit', '乙\n附加段落');
  assert.deepEqual(updates().map(u => [u.before,u.text]), [['甲','乙']]);
  save('visit', draft.body.replace('附加', '新写的'));
  assert.deepEqual(updates().map(u => [u.before,u.text]), [['甲','乙']]);
  draft = note('duplicate', '笔记', '预算100\n预算100');
  save('visit', '预算100\n预算200', '笔记');
  save('next', '其他200\n预算100\n预算200', '笔记');
  assert.deepEqual(updates()[0].ranges?.map(r => r.start), [draft.body.lastIndexOf('200')]);
}
const selected = makeSelection(first.body, 8, 14);
assert.equal(locateSelection('新增：' + first.body, selected), selected.offset + 3);
assert.equal(locateSelection('已经重写', selected), undefined);
assert.deepEqual(noteLinks('来源 https://example.test/path。https://user:pass@example.test'), ['https://example.test/path']);
console.log('Knowledge: cross-project search, full note graph, prior archive visibility, isolated notes, evidence-scoped decisions and revision anchors passed');

const agentLibrary = emptyKnowledge();
agentLibrary.notes = [first, other];
const suggestion = {
  from: first.id, to: other.id, fromRevision: 1, toRevision: 1, provider: 'codex', label: '列出备选预算',
  explanation: '第二篇给出了更高的备选预算。', fromQuote: '预算：3000 元', toQuote: '预算：5000 元',
};
agentLibrary.agentGraph = { provider:'codex', at, notes:agentLibrary.notes.map(({id,revision})=>({id,revision})), edges:[suggestion] };
const generated = buildNoteGraph(agentLibrary).edges[0];
assert.equal(generated.relation.agent?.explanation,suggestion.explanation);
assert.equal(generated.relation.kind,'冲突','local fact conflict should stay visible on a model-enriched edge');
agentLibrary.decisions = [{ evidence:relation.evidenceKey, result:'dismissed', at }];
assert.equal(buildNoteGraph(agentLibrary).edges.length,0,'AI does not reintroduce an ignored local evidence pair');
assert.equal(buildNoteGraph(agentLibrary,true).edges[0].relation.evidenceKey,relation.evidenceKey,'restoring uses the original decision identity');
agentLibrary.decisions[0].result='accepted';
assert.equal(buildNoteGraph(agentLibrary).edges.length,1);
agentLibrary.decisions=[];
agentLibrary.notes[0]={...first,revision:2};
assert.equal(buildNoteGraph(agentLibrary).edges[0].relation.agent,undefined,'edited note invalidates the semantic suggestion while retaining independent local evidence');

const groupLibrary = emptyKnowledge();
groupLibrary.notes = [note('route','运营经验','按排队长度切换'), note('travel','旅行草稿','在拥堵时改道'), note('weather','天气限制','雨天只去室内'), note('inside','笔记内部','周一开放。周一闭馆。')];
const groupAnchor = (noteId: string, start = 0, end = 3) => ({noteId, revision:1, source:'body', start, end, origin:'用户记录'});
groupLibrary.agentGraph = {provider:'codex', at, notes:groupLibrary.notes.map(({id,revision})=>({id,revision})), reasoning:{version:2}, edges:[
  {...suggestion, from:'route', to:'route', evidenceKey:'combined', category:'创新', anchors:[
    groupAnchor('route',0,2), groupAnchor('route',2,4), groupAnchor('travel'), groupAnchor('weather'),
  ]},
  {...suggestion, from:'inside', to:'inside', evidenceKey:'internal', category:'矛盾', anchors:[
    groupAnchor('inside',0,4), groupAnchor('inside',5,9),
  ]},
]};
const multi = buildNoteGraph(groupLibrary);
assert.equal(multi.edges.length, 2, 'one logical finding for each evidence key');
assert.deepEqual(multi.edges[0].members, ['route','travel','weather'], 'additional notes participate even when the first two atoms are from one note');
assert.deepEqual(multi.edges[1].members, ['inside']);
assert.equal(multi.edges[0].relation.evidence.length, 4);
for (const id of ['route','travel','weather']) assert.deepEqual(multi.adjacency.get(id), [multi.edges[0]]);
assert.deepEqual(multi.adjacency.get('inside'), [multi.edges[1]]);
groupLibrary.decisions = [{evidence:'combined', result:'dismissed', at}];
assert.deepEqual([...buildNoteGraph(groupLibrary).adjacency.keys()], ['inside']);
assert.deepEqual([...buildNoteGraph(groupLibrary,true).adjacency.keys()], ['route','travel','weather','inside']);
groupLibrary.notes[2].revision++;
assert.equal(buildNoteGraph(groupLibrary,true).edges.length, 1, 'stale third source suppresses the whole finding');

const draftLibrary = emptyKnowledge();
draftLibrary.notes = [first, other, {...first,id:'archived',archivedAt:at}];
draftLibrary.inspirationCanvas = {links:[],nodes:[{noteId:'route-card',x:0,y:0,
  idea:{title:'红叶客流安排',detail:'京都清晨先走人多的步道。',origin:'manual'}}]};
const candidates = projectKnowledgeCandidates(draftLibrary, [], '按附件准备\n京都红叶步道摄影');
assert.ok(candidates.find(row=>row.id==='idea:route-card')?.excerpt.includes('清晨'));
assert.ok(candidates.find(row=>row.id==='note:a')?.excerpt.includes('京都'));
assert.ok(!candidates.some(row=>row.id==='note:archived'));
assert.deepEqual(projectKnowledgeCandidates(draftLibrary, [], '  '),[]);
assert.deepEqual(new Set(projectKnowledgeCandidates(draftLibrary, [], '项目目标 参考材料').map(row=>row.id)),
  new Set(['note:a','note:b','idea:route-card']), 'a small personal library reaches the Agent even with no useful search terms');

const festival = emptyKnowledge();
festival.notes = [note('gate','分散观众入场','根据各入口排队人数安排观众入场。'),
  note('router','备用节点切换','服务拥塞时将后续请求送至空闲实例。'),
  note('music','钢琴指法','拇指按住白键。'),
  ...Array.from({length:20},(_,i)=>note('album'+i,'图册 '+i,'森林深处')),];
festival.agentGraph = {provider:'codex',at,reasoning:{version:2},notes:festival.notes.map(({id,revision})=>({id,revision})),edges:[
  {...suggestion,from:'gate',to:'router',evidenceKey:'approved-application'},
  {...suggestion,from:'gate',to:'music',evidenceKey:'rejected-analogy'},
]};
festival.decisions = [{evidence:'approved-application',result:'accepted',at},{evidence:'rejected-analogy',result:'dismissed',at}];
const deliveries = createEmptySnapshot({id:'ops',name:'归档工作'});
deliveries.outputs = Object.fromEntries(Array.from({length:24},(_,i)=>['v'+i,{id:'v'+i,taskId:'gate',title:'入场交付 '+i,body:'分散观众入场',
  links:[],createdAt:at,updatedAt:at,origin:'agent' as const,status:'published' as const}]));
const festivalPool = projectKnowledgeCandidates(festival,[deliveries],'分散观众入场');
assert.ok(festivalPool.some(row=>row.id==='note:router'),'approved link admits a method with different vocabulary');
assert.ok(!festivalPool.some(row=>row.id==='note:music'),'do not seed a dismissed relationship through fallback');
assert.ok(festivalPool.some(row=>row.id.startsWith('note:album')),'reserve room to discover new associations');
assert.ok(festivalPool.some(row=>row.id.startsWith('ops:output:')));
assert.ok(festivalPool.filter(row=>row.id.startsWith('ops:output:')).length<=4);
assert.ok(festivalPool.length<=18);

// A plain caption can refer to a neighboring picture, but must not silently send another section.
{
  const top = '![成果](attachment:screen-a)', bottom = '![示例](attachment:screen-b)';
  const caption = '如图对应帮你管的成果，我想继续开发';
  const choices = (body:string, quote:string) => {
    const source = note('caption','成果继续开发',body);
    source.attachments = ['screen-a','screen-b','unreferenced'].map(id => ({id,name:'image.png',size:123,type:'image/png'}));
    const offset = body.indexOf(quote);
    return noteDispatchPictureChoices(source,makeSelection(body,offset,offset+quote.length));
  };
  const selected = (body:string,quote:string) => choices(body,quote).suggested.map(file=>file.id);
  assert.deepEqual(selected([top,'',caption].join('\n'),caption),['screen-a']);
  assert.deepEqual(selected(['',top,'',caption].join('\n'),caption),['screen-a']);
  assert.deepEqual(selected([caption,'',bottom].join('\n'),caption),['screen-b']);
  assert.deepEqual(selected([top,'',caption].join('\n'),'继续开发'),['screen-a']);
  assert.deepEqual(selected([top,'',caption,'',bottom].join('\n'),caption),[]);
  const ambiguous = choices([top,'',caption,'',bottom].join('\n'),caption);
  assert.ok(ambiguous.needsChoice);
  assert.deepEqual(ambiguous.options.map(file=>file.id),['screen-a','screen-b']);
  assert.deepEqual(selected([top,'请参考下方截图','',bottom].join('\n'),'请参考下方截图'),['screen-b']);
  assert.deepEqual(selected([top,'', '根据上图改动',bottom].join('\n'),'根据上图改动'),['screen-a']);
  const distant = choices([top,'另一段说明','',caption].join('\n'),caption);
  assert.ok(distant.needsChoice && !distant.suggested.length);
  assert.deepEqual(distant.options.map(file=>file.id),['screen-a']);
  assert.deepEqual(selected(['1. 另一个任务',top,'','2. '+caption].join('\n'),caption),[]);
  assert.deepEqual(selected([top,'帮你记需要支持原图复制'].join('\n'),'帮你记需要支持原图复制'),[]);
  assert.deepEqual(selected([top,'继续做'+bottom].join('\n'),bottom),['screen-b']);
  assert.ok(choices(caption,caption).needsChoice);
}

{
  const body='整理价格 [预算](attachment:cost)\n供应商 [合同](attachment:contract)';
  const docs=note('file-selection','文件选择',body);
  docs.attachments=[{id:'cost',name:'成本.xlsx',type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',size:12},
    {id:'contract',name:'合同.pdf',type:'application/pdf',size:14}];
  for(const end of [4,body.indexOf('\n')+1]) {
    const choices=noteDispatchFileChoices(docs,makeSelection(body,0,end));
    assert.deepEqual(choices.suggested.map(item=>item.id),['cost']);
    assert.deepEqual(choices.options.map(item=>item.id),['cost','contract']);
    assert.equal(choices.needsChoice,false);
  }
  assert.deepEqual(noteDispatchPictureChoices(docs,makeSelection(body,0,4)).options,[]);
}

async function personalGraphs() {
  const library = emptyKnowledge();
  library.notes = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(id => note(id, '同名笔记', '同一资料 https://example.test/shared'));
  assert.ok(buildNoteGraph(library).edges.length > 0);
  assert.equal(buildPersonalNoteGraph(parseKnowledge(JSON.stringify(library))).edges.length, 0,
    'existing automatic relations remain global until linked explicitly');
  library.manualGraphLinks = [['c','a'], ['a','b'], ['a','c'], ['c','d'], ['b','d'], ['d','e'], ['e','f']];
  const graph = buildPersonalNoteGraph(library);
  assert.equal(graph.edges.length, 6, 'one undirected edge for duplicate and reverse pairs');
  assert.ok(graph.edges.every(edge => edge.relation.manual && !edge.relation.agent));
  const firstLayer = exploreNoteLayers(graph, 'a', 1);
  assert.deepEqual(firstLayer.layerCounts, [2, 1, 1]);
  assert.deepEqual([...firstLayer.ids], ['a', 'b', 'c']);
  assert.equal(firstLayer.nextCount, 1);
  assert.deepEqual(exploreNoteLayers(graph, 'a', 2).paths.get('d'), ['a', 'b', 'd']);
  assert.deepEqual(exploreNoteLayers(graph, 'a', 3).paths.get('e'), ['a', 'b', 'd', 'e']);
  assert.ok(!exploreNoteLayers(graph, 'a', 3).paths.has('f'), 'fourth hop stays outside the scope');
  assert.equal(exploreNoteLayers(graph, 'a', 3).nextCount, 0);
  assert.deepEqual(exploreNoteLayers(graph, 'g', 1).paths.get('g'), ['g']);
  assert.equal(exploreNoteLayers(graph, 'gone', 2).ids.size, 0);
  const b = library.notes.find(n => n.id === 'b')!;
  b.archivedAt = at;
  assert.deepEqual(exploreNoteLayers(buildPersonalNoteGraph(library), 'a', 2).paths.get('d'), ['a', 'c', 'd']);
  assert.equal(exploreNoteLayers(buildPersonalNoteGraph(library), 'b', 3).ids.size, 0);
  delete b.archivedAt;
  assert.deepEqual(buildPersonalNoteGraph(library).adjacency.get('b')?.length, 2, 'unarchiving restores existing links');
  eraseKnowledgeNote(library, 'd');
  assert.ok(!library.manualGraphLinks.some(pair => pair.includes('d')), 'deleting a note clears all incident links');
  assert.throws(() => parseKnowledge(JSON.stringify({...library, manualGraphLinks: [['a','a']]})), /手动关联/);

  library.manualGraphLinks = [['a','b'], ['e','f']];
  const persistedNotes = JSON.stringify(library.notes);
  let raw = JSON.stringify(library);
  let writes = 0;
  const host = {
    readKnowledge: async () => raw,
    compareKnowledge: async (expected: string, value: string, reason?: string) => {
      assert.equal(reason, 'manual-graph-links', 'manual changes opt out of background Agent review');
      if (writes++ === 0) {
        const concurrent = parseKnowledge(raw);
        concurrent.manualGraphLinks!.push(['a', 'g']);
        raw = JSON.stringify(concurrent);
        return false;
      }
      assert.equal(expected, raw);
      raw = value;
      return true;
    },
  };
  Object.defineProperty(globalThis, 'window', {configurable:true, value:Object.assign(new EventTarget(), {quandeckDesktop:host})});
  const edited = await saveNoteGraphLinks('a', ['b'], ['c', 'c']);
  assert.deepEqual(edited.manualGraphLinks, [['e','f'], ['a','g'], ['a','c']], 'batch keeps a concurrent link and another graph');
  assert.equal(JSON.stringify(edited.notes), persistedNotes, 'manual edits preserve note contents, timestamps and revisions');
  assert.equal(writes, 2, 'the picker retried the whole change atomically');
  const retained = raw;
  await saveNoteGraphLinks('c', [], ['a']);
  assert.equal(raw, retained, 'saving the reciprocal relation is idempotent');
  await assert.rejects(saveNoteGraphLinks('a', ['c'], ['d', 'g']), /删除或归档/);
  await assert.rejects(saveNoteGraphLinks('d', [], ['a']), /删除或归档/);
  await assert.rejects(saveNoteGraphLinks('a', [], ['a']), /其他笔记/);
  assert.equal(raw, retained, 'a stale picker with a deleted target changes no links');
}
async function desktopNoteFlows() {
  let raw = JSON.stringify({ ...emptyKnowledge(), notes: [note('a', '第一篇', '正文'), note('b', '第二篇', '')] });
  const host = {
    readKnowledge: async () => raw,
    compareKnowledge: async (expected: string, next: string) => {
      if (expected !== raw) return false;
      raw = next;
      return true;
    },
  };
  Object.defineProperty(globalThis, 'window', {configurable:true, value:Object.assign(new EventTarget(), {quandeckDesktop:host})});
  const passage = makeSelection('正文',0,2);
  const projectA = {id:'collection-a', name:'项目甲'}, projectB = {id:'collection-b', name:'项目乙'};
  await collectNoteSelection([projectA,projectB,projectA], 'a', passage, '正文');
  const savedBatch = raw;
  await collectNoteSelection([projectB,projectA], 'a', passage, '正文');
  assert.equal(raw,savedBatch,'saving the same selection again preserves both records and timestamps');
  const favorites = (await readKnowledge()).notes[0].records!;
  assert.deepEqual(favorites.map(row=>[row.project?.id,row.body]).sort(), [['collection-a','正文'],['collection-b','正文']]);
  await assert.rejects(collectNoteSelection([projectA,projectB], 'a', makeSelection('旧内容',0,3),'旧内容'), /原文刚有变化/);
  assert.equal(raw,savedBatch,'a stale selection must leave all destination collections intact');
  const legacy = {id:'previous-collection',name:'旧收藏项目'};
  await fileNoteQuote(legacy.id,'a',0,'正文');
  const oldCollection = raw;
  await collectNoteSelection(legacy,'a',passage,'正文');
  assert.equal(raw,oldCollection,'an existing filed passage is not added as a second record');
  const choice = {id:'local-'+'a'.repeat(64), url:'data:image/webp;base64,UklGRg=='};
  await saveNoteCover('a', undefined, choice);
  await saveNoteCover('b', undefined, choice);
  assert.deepEqual((await readKnowledge()).coverImages, {[choice.id]:choice.url});
  await assert.rejects(saveNoteCover('a', undefined, {id:'mist-1',url:'packaged.webp'}), /其他窗口/);
  await saveNoteCover('a', choice.id, {id:'mist-1',url:'packaged.webp'});
  const both = await readKnowledge();
  assert.equal(both.notes[0].coverId,'mist-1');
  assert.equal(both.coverImages?.[choice.id],choice.url);
  eraseKnowledgeNote(both,'b');
  assert.equal(both.coverImages?.[choice.id],undefined);
  await saveNoteCover('b', choice.id);
  assert.equal((await readKnowledge()).coverImages?.[choice.id],undefined);
  const fresh = note('new-cover-note', '未命名', '');
  const preset = {id:'mist-2',url:'packaged.webp'};
  await saveNoteCover(fresh.id,undefined,preset,fresh);
  const stored = await readKnowledge();
  assert.equal(stored.notes.find(item=>item.id===fresh.id)?.coverId, preset.id);
  assert.equal(fresh.coverId,undefined, 'choosing a cover does not mutate the fresh draft');
  eraseKnowledgeNote(stored, fresh.id);
  raw = JSON.stringify(stored);
  await assert.rejects(saveNoteCover(fresh.id,undefined,preset,fresh), /已不存在/);
  assert.ok(!(await readKnowledge()).notes.some(item=>item.id===fresh.id), 'a stale cover picker cannot recreate a deleted note');
  await Promise.all([createScheduleTodo('书店走访','2026-12-01','09:30','Asia/Shanghai'), createScheduleTodo('签收样本','2026-12-01','','Asia/Shanghai')]);
  const loaded = await readKnowledge();
  const daily = loaded.notes.filter(item => item.title === '日程待办 · 2026-12-01');
  assert.equal(daily.length,1);
  assert.deepEqual(daily[0].todos?.map(todo => daily[0].body.split('\n')[todo.lineIndex]),['书店走访','签收样本']);
  const rows = scheduleEntries(loaded.notes,[]);
  assert.deepEqual(rows.map(row => 'noteId' in row && row.noteId),[daily[0].id,daily[0].id]);
  assert.equal(new Date(rows[0].at).toISOString(),'2026-12-01T01:30:00.000Z');
  assert.ok(rows[1].dayEnd);
  const savedAnswers = [{question:'历史问题',answer:'保留的回答',previewInBody:false},{question:'正文问题',answer:'附在正文的回答',previewInBody:true}];
  assert.equal(sharedNoteText('正文',savedAnswers),'正文\n\n历史问题\n保留的回答\n\n正文问题\n附在正文的回答');
  const originalFetch = globalThis.fetch;
  let requests = 0;
  try {
    globalThis.fetch = async (input, options) => {
      requests++;
      const url = new URL(String(input));
      assert.equal(url.origin,'https://photon.komoot.io');
      assert.deepEqual([...url.searchParams],[['q','地图测试'],['limit','7']]);
      assert.equal(options?.credentials,'omit');
      return Response.json({features:[{geometry:{type:'Point',coordinates:[116.4,39.9]},properties:{name:'地图测试'}}]});
    };
    const local = manualPlace('线下手动地点').place;
    const pinned = directPlace('39.90, 116.40').choice!.place;
    const markdown = '[行程](<'+itineraryUrl({stops:[local,pinned],roadTrip:false},'trip-test')+'>)';
    assert.deepEqual(notePlaces(markdown).map(stop=>[stop.label,stop.lat,stop.lon]),[[local.label,undefined,undefined],[pinned.label,39.90,116.40]]);
    const oldBody = '展览使用东门入场。\n\n![截图](attachment:abc)';
    const route = {id:'header-trip', stops:[local], roadTrip:false};
    const updated = { ...route, stops:[pinned] };
    const configured = setNoteItinerary(oldBody,{},route);
    assert.equal(configured, oldBody+'\n\n'+itineraryLink(route));
    const previous = preferredReadingLocation('header-note', configured);
    assert.equal(setNoteItinerary(configured,previous,updated), oldBody+'\n\n'+itineraryLink(updated));
    assert.equal(setNoteItinerary(configured,{},route),configured,'a retry must not add the location twice');
    assert.throws(()=>setNoteItinerary(oldBody,previous,updated), /原地点已变化/);
    for (const oldLink of ['[店铺](<https://maps.apple.com/?q=shop> "预览卡片")','<https://maps.apple.com/?q=shop>','https://maps.apple.com/?q=shop']) {
      const imported = oldBody+'\n\n'+oldLink;
      assert.equal(setNoteItinerary(imported,preferredReadingLocation('imported',imported),route), configured);
    }
    assert.equal(requests,0);
    assert.equal((await searchOnline('地图测试',new AbortController().signal))[0].place.lat,39.9);
    assert.equal(requests,1);
  } finally {globalThis.fetch=originalFetch;}
}
void personalGraphs().then(desktopNoteFlows).then(() => console.log('Personal graphs, desktop note covers, daily todo links, all saved answers and explicit online/local place flows passed'));
