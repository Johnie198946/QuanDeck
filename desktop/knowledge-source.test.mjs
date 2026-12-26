import test from 'node:test';
import assert from 'node:assert/strict';
import { relayNoteQuestion, isPublicAddress, publicKnowledgeUrl, readableKnowledgeText, readPublicKnowledgeSource } from './app/knowledge-source.mjs';
import { configuredAnalysisConnection } from './app/assistant-protocol.mjs';

test('personal source reader accepts only public HTTPS addresses and discards query tokens', () => {
  for (const candidate of [
    'http://example.com/article', 'https://localhost/doc', 'https://server.internal/article',
    'https://127.9.0.1/', 'https://2130706433/', 'https://[::ffff:127.0.0.1]/', 'https://example.com:8443/',
    'https://username:password@example.com/', 'https://example.com/?token=secret'
  ]) assert.throws(() => publicKnowledgeUrl(candidate), candidate);
  assert.equal(publicKnowledgeUrl('https://example.com/article#heading').href, 'https://example.com/article');
  for (const address of ['127.1.1.1','169.254.169.254','10.0.0.4','100.127.255.254','172.30.0.5','192.168.1.1','224.0.0.1','203.0.113.2','::1','::ffff:127.0.0.1','fc00::90','fe80::1','2002:7f00:1::','2001:db8::1']) {
    assert.equal(isPublicAddress(address), false, address);
  }
  assert.equal(isPublicAddress('8.8.8.8'), true);
  assert.equal(isPublicAddress('2606:4700::1111'), true);
});

test('stopping manuscript verification also stops pending public source reads',async()=>{
  const controller=new AbortController();
  let entered;
  const started=new Promise(resolve=>entered=resolve);
  const reading=readPublicKnowledgeSource('https://example.org/article',{
    signal:controller.signal,addressesFor:async()=>[{address:'8.8.8.8'}],
    readPage:(_,__,signal)=>new Promise((resolve,reject)=>{
      entered();
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    }),
  });
  await started;
  controller.abort(Error('cancelled'));
  await assert.rejects(reading,/cancelled/);
});

test('personal source excerpts retain readable citations and strip active markup', () => {
  const payload = '<html><head><title>山野 &amp; 温泉</title><script>malicious words</script></head>' +
    '<body><nav>menu hidden</nav><article><h1>公开旅行指南</h1><p>这篇正文讲述可核对的温泉交通与出行路线。</p>' +
    '<svg><text>evil</text></svg><iframe src="https://example.com"></iframe></article></body></html>';
  const source = readableKnowledgeText('text/html;charset=utf-8', payload);
  assert.equal(source.title, '山野 & 温泉');
  assert.match(source.text, /公开旅行指南\n这篇正文/);
  assert.doesNotMatch(source.text, /malicious words|menu|svg|iframe|evil|example\.com/);
});

test('each redirect checks the resolved destination before connecting', async () => {
  const hosts = [];
  const reads = [];
  const addressesFor = async hostname => {
    hosts.push(hostname);
    return hostname === 'target.example.com'
      ? [{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.8', family: 4 }]
      : [{ address: '8.8.8.8', family: 4 }];
  };
  const readPage = async (url, addresses) => {
    reads.push(url.hostname);
    assert.deepEqual(addresses, [{ address: '8.8.8.8', family: 4 }]);
    return { redirect: 'https://target.example.com/article' };
  };
  await assert.rejects(readPublicKnowledgeSource('https://first.example.com/', { addressesFor, readPage }), /不是公开地址/);
  assert.deepEqual(hosts, ['first.example.com', 'target.example.com']);
  assert.deepEqual(reads, ['first.example.com']);
  await assert.rejects(readPublicKnowledgeSource('https://first.example.com/', {
    addressesFor, readPage: async () => ({ redirect: 'http://address.example.com/' }),
  }), /公开 HTTPS/);
});

const request = { requestId: '00000000-1111-4222-a333-444444444444', noteId: 'new-note',
  question: '只给我译文。', selection: { offset: 6, quote: '  Good morning!\nSee you soon.' } };
const connection = { connectionId: 'my-codex', tool: 'codex' };
const projectId = 'personal-knowledge';
const raw = '  {"answer":"早上好！"}\n';
const receipt = { requestId: request.requestId, projectId, connectionId: connection.connectionId,
  tool:'codex', sourceSessionId:'real-thread', contextPolicy: 'new-isolated-session', toolPolicy: 'read-only-isolated', output: { answer: raw } };

test('new and unsaved notes relay only the exact question and selected text; raw answers stay intact', async () => {
  let calls = 0;
  const result = await relayNoteQuestion({ ...request, publicLinks: ['https://example.org/reference'] }, {
    projectId, connection,
    readSource: () => assert.fail('ordinary questions never read URLs'),
    assist: input => {
      calls++;
      assert.deepEqual(input, { projectId, connectionId: connection.connectionId, tool: 'codex',
        kind: 'note-question', noteThread:{noteId:request.noteId}, requestId: request.requestId, prompt: request.question + '\n\n' + request.selection.quote, timeoutMs: 120000 });
      return receipt;
    },
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, { answer: raw, agentConnectionId:connection.connectionId, sourceIds: ['new-note'] });
});

const webReceipt = {...receipt,toolPolicy:'native-web-search'};

test('desktop idea follow-up sends its selected upstream conclusions as scoped context',async()=>{
  const upstream='已选结论：先查北陆';
  await relayNoteQuestion({...request,notePurpose:'idea',ideaInputContext:upstream},{
    projectId,connection,selectionOnly:true,readLibrary:()=>assert.fail('the note body is never fetched'),
    lookupDirections:()=>assert.fail('upstream conclusions must reach the Agent'),
    assist:input=>{
      assert.ok(input.prompt.includes(request.question));
      assert.ok(input.prompt.includes(request.selection.quote));
      assert.ok(input.prompt.includes(JSON.stringify({upstreamConclusions:upstream})));
      assert.equal(input.noteThread.channel,'idea');
      return webReceipt;
    }
  });
  await assert.rejects(relayNoteQuestion({...request,ideaInputContext:'x'.repeat(12001)},{
    projectId,connection,selectionOnly:true,assist:()=>assert.fail('invalid context must not be sent')
  }),/上游结论过长/);
});

test('desktop selection IPC drops old context fields before reading anything and forwards only the selected project memory',async()=>{
  const canary = 'PRIVATE-SURROUNDING-OR-WHOLE-NOTE';
  const stale = {...request,question:'解释截图路线和 https://example.org',
    ideaContext:{idea:'x',noteBody:canary},surrounding:{before:canary,after:canary,title:canary},
    background:canary,attachmentRefs:[{noteId:canary}],memoryRefs:[{noteId:canary}],workspaceEvidence:{text:canary},usePublicSources:true,publicLinks:[canary]};
  const discussion = {id:'linked',name:'项目',ledger:{project:{id:'linked'},tasks:[{title:'台账条目'}]},blackboard:{tasks:[{title:'黑板条目'}]}};
  for(const linked of [false,true]) {
    await relayNoteQuestion({...stale,...(linked && {discussionProjectId:'linked'})},{
      projectId,connection,selectionOnly:true,readLibrary:()=>assert.fail(),readSource:()=>assert.fail(),
      readAttachment:()=>assert.fail(),readDiscussionProject:id=>{assert.equal(id,'linked');assert.ok(linked);return discussion;},
      assist:input=>{
        assert.equal(input.noteThread.selectionSession,true);
        assert.doesNotMatch(input.prompt,/PRIVATE-SURROUNDING/);
        if (linked) {assert.match(input.prompt,/台账条目/);assert.match(input.prompt,/黑板条目/);}
        else assert.ok(input.prompt.startsWith(stale.question+'\n\n'+stale.selection.quote));
        assert.deepEqual(input.noteLinks,['https://example.org']);
        assert.match(input.prompt,/用自己的网页工具打开/);
        return {...receipt,toolPolicy:'native-web-search',projectId:input.projectId,noteConversation:'resumed',contextPolicy:'resumed-isolated-session'};
      }
    });
  }
});

test('an HTML follow-up sends the selected document version, exact range, quote and user comment to its source Agent', async () => {
  const parent={id:'chosen',question:'生成展会汇报',answer:'已生成汇报',selection:request.selection};
  const mark={document:{name:'展会.html',version:'9'.repeat(64)},start:{path:[2,0],offset:4},
    end:{path:[2,0],offset:8},startOffset:19,endOffset:23,quote:'展会现场',comment:'补充来源'};
  const htmlAnnotationContext='HTML 选段批注\n'+JSON.stringify([mark]);
  const options={projectId,connection,selectionOnly:true,readLibrary:()=>({notes:[{id:request.noteId,expansions:[parent]}]}),
    assist:input=>{assert.ok(input.prompt.includes(htmlAnnotationContext));return webReceipt;}};
  await relayNoteQuestion({...request,parentAnswerId:parent.id,htmlAnnotationContext},options);
  await assert.rejects(relayNoteQuestion({...request,htmlAnnotationContext},options),/HTML 批注无效/);
});

test('short lodging follow-ups keep only the ordered properties of the chosen answer',async()=>{
  const stay={name:'Morning Inn',address:'17 Hill Road'};
  const parent={id:'one',question:'帮我看看',answer:'候选见卡片',selection:request.selection,
    travelCards:[{kind:'places',places:[stay]}]};
  const note={id:request.noteId,expansions:[parent,{...parent,id:'other',travelCards:[{kind:'places',places:[{name:'Excluded Inn'}]}]}]};
  await relayNoteQuestion({...request,question:'还有更好的吗？',parentAnswerId:parent.id},{
    projectId,connection,selectionOnly:true,readLibrary:()=>({notes:[note]}),
    noteStayHistory:cards=>cards?.[0]?.places,
    noteTravelCardInstructions:text=>{
      assert.match(text,/住宿/);
      return 'lodging-comparison';
    },
    assist:input=>{
      assert.match(input.prompt,/Morning Inn/);
      assert.match(input.prompt,/17 Hill Road/);
      assert.match(input.prompt,/lodging-comparison/);
      assert.doesNotMatch(input.prompt,/Excluded Inn/);
      return webReceipt;
    },
  });
});

test('desktop follow-up forwards the chosen answer chain with a fresh Agent session', async () => {
  const parent = {id:'chosen', question:'第一轮问题', answer:'选中的上一轮回答', selection:request.selection};
  const note = {id:request.noteId, expansions:[parent,{...parent,id:'other',answer:'NEIGHBOR-ANSWER'}]};
  await relayNoteQuestion({...request,parentAnswerId:parent.id}, {
    projectId,connection,selectionOnly:true,readLibrary:()=>({notes:[note]}),
    assist: input => {
      assert.match(input.prompt,/第一轮问题/);
      assert.match(input.prompt,/选中的上一轮回答/);
      assert.doesNotMatch(input.prompt,/NEIGHBOR-ANSWER/);
      return webReceipt;
    },
  });
});

test('selected links reach the bound Agent without fetching or marking them as verified', async () => {
  const repo = 'https://github.com/octocat/Hello-World/tree/demo?tab=readme-ov-file#readme';
  const unrelated = 'https://example.net/neighbor';
  const parent = {id:'previous', question:'参考 '+repo, answer:'尝试访问 '+unrelated, selection:request.selection, agentConnectionId:'bound'};
  const note = {id:request.noteId, expansions:[parent]};
  const connection = {connectionId:'bound', tool:'claude'};
  const result = await relayNoteQuestion({...request, question:'继续读这个仓库的源代码。', parentAnswerId:parent.id}, {
    projectId, selectionOnly:true, readLibrary:()=>({notes:[note]}), findConnection:id=>{
      assert.equal(id,'bound'); return connection;
    },
    readSource:()=>assert.fail('QuanDeck must not fetch the link'),
    lookupDirections:()=>assert.fail('A delegated link must not start a local lookup'),
    assist:input=>{
      assert.equal(input.connectionId,'bound');
      assert.deepEqual(input.noteLinks,[repo]);
      assert.match(input.prompt,/打开相关文件正文/);
      assert.ok(input.prompt.includes(repo));
      return {...receipt, tool:'claude', connectionId:'bound', toolPolicy:'native-web-search'};
    },
  });
  assert.equal(result.sources,undefined);
  assert.equal(result.unreadSources,undefined);
  assert.deepEqual(result.sourceIds,[request.noteId]);
});

test('desktop image selections send the selected bytes without inferring adjacent images', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOVz+xkAAAAASUVORK5CYII=', 'base64');
  const quote = '对照正文\n  ![正面](attachment:front)';
  const body = '![背面](attachment:back)\n\n'+quote;
  const payload = {...request,revision:5,question:'这是什么意思？',selection:{offset:body.indexOf(quote),quote}};
  const note = {id:request.noteId,title:'相册',revision:5,body,attachments:['front','back'].map(id=>({id,name:id+'.png',type:'image/png',size:png.length}))};
  const options = {
    projectId,connection,selectionOnly:true,
    readLibrary:()=>({notes:[note]}),
    readAttachment:id=>{assert.equal(id,'front');return png;},
    assist:input=>{
      assert.deepEqual(input.noteImages,['data:image/png;base64,'+png.toString('base64')]);
      return {...webReceipt,noteConversation:'resumed',contextPolicy:'resumed-isolated-session'};
    },
  };
  await relayNoteQuestion(payload,options);
  await assert.rejects(relayNoteQuestion({...payload,revision:4},options),/图片选区或笔记版本已变化/);
});

test('an idea card sends its instruction, complete current note and idea through the ordinary question relay', async () => {
  const ideaContext={
    idea:'第三步应等到两个负责人的反馈。',
    noteTitle:'交接讨论',
    noteBody:'这里是笔记开头。\n'+ '后续记录。'.repeat(2000) +'\n这里是最后一行。',
  };
  const question='评估这个想法';
  const result=await relayNoteQuestion({...request,question,selection:{offset:0,quote:ideaContext.idea},ideaContext},{
    projectId,connection,assist:input=>{
      assert.equal(input.kind,'note-question');
      assert.ok(input.prompt.startsWith(question));
      assert.ok(input.prompt.includes(JSON.stringify(ideaContext)));
      return receipt;
    }
  });
  assert.equal(result.answer,raw);
});

test('only explicitly attached public sources enter the forwarded question', async () => {
  const url = 'https://example.org/a';
  const text = '公共资料';
  const result = await relayNoteQuestion({ ...request, revision: 3, usePublicSources: true,
    publicLinks: [url, 'https://localhost/'] }, {
    projectId, connection,
    readSource: link => { assert.equal(link, url); return { url, title: '资料', text, checkedAt: 'now' }; },
    assist: input => { assert(input.prompt.includes(text)); return receipt; },
  });
  assert.deepEqual(result.sourceIds, ['new-note@3', url]);
  assert.equal(result.sources[0].excerpt, text);
});

test('a reply from another call cannot become the answer to this question', async () => {
  await assert.rejects(relayNoteQuestion(request, { projectId, connection,
    assist: () => ({ ...receipt, requestId: 'other' }) }), /没有收到这次提问/);
});


test('only the selected passage and idea, supplied background and requested parent chain are sent', async () => {
  const note = {id:'other',revision:4,body:'PRIVATE chosen PRIVATE',expansions:[]};
  const parent = {id:'parent',questionRequestId:'earlier',question:'old Q',answer:'old A',selection:{quote:'old quote'}};
  const library = {notes:[note,{id:request.noteId,expansions:[parent,{...parent,id:'unrelated',answer:'UNRELATED'}]}],
    inspirationCanvas:{nodes:[{noteId:'card',idea:{title:'Early trains',detail:'Check transfers',source:{noteId:'idea-source'}}}]}};
  const deps = {projectId,connection,readLibrary:()=>library,assist: input=>{
    assert.match(input.prompt,/chosen/);assert.match(input.prompt,/Check transfers/);assert.match(input.prompt,/my constraint/);
    assert.doesNotMatch(input.prompt,/PRIVATE|old A|UNRELATED/);
    assert.deepEqual(input.noteThread.sourceNoteIds,['other','idea-source']);assert.equal(input.noteThread.parentRequestId,'earlier');assert.match(input.noteThread.history,/old A/);
    assert.doesNotMatch(input.noteThread.history,/UNRELATED/);return {...receipt,contextPolicy:'resumed-isolated-session',noteConversation:'resumed'};
  }};
  const q={...request,parentAnswerId:'parent',background:'my constraint',
    memoryRefs:[{kind:'passage',noteId:'other',revision:4,start:8,end:14},{kind:'idea',nodeId:'card',title:'Early trains',detail:'Check transfers'}]};
  const result=await relayNoteQuestion(q,deps);assert.equal(result.conversationMode,'resumed');assert(result.sourceIds.includes('other@4#8-14'));
  note.revision++;await assert.rejects(relayNoteQuestion(q,deps),/重新选择/);
});


test('the selected provider, its own tool policy, its source session and the question mode must all match',async()=>{
  for(const invalid of [{tool:'claude'},{toolPolicy:'sdk-tools-disabled'},{sourceSessionId:''},{sourceSessionId:42},{sourceSessionId:'   '},{noteConversation:'resumed'},{contextPolicy:'resumed-isolated-session'}]){
    await assert.rejects(relayNoteQuestion(request,{projectId,connection,assist:()=>({...receipt,...invalid})}),/没有收到这次提问/);
  }
});


test('a note can choose its Agent and share surrounding lines; follow-ups stay with that Agent after reordering',async()=>{
  const author={tool:'codex',connectionId:'first-answerer'};
  const neighbor={title:'对比读数',before:'变更前为 18，',after:'，从本周起生效。'};
  const last={id:'accepted',questionRequestId:'author-old',agentConnectionId:author.connectionId,
    question:'新数据是什么？',answer:'32',selection:{quote:'32'},surrounding:neighbor};
  const deps={projectId,connection,findConnection:id=>id===author.connectionId?author:undefined,
    readLibrary:()=>({notes:[{id:request.noteId,expansions:[last]}]}),
    assist:input=>{
      assert.equal(input.connectionId,author.connectionId);
      if (input.noteThread.parentRequestId) {
        assert.deepEqual(JSON.parse(input.noteThread.history)[0].surrounding,neighbor);
        return {...receipt,connectionId:author.connectionId,contextPolicy:'resumed-isolated-session',noteConversation:'resumed'};
      }
      assert.match(input.prompt,/变更前为 18/);
      return {...receipt,connectionId:author.connectionId};
    }};
  const result=await relayNoteQuestion({...request,agentConnectionId:author.connectionId,surrounding:neighbor},deps);
  assert.equal(result.agentConnectionId,author.connectionId);
  const reply=await relayNoteQuestion({...request,parentAnswerId:last.id},deps);
  assert.equal(reply.agentConnectionId,author.connectionId);
  await assert.rejects(relayNoteQuestion({...request,parentAnswerId:last.id},{...deps,findConnection:()=>undefined,assist:()=>assert.fail()}),/原回答的 Agent 已断开/);
});

test('links inside selected notes, linked ideas and background are read once before answering; unselected paragraphs stay private', async () => {
  const forecast = 'https://example.org/outlook?year=2026';
  const map = 'https://maps.app.goo.gl/Example';
  const body = 'old https://example.org/unselected\n预报：['+forecast+'](<'+forecast+'> "预览卡片")';
  const start = body.indexOf('预报');
  const library = {notes:[{id:'forecast',title:'季节预测',revision:3,body}],
    inspirationCanvas:{nodes:[{noteId:'map-card',idea:{title:'住宿分布',detail:'城南',reference:{url:map}}}]}};
  const fetched=[];
  const result = await relayNoteQuestion({...request,question:'城南适合哪天出行？',
    memoryRefs:[{kind:'passage',noteId:'forecast',start,end:body.length,revision:3},{kind:'idea',nodeId:'map-card',title:'住宿分布',detail:'城南'}],
    background:'同行两人；参考 '+forecast},{
    connection,projectId,readLibrary:()=>library,
    readSource:async url=>{
      fetched.push(url);
      if (url===map) throw new Error('网页暂时无法连接');
      return {url,title:'秋季预测',checkedAt:'2026-11-02',text:'城南枫叶预计十一月二十三日进入观赏期。'};
    },
    assist:input=>{
      assert.match(input.prompt,/城南枫叶预计十一月二十三日/);
      assert.match(input.prompt,/未取得依据的来源/); assert.match(input.prompt,/住宿分布/);
      assert.doesNotMatch(input.prompt,/unselected/);
      assert.equal(input.noteThread.sourceNoteIds[0],'forecast');return receipt;
    }
  });
  assert.deepEqual(fetched,[forecast,map]);
  assert.equal(result.sources[0].label,'季节预测');assert.equal(result.sources.length,1);
  assert.equal(result.unreadSources[0].url,map);assert.match(result.unreadSources[0].reason,/尚未核实/);
  assert(!result.sourceIds.includes(map));
});

test('public forecast tables preserve cell boundaries; a map app shell is not evidence about lodging', async ()=>{
  const html='<article><table><tr><th>城市</th><th>预测日期</th><th>平年差</th></tr><tr><th>城南</th><td>11/23</td><td>7日</td></tr></table></article>';
  assert.match(readableKnowledgeText('text/html',html).text,/城南 \| 11\/23 \| 7日/);
  const addressesFor=async()=>[{address:'8.8.8.8',family:4}];
  await assert.rejects(readPublicKnowledgeSource('https://maps.app.goo.gl/Example',{
    addressesFor,readPage:async url=>url.hostname==='maps.app.goo.gl'
      ? {redirect:'https://www.google.com/maps/search/hotels?entry=ttu'}
      : {type:'text/html',text:'<p>'+('Use the interface for details. '.repeat(10))+'</p>'}
  }),/互动地图/);
});

test('unavailable references remain visible and never enter source ids, even when every link fails',async()=>{
  const result=await relayNoteQuestion({...request,background:'只读这两个链接 https://example.org/a https://example.org/b?token=private'},{
    projectId,connection,readSource:url=>{assert.equal(url,'https://example.org/a');throw Error('connection refused');},
    assist:input=>{assert.match(input.prompt,/未取得依据/);assert.doesNotMatch(input.prompt,/已读取的公开正文/);return receipt;}
  });
  assert.equal(result.sources,undefined);assert.deepEqual(result.sourceIds,[request.noteId]);
  assert.equal(result.unreadSources.length,2);assert(!result.unreadSources[1].url);
});

test('use actual lodging names from public map metadata without inferring rates or availability',async()=>{
  const source=await readPublicKnowledgeSource('https://www.google.com/maps/search/lodging',{
    addressesFor:async()=>[{address:'8.8.8.8',family:4}],
    readPage: async()=>({type:'text/html',text:'<html><title>地图</title><script type="application/ld+json">'+JSON.stringify({
      '@type':'ItemList',itemListElement:[{item:{'@type':'Hotel',name:'城南示例旅馆',address:{addressLocality:'城南',streetAddress:'A 路'}}}]
    })+'</script><p>Application loader</p></html>'})
  });
  assert.match(source.text,/城南示例旅馆 · 城南 A 路/);
  assert.match(source.text,/未核实价格与空房/);
});

test('saved citation preview extracts all table rows for the named place across multiple tables',async()=>{
  const text='基本说明。'.repeat(90)+'\n城北 | 11/28 | 甲叶\n城南 | 12/08 | 甲叶\n城北 | 11/13 | 乙叶\n城南 | 11/18 | 乙叶';
  const url='https://example.org/brief';
  const result=await relayNoteQuestion({...request,question:'城南预报呢？',usePublicSources:true,publicLinks:[url]},{
    projectId,connection,readSource:()=>({url,title:'预报',text,checkedAt:'now'}),assist:()=>receipt
  });
  assert.equal(result.sources[0].excerpt,'城南 | 12/08 | 甲叶\n城南 | 11/18 | 乙叶');
});

test('image questions bind actual bytes to the selected record, preserve ownership and leave unrelated files unread', async () => {
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOVz+xkAAAAASUVORK5CYII=','base64');
  const meta=id=>({id,name:id+'.png',type:'image/png',size:png.length});
  const title='图片测试', body='1. 第一条\n![资料](attachment:first)\n\n2. 第二条\n\n![截图](attachment:second)\n\n3. 其他\n![图](attachment:private)';
  const note={id:request.noteId,title,revision:3,body,attachments:['first','second','private'].map(meta)};
  const refNote={id:'reference',title:'补充资料',revision:2,body:'![资料](attachment:ref)',attachments:[meta('ref')]};
  const library={notes:[note,refNote]};
  const visual={...request,question:'请看第2条截图里面的内容。',revision:3,selection:{offset:body.indexOf('第二条'),quote:'第二条'}};
  const files=[];
  let sent;
  const deps={projectId,connection,readLibrary:()=>library,readAttachment:async id=>{files.push(id);return png;},assist:async input=>{sent=input;return receipt;}};
  const result=await relayNoteQuestion(visual,deps);
  assert.deepEqual(files,['second']);
  assert.deepEqual(sent.noteImages,['data:image/png;base64,'+png.toString('base64')]);
  assert.match(sent.prompt,/attachment:second/u);assert.doesNotMatch(sent.prompt,/first\.png|private\.png/u);
  assert(result.sourceIds.includes('attachment:second'));
  files.length=0;
  await relayNoteQuestion({...visual,question:'请看选中的图片内容。',memoryRefs:[{kind:'passage',noteId:'reference',revision:2,start:0,end:refNote.body.length}]},deps);
  assert.deepEqual(files,['second','ref']);assert.deepEqual(sent.noteThread.sourceNoteIds,[note.id,refNote.id]);
  files.length=0;
  await relayNoteQuestion({...visual,question:'有几条没有划线？每条有哪些图片附件？'},deps);
  assert.deepEqual(files,[]);assert.equal(sent.noteImages,undefined);
  await assert.rejects(relayNoteQuestion({...visual,revision:2},deps),/版本已变化/);
  await assert.rejects(relayNoteQuestion(visual,{...deps,connection:{...connection,tool:'claude'}}),/暂未支持/);
  await assert.rejects(relayNoteQuestion(visual,{...deps,readAttachment:async()=>Buffer.alloc(1)}),/不一致/);
  note.attachments[1].size=9*1024*1024;
  await assert.rejects(relayNoteQuestion(visual,deps),/8 MB/);assert.deepEqual(files,[]);
});

test('complete note lists keep original numbers, body, partial strike ranges and media after item 32', async () => {
  const {formatWorkspaceEvidence}=await import('./app/workspace-evidence.mjs');
  const items=Array.from({length:45},(_,i)=>({noteId:'synthetic',noteTitle:'清单',number:String(i+1),revision:2,lineIndex:i,start:100*i,end:100*i+20,
    status:i===44?'partial':i===0?'struck':'open',remaining:'继续核对',raw:i===44?'45. ~~已看过~~ 尚待核对完整尾段':'普通事项',images:i===44?[{id:'diagram',name:'合成图.png'}]:[],details:i===44?['随后一行的说明']:[],strikeRanges:i===44?[{start:4404,end:4411}]:[]}));
  const read={area:'notes',total:44,summary:'还有44项',records:[],noteList:{items,counts:{open:43,partial:1,struck:1}}};
  const evidence=formatWorkspaceEvidence({reads:[read],noteIds:['synthetic']});
  assert.match(evidence,/尚待核对完整尾段/u);assert.match(evidence,/随后一行的说明/u);assert.match(evidence,/attachment:diagram/u);
  assert.throws(()=>formatWorkspaceEvidence({reads:[{...read,total:43}],noteIds:[]}),/数量与记录不一致/u);
});

test('note list evidence labels the full population and the partially-or-fully-open subset independently', async () => {
  const {formatWorkspaceEvidence}=await import('./app/workspace-evidence.mjs');
  const items=['open','struck','partial','open'].map((status,index)=>({
    noteId:'sample',noteTitle:'四项清单',number:String(index+1),lineIndex:index,raw:'第'+(index+1)+'项',
    status,images:[],details:[],strikeRanges:[],
  }));
  const counts={open:2,partial:1,struck:1};
  const evidence=formatWorkspaceEvidence({reads:[{area:'notes',summary:'3 条任务还没画删除线',total:3,records:[],noteList:{items,counts}}],noteIds:['sample']});
  const [receipt]=JSON.parse(evidence.split('\n').at(-1));
  assert.equal(receipt.全部条目数,4);
  assert.equal(receipt.未完全划线项数,3);
  assert.deepEqual(receipt.分类,counts);
  assert.equal(receipt.完整清单.length,4);
  assert.equal(receipt.总数,undefined);
  assert.doesNotMatch(evidence,/3 条任务还没画删除线/u);
  assert.match(evidence,/客户端会按这三类的实际条数当场生成分类图/u);
});

test('a selected project supplies native records and keeps the discussion in that project’s read-only note thread', async () => {
  const discussion = { id:'project-a', name:'排期改进', ledger:{project:{name:'排期改进',goal:'缩短排期等待'}, tasks:[{ id:'d0', kind:'decision', at:'2026-01-20', title:'排期原则', text:'首轮使用日程草案' }]}, blackboard:{tasks:[]},
    sourceNoteIds:['filed-note'] };
  const initial = { ...request, question:'应该如何处理？', selection:{ offset:8, quote:'先讨论方案' },
    discussionProjectId:discussion.id, surrounding:{ title:'日程问题', before:'要记录审核与验收的进展。', after:'保留创建时间。' },
    workspaceEvidence:{ reads:[{ total:'invalid from another project' }], noteIds:['do-not-send'] } };
  const parent = {id:'a1',questionRequestId:'previous',question:initial.question,answer:'先设计草案',
    selection:initial.selection,surrounding:initial.surrounding,discussionProjectId:discussion.id,agentConnectionId:connection.connectionId};
  const sources = [], calls = [];
  const deps = {
    projectId, connection, priorBinding:() => ({ projectId:discussion.id,connectionId:connection.connectionId }),
    readLibrary:()=>({notes:[{id:request.noteId,expansions:[parent]}]}),
    readDiscussionProject:(id, query) => { assert.equal(id,discussion.id); sources.push(id); return discussion; },
    assist:input => {
      calls.push(input); assert.equal(input.kind,'note-question');
      assert.equal(input.projectId,discussion.id); assert.equal(input.noteThread.noteId,request.noteId);
      assert.match(input.prompt,/排期改进/); assert.match(input.prompt,/首轮使用日程草案/);
      assert.doesNotMatch(input.prompt,/do-not-send|another project/);
      return {...receipt,projectId:discussion.id,...(input.noteThread.parentRequestId && {noteConversation:'replayed'})};
    },
  };
  const first = await relayNoteQuestion(initial,deps);
  assert.deepEqual(calls[0].noteThread.sourceNoteIds,['filed-note']);
  assert.equal(sources[0], discussion.id); assert.match(calls[0].prompt,/保留创建时间/);
  assert.equal(first.discussionProjectId,discussion.id); assert.equal(first.discussionProjectName,discussion.name);
  assert.deepEqual(first.sourceIds,[request.noteId,'project:'+discussion.id]);
  discussion.ledger.tasks[0].text='新增日程回执，保留首轮使用日程草案';
  const next = await relayNoteQuestion({...request,parentAnswerId:parent.id},deps);
  assert.match(calls[1].noteThread.history,/先设计草案/); assert.match(calls[1].prompt,/新增日程回执/);
  assert.equal(next.discussionProjectId,discussion.id); assert.equal(sources[1], discussion.id);
  await assert.rejects(relayNoteQuestion({...request,parentAnswerId:parent.id,discussionProjectId:'project-b'},deps),/项目已变化/);
  await assert.rejects(relayNoteQuestion({...request,parentAnswerId:parent.id},{...deps,
    priorBinding:()=>({projectId:'project-b',connectionId:connection.connectionId})}),/项目已变化/);
  delete parent.discussionProjectId;
  await assert.rejects(relayNoteQuestion({...initial,parentAnswerId:parent.id},{...deps,priorBinding:()=>undefined}),/项目已变化/);
  for (const unavailable of [undefined,{...discussion,id:'project-b'}]) {
    await assert.rejects(relayNoteQuestion(initial,{...deps,readDiscussionProject:()=>unavailable}),/所选项目已删除或暂时不可读取/);
  }
  assert.equal(calls.length,2);
});

test('a project discussion does not resolve a named image from an unrelated notebook', async () => {
  const initial = {...request,discussionProjectId:'p',question:'看看《私人记录》第1条截图的内容'};
  const readLibrary = () => ({notes:[{id:request.noteId, title:'活动',body:'1. 规划',revision:1},
    { id:'private', title:'私人记录',body:'1. 私人照片\n![资料](attachment:private)', attachments:[{id:'private'}],revision:1 }]});
  await assert.rejects(relayNoteQuestion(initial,{projectId,connection,readLibrary,
    readDiscussionProject:()=>({id:'p',name:'项目甲',rows:[]}),
    readAttachment:()=>assert.fail('unrelated attachment must not be opened'),assist:()=>assert.fail()}),/读图笔记/);
});

test('selected travel answers return prose and cards from the same attested invocation', async () => {
  const query='帮我找直飞航班，列出来';
  const prose='查询到一项候选。';
  const card={kind:'flights',from:'LHR',to:'LIS',date:'2028-10-08',directOnly:true,
    offers:[{airline:'Example Air',departure:'14:00',stops:0,sourceUrl:'https://www.google.com/travel/flights'}]};
  const fenced=prose+'\n\n```quandeck-travel\n'+JSON.stringify({version:1,cards:[card]})+'\n```';
  const result=await relayNoteQuestion({...request,question:query}, {
    projectId,connection,selectionOnly:true,readLibrary:()=>assert.fail('new note cannot read other notes'),
    noteTravelCardInstructions:(text,_at,_zone,includeContract)=>{
      assert.equal(text,query+' '+request.selection.quote);
      assert.equal(includeContract,true);
      return 'travel-card-protocol';
    },
    readAgentTravelReply:text=>{assert.equal(text,fenced);return {reply:prose,travelCards:[card]};},
    assist:async input=>{
      assert.match(input.prompt,/travel-card-protocol/);
      return {...receipt,toolPolicy:'native-web-search',webLookupCompleted:true,output:{answer:fenced}};
    },
  });
  assert.equal(result.answer,prose);assert.deepEqual(result.travelCards,[card]);
  assert.equal(result.agentConnectionId,connection.connectionId);
});

test('story planning reuses the scoped note session, without travel tools, files or other project material', async () => {
  for (const scoped of [false,true]) {
    const project = scoped ? 'linked-project' : projectId;
    const quote = JSON.stringify({title:'旅行调研',chapters:[{id:'a',title:'机会',source:'资料 https://example.org/ 以及 ![图片](attachment:private)'}]});
    const input = {...request, notePurpose:'story-map', question:'生成叙事地图',selection:{quote,offset:0},
      parentAnswerId:'foreign-answer', attachmentRefs:[{noteId:'other'}], ...(scoped && {discussionProjectId:project})};
    const result = await relayNoteQuestion(input,{
      projectId, connection, selectionOnly:true,
      readLibrary:()=>assert.fail('story planning should only read supplied chapter excerpts'),
      readDiscussionProject:()=>({id:project,name:'笔记项目',ledger:{private:'private-project-canary'}}),
      lookupDirections:()=>assert.fail('no directions for a story world'),
      noteTravelCardInstructions:()=>assert.fail('no travel recommendations in a story world'),
      assist:request=>{
        assert.equal(request.kind,'note-question');
        assert.deepEqual(request.noteThread,{noteId:input.noteId, selectionSession:true});
        assert.equal(request.projectId,project);
        assert.equal(request.noteLinks,undefined);
        assert.match(request.prompt,/worldSeed/);
        assert.ok(request.prompt.endsWith(quote));
        assert.ok(!request.prompt.includes('private-project-canary'));
        return {...receipt,projectId:project,contextPolicy:'resumed-isolated-session',noteConversation:'resumed'};
      },
    });
    assert.equal(result.answer,raw);
    assert.equal(result.conversationMode,'resumed');
    assert.equal(result.discussionProjectId,scoped ? project : undefined);
  }
});

test('a new story plan follows the saved default while an existing batch retains its selected connection', async () => {
  const claude = {connectionId:'custom-claude',tool:'claude'};
  const profiles = [connection,{...claude,agentId:'review-agent'}];
  const connections = [connection,claude];
  const findConnection = id => connections.find(row => row.connectionId === id);
  const answerWith = (defaultAgent, agentConnectionId) => relayNoteQuestion({
    ...request, notePurpose:'story-map', agentConnectionId,
  }, {
    projectId, connection:configuredAnalysisConnection(profiles,connections,defaultAgent), findConnection,
    selectionOnly:true,
    assist:input => ({...receipt, connectionId:input.connectionId, tool:input.tool,
      toolPolicy:input.tool === 'claude' ? 'sdk-tools-disabled' : 'read-only-isolated'}),
  });
  assert.equal((await answerWith('review-agent')).agentConnectionId,claude.connectionId);
  assert.equal((await answerWith('codex')).agentConnectionId,connection.connectionId);
  assert.equal((await answerWith('codex',claude.connectionId)).agentConnectionId,claude.connectionId);
  await assert.rejects(answerWith('unknown'),/连接 Agent/);
  await assert.rejects(answerWith('codex','removed-profile'),/连接 Agent/);
  assert.equal(configuredAnalysisConnection(profiles,connections),connection);
});

test('story source analysis includes verified current-note pictures, card fields and linked article, with unread links marked', async () => {
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOVz+xkAAAAASUVORK5CYII=','base64');
  const quote=['看展记录','![入口照片](attachment:picture)','```quandeck-route','{"stops":[{"label":"北门"}]}','```',
    '[展讯](https://example.org/exhibit)','[旧消息](https://example.org/old)'].join('\n');
  const note={id:request.noteId,title:'随手记录',revision:2,body:quote,
    attachments:[{id:'picture',name:'picture.png',type:'image/png',size:png.length}]};
  const input={...request,revision:2,notePurpose:'story-map-source',selection:{quote,offset:0}};
  const reads=[];
  const deps={projectId,connection,selectionOnly:true,readLibrary:()=>({notes:[note,{id:'unrelated',body:'private-canary'}]}),
    readAttachment:async id=>{assert.equal(id,'picture');return png;},
    readSource:async url=>{
      reads.push(url);
      if (url.endsWith('/old')) throw Error('gone');
      return {url,title:'展览',text:'本周增加延长开放时段。'};
    },
    assist:async sent=>{
      assert.deepEqual(sent.noteImages,['data:image/png;base64,'+png.toString('base64')]);
      const evidence=JSON.parse(sent.prompt.split('\n\n').at(-1));
      assert.ok(evidence.lines.some(({text})=>text.includes('北门')));
      assert.equal(evidence.articles[0].text,'本周增加延长开放时段。');
      assert.match(evidence.unavailable[0].reason,/未取得公开正文/);
      assert.doesNotMatch(sent.prompt,/private-canary/);
      assert.equal(sent.noteLinks,undefined);
      return receipt;
    }};
  await relayNoteQuestion(input,deps);
  assert.deepEqual(reads,['https://example.org/exhibit','https://example.org/old']);
  await assert.rejects(relayNoteQuestion({...input,revision:1},deps),/笔记内容已变化/);
  await assert.rejects(relayNoteQuestion({...input,selection:{quote,offset:1}},deps),/笔记内容已变化/);
});

test('obsolete automatic collection cannot start an Agent turn', async () => {
  await assert.rejects(relayNoteQuestion({...request,notePurpose:'external-collect'},{
    projectId,connection,selectionOnly:true,agentRelay:true,assist:()=>assert.fail('saving needs no analysis'),
  }),/无效的笔记提问类型/);
});

test('explicit agent and project choices retain local ancestry without forwarding previous project material', async () => {
  const other={...connection,connectionId:'alternate'};
  const previous={id:'one',question:'old project https://example.org/private',answer:'old project answer',at:'2026-01-02',
    discussionProjectId:'a',agentConnectionId:connection.connectionId,selection:{quote:'old anchor https://example.org/sensitive',offset:0}};
  const expansions=[previous];
  const turns=[];
  const deps={projectId,connection,agentRelay:true,selectionOnly:true,
    findConnection:id=>id===other.connectionId ? other : undefined,
    readLibrary:()=>({notes:[{id:request.noteId,expansions}]}),
    readDiscussionProject:id=>({id,name:'Project '+id,ledger:{project:{id},tasks:[{title:'ledger-'+id}]},blackboard:{tasks:[]}}),
    assist:turn=>{
      turns.push(turn);
      return {...receipt,projectId:turn.projectId,connectionId:turn.connectionId,
        contextPolicy:'new-agent-session',toolPolicy:'agent-defaults'};
    }};
  const follow={...request,parentAnswerId:previous.id,agentConnectionId:other.connectionId};
  const moved=await relayNoteQuestion({...follow,noteProjectChoice:'b',discussionProjectId:'b',
    noteContext:{before:'old context',title:'old title',after:''},ideaInputContext:'old idea'},deps);
  assert.equal(moved.discussionProjectId,'b');
  assert.equal(moved.agentConnectionId,other.connectionId);
  assert.match(turns[0].prompt,/ledger-b/);
  assert.doesNotMatch(turns[0].prompt,/old |ledger-a/);
  assert.equal(turns[0].noteLinks,undefined);
  expansions.push({...previous,id:'two',parentAnswerId:'one',question:'new request',answer:'new answer',
    discussionProjectId:'b',agentConnectionId:other.connectionId});
  await relayNoteQuestion({...request,parentAnswerId:'two',selection:previous.selection,
    noteContext:{title:'old title',before:'old excerpt',after:''},ideaInputContext:'old idea'},deps);
  assert.equal(turns[1].connectionId,other.connectionId);
  assert.match(turns[1].prompt,/new answer/);
  assert.doesNotMatch(turns[1].prompt,/old |sensitive/);
  assert.equal(turns[1].noteLinks,undefined);
  const noProject=await relayNoteQuestion({...follow,noteProjectChoice:''},deps);
  assert.equal(noProject.discussionProjectId,undefined);
  assert.equal(turns[2].projectId,projectId);
  assert.doesNotMatch(turns[2].prompt,/old project|ledger-a/);
  await relayNoteQuestion(follow,deps);
  assert.equal(turns[3].connectionId,other.connectionId);
  assert.match(turns[3].prompt,/old project answer/);
  await assert.rejects(relayNoteQuestion({...follow,discussionProjectId:'b'},deps),/项目已变化/);
  await assert.rejects(relayNoteQuestion({...follow,agentConnectionId:'missing'},deps),/连接 Agent/);
  await assert.rejects(relayNoteQuestion({...follow,noteProjectChoice:123},deps),/所选项目无效/);
});

test('a surviving child can still be asked about without replaying a deleted ancestor',async()=>{
  const removed={id:'root',question:'discarded question',answer:'discarded answer',selection:request.selection};
  const child={id:'reply',parentAnswerId:removed.id,question:'remaining question',answer:'remaining answer',selection:request.selection};
  const deps={projectId,connection,selectionOnly:true,agentRelay:true,
    readLibrary:()=>({notes:[{id:request.noteId,expansions:[child],removedFollowUps:[{answer:removed,index:0}]}]}),
    assist:turn=>{
      assert.match(turn.prompt,/remaining answer/);
      assert.doesNotMatch(turn.prompt,/discarded/);
      return {...receipt,contextPolicy:'new-agent-session',toolPolicy:'agent-defaults'};
    }};
  await relayNoteQuestion({...request,parentAnswerId:child.id},deps);
  await assert.rejects(relayNoteQuestion({...request,parentAnswerId:removed.id},deps),/上文已删除/);
});

test('note flight questions call a web-capable Agent and only accept sourced structured results after web lookup', async () => {
  const question='10月8日从伦敦希思罗或盖特威克出发到里斯本，有哪些机票？';
  const codex={tool:'codex',connectionId:'codex-flight'};
  const sourceUrl='https://www.google.com/travel/flights';
  const fixture={
    kind:'flights',from:'LHR',to:'LIS',date:'2028-10-08',
    offers:[{airline:'Fixture Airline',flightNumber:'ZZ 123',sourceUrl},{airline:'Unsourced Airline',flightNumber:'ZZ 124'}],
  };
  for(const queried of [true,false]){
    let calls=0;
    const result=await relayNoteQuestion({requestId:'00000000-0000-4000-8000-000000000121',
      noteId:'synthetic-flight-note',question,selection:{quote:question}},{
      projectId:'personal-knowledge',selectionOnly:true,connection:codex,
      noteTravelCardInstructions:()=> 'quandeck-travel',
      readAgentTravelReply:()=>({reply:'查询结果',travelCards:[fixture]}),
      assist:async request=>{
        calls++;
        assert.equal(request.connectionId,'codex-flight');
        assert.equal(request.noteAgentWeb,true);
        assert.equal(request.noteLinks,undefined);
        assert.match(request.prompt,/根据用户需求自行判断是否需要联网/);
        return {...request,sourceSessionId:'flight-source',contextPolicy:'new-isolated-session',
          toolPolicy:'native-web-search',webLookupCompleted:queried,output:{answer:'fixture'}};
      },
    });
    assert.equal(calls,1);
    assert.equal(result.agentConnectionId,'codex-flight');
    assert.equal(result.answer,'查询结果');
    assert.deepEqual(result.travelCards,[fixture]);
  }
});

test('linked question and idea forward the draft, public receipts, ticket, and only matching recent dialogue',async()=>{
  const noteContext={title:'Coastal visit',before:'Arrive at dawn',after:'Continue by train'};
  const expansion={at:'2027-01-01',question:'hotel',answer:'Same note',discussionProjectId:'demo'};
  const deps={projectId,connection,selectionOnly:true,agentRelay:true,noteBrowserPrompt:'browser guidance',
    readLibrary:()=>({notes:[{id:request.noteId,expansions:[expansion,{...expansion,answer:'other project',discussionProjectId:'another'},
      {...expansion,answer:'other agent',agentConnectionId:'other'}]}]}),
    readDiscussionProject:()=>({id:'demo',name:'Demo',ledger:{project:{id:'demo'},tasks:[],
      notebook:{savedFlights:[{text:'ZX123 07:30'}]},recentNoteReplies:[{answer:'Latest receipt'}]},blackboard:{tasks:[]}}),
    assist:input=>{
      assert.equal(input.agentRelay,true);
      assert.match(input.prompt,/browser guidance/);
      assert.doesNotMatch(input.prompt,/other project|other agent/);
      if (input.noteThread.channel==='place-check') {
        assert.match(input.prompt,/facts/);
        assert.doesNotMatch(input.prompt,/Arrive at dawn/);
      } else for (const term of ['Arrive at dawn','Continue by train','Same note','ZX123 07:30','Latest receipt'])
        assert.ok(input.prompt.includes(term),term);
      return {...receipt,projectId:input.projectId,contextPolicy:'new-agent-session',toolPolicy:'agent-defaults'};
    }};
  for(const notePurpose of [undefined,'idea']) await relayNoteQuestion({...request,notePurpose,noteContext,discussionProjectId:'demo'},deps);
  await relayNoteQuestion({...request,notePurpose:'place-check',noteContext},deps);
});
