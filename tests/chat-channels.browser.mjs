import assert from 'node:assert/strict';
import {homedir} from 'node:os';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:homedir()+'/.codex/browser-tests/chromium'});
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const errors=[];
try{
  for(const home of [true,false]){
    const context=await browser.newContext({viewport:{width:1440,height:950},locale:'zh-CN',reducedMotion:'reduce'});
    try{
    const page=await context.newPage();
    page.setDefaultTimeout(14000);
    page.setDefaultNavigationTimeout(60000);
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
    await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
    const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
    const button=name=>page.getByRole('button',{name,exact:true});
    const picker=page.getByRole('combobox',{name:'本轮频道'});
    const capture=page.getByLabel('写下想法',{exact:true});
    const next=page.getByLabel(home?'向 Agent 提问':'继续梳理',{exact:true});
    const requests=()=>page.evaluate(()=>window.sent);
    const decide=(route,draft=false,reuse=false)=>page.evaluate(choice=>window.choice=choice,{route,draft,reuse});
    const shot=async name=>{
      const dir=process.env.QUANDECK_UI_OUTPUT;
      if(dir)await page.screenshot({path:dir+'/channel-'+name+'.png',animations:'disabled'});
    };
    const wait=async index=>{
      await page.waitForFunction(({i,k})=>JSON.parse(localStorage.getItem(k))?.notes[0]?.studio.turns[i]?.result,{i:index,k:key});
      return (await requests())[index];
    };
    await page.goto(url);
    const nav=page.getByRole('navigation',{name:'主导航'});
    await nav.waitFor();
    assert.equal(await picker.count(),0);
    if(home)await button('打开帮你记').click();
    else await nav.getByRole('button',{name:'帮你记',exact:true}).click();
    await capture.waitFor();
    const install=async()=>page.evaluate(({key,base,places})=>{
      if(window.quandeckDesktop)throw Error('Use an isolated test profile');
      window.sent=[];window.historyRequests=[];window.decisions=[];window.preparations=[];
      window.quandeckDesktop={
        prepareConversation:async (...args)=>{window.preparations.push(args)},
        askWorkspaceChat:async input=>{
          window.historyRequests.push(input);
          return {requestId:input.requestId,answer:'已核对本轮资料',provider:'test'};
        },
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,after)=>{
          if(localStorage.getItem(key)!==before)return false;
          localStorage.setItem(key,after);return true;
        },
        onNoteAnswerProgress:callback=>{window.progress=callback;return ()=>{window.progress=undefined}},
        composeStudio:async input=>{
          const {noteId,revision,requestId,mode,channel}=input;
          if(input.interpret&&window.choice){
            window.decisions.push(input);
            const choice=window.choice;
            delete window.choice;
            if(window.defer)await new Promise(resolve=>{window.resumeDecision=resolve});
            return {noteId,revision,requestId,...choice,sourceIds:[noteId+'@'+revision],stats:[{provider:'codex'}]};
          }
          window.sent.push(input);
          if(input.direct&&window.rejectNext){window.rejectNext=false;throw Error('暂时无法核验原对话所属账户，尚未发送。请重新测试连接。')}
          if(input.direct)window.progress?.({requestId,noteId,studio:{stage:'accepted',sent:{id:requestId,text:input.question,images:0}}});
          if(input.direct&&window.dropReply){
            window.dropReply=false;
            window.progress?.({requestId,noteId,studio:{stage:'searching',source:'reconnecting'}});
            throw Error('请求已提交，连接中断。')
          }
          const shape=structuredClone(mode==='ideas'?places:base);
          if(mode==='write')shape.document=channel==='research'?'研究正文标记':'汇报正文标记';
          if(channel==='management')shape.answer='项目答复标记';
          const edition=['study','briefing','management'].includes(input.work?.action);
          const work=input.work&&{answer:shape.answer,title:shape.title,links:[],used:[],updates:[],blocks:edition?[
            {id:crypto.randomUUID(),type:'h',text:'第一节'},
            {id:crypto.randomUUID(),type:'p',text:channel==='research'?'研究正文标记':'汇报正文标记'}
          ]:[]};
          if(input.work?.action==='study'){
            if(input.work.studyPhase==='outline'){
              work.outline={title:shape.title,focus:'哪些资料可信？',sections:[
                {title:'第一节',point:'梳理资料',evidence:'原始数据'},
                {title:'第二节',point:'核对数据',evidence:'用户资料'}]};
              work.blocks=[];
            }else work.blocks.push({id:crypto.randomUUID(),type:'h',text:'第二节'},{id:crypto.randomUUID(),type:'p',text:'核对来源。'});
          }
          return {noteId,revision,requestId,mode,at:new Date().toISOString(),shape,work,raw:'test',
            sourceIds:[noteId+'@'+revision],stats:[{provider:'codex',requestId,model:'synthetic-default'}]};
        }
      };
    },{key,base:readTravelReceipt({answer:'供你参考',title:'试印小结'}),
       places:readTravelReceipt({answer:'沿河散步',area:'古城',places:[['park','钟楼花园','古城','公园','看日落','','钟楼花园']]})});
    await install();
    await picker.waitFor();
    await capture.fill('仅本机，今天有哪些任务？');
    assert.equal(await page.evaluate(()=>window.preparations.length),0);
    await capture.fill('请回答白塔公园怎么去');
    await capture.fill('请用一句话解释流星');
    await page.waitForFunction(()=>window.preparations.length>0);
    assert.deepEqual(await page.evaluate(()=>window.preparations),[[undefined,'studio',undefined]]);
    assert.deepEqual(await requests(),[]);
    await capture.fill('切换到项目管理频道');
    await capture.press('Enter');
    assert.equal(await picker.inputValue(),'management');
    assert.equal(await capture.inputValue(),'');
    await capture.fill('切回自动识别');
    await capture.press('Enter');
    assert.equal(await picker.inputValue(),'');
    await capture.fill('我想去海湾');
    assert.match(await picker.locator('option').first().textContent(),/旅行规划/);
    const question=home?'请写一份旅游市场研究报告':'旅游市场调研有哪些一手资料';
    await capture.fill(question);
    assert.match(await picker.locator('option').first().textContent(),/预估研究报告/);
    assert.equal(await page.locator('.qds-channel span').innerText(),'自动');
    for(const width of [375,980,1440]){
      await page.setViewportSize({width,height:950});
      await shot((home?'study':'notes')+'-'+width);
      assert.ok(await picker.isVisible());
      assert.ok(await capture.evaluate(el=>el.getBoundingClientRect().width>115));
      assert.ok(await picker.evaluate(el=>{
        const rect=el.getBoundingClientRect();
        return document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)===el&&rect.right<=innerWidth;
      }));
    }
    await picker.selectOption('management');
    assert.equal(await page.locator('.qds-channel span').innerText(),'项目管理');
    assert.ok(await capture.evaluate(el=>document.activeElement===el));
    await picker.selectOption('');
    assert.deepEqual(await requests(),[]);
    if(!home)await decide('research');
    if(home){
      await capture.press('Enter');
      const needs=page.getByRole('dialog',{name:'整理成',exact:true});
      await needs.getByLabel('主要给谁看？').waitFor();
      assert.equal(await needs.getByLabel('成稿要求').inputValue(),question);
      assert.deepEqual(await requests(),[]);
      await needs.getByRole('button',{name:'生成研究提纲'}).click();
    }else await button('一起梳理').click();
    const first=await wait(0);
    assert.equal(first.question,question);
    assert.equal(first.channel,'research');
    assert.equal(first.mode,'note');
    assert.equal(first.work?.action,home?'study':undefined);
    const initial=await read();
    assert.equal(initial.body,question);
    assert.equal(initial.studio.format,'研究报告');
    if(!home){
      const probe=await page.evaluate(()=>window.decisions[0]);
      assert.equal(probe.interpret.scope,'note');
      assert.equal(probe.requestId,first.requestId);
      assert.equal(initial.studio.turns.length,1);
      assert.equal(initial.studio.turns[0].result.stats.length,2);
    }
    if(home){
      assert.equal(initial.studio.turns[0].work.offer,undefined);
      assert.equal(first.work.studyPhase,'outline');
      await button('确认提纲并生成正文').click();
      assert.equal((await wait(1)).work.studyPhase,'write');
      assert.equal((await read()).studio.turns[1].work.offer.edition.kind,'study');
    }
    await next.waitFor();
    if(!await picker.isVisible())await page.getByRole('tab',{name:'对话',exact:true}).click();
    await next.fill('把刚才的研究报告改成工作汇报');
    assert.match(await picker.locator('option').first().textContent(),/工作汇报/);
    await shot('switch');
    await next.press('Enter');
    const second=await wait(home?2:1);
    assert.equal(second.channel,'briefing');
    assert.equal(second.mode,home?'note':'write');
    if(home){
      assert.equal(second.work.action,'briefing');
      assert.match(second.context,/研究正文标记/);
    }else assert.match(second.context,/供你参考/);
    assert.doesNotMatch(second.context,/成稿类型：研究报告/);
    await next.fill('先列出需要协调的事情');
    if(home)await picker.selectOption('management');
    else{
      await next.fill('切换到项目管理');
      await next.press('Enter');
      assert.equal(await picker.inputValue(),'management');
      await next.fill('先列出需要协调的事情');
    }
    assert.equal((await requests()).length,home?3:2);
    assert.ok(await next.evaluate(el=>document.activeElement===el));
    await page.locator(home?'.promptArea':'.qds-compose').getByRole('button',{name:'发送',exact:true}).click();
    const third=await wait(home?3:2);
    assert.equal(third.channel,'management');
    assert.doesNotMatch(third.context,/研究正文标记|汇报正文标记/);
    assert.equal(await picker.inputValue(),'');
    await next.fill('我想去古城看看景点');
    await next.press('Enter');
    if(home){
      const setup=page.getByRole('dialog',{name:'旅行条件'});
      await setup.waitFor();
      assert.equal(await setup.getByLabel('旅行想法').inputValue(),'我想去古城看看景点');
      const include=setup.getByRole('checkbox',{name:/参考原稿/});
      await include.waitFor();
      assert.equal(await include.isChecked(),false);
      await include.check();
      assert.equal(await include.isChecked(),true);
      await page.keyboard.press('Escape');
      assert.equal((await requests()).length,4);
    }else{
      const fourth=await wait(3);
      assert.equal(fourth.mode,'ideas');
      assert.doesNotMatch(fourth.context??'',/研究报告|项目答复标记|汇报正文标记/);
    }
    const retry=page.locator(home?'.assistant .answer':'.qds-answer').filter({hasText:'项目答复标记'}).getByRole('button',{name:'重新生成'});
    await retry.click();
    const again=await wait(4);
    assert.equal(again.channel,'management');
    assert.equal(again.question,third.question);
    assert.equal((await read()).body,initial.body);
    assert.equal((await read()).studio.kind,'note');
    assert.equal((await read()).studio.format,'研究报告');
    assert.equal((await requests()).length,5);
    if(home){
      await decide('management',true);
      await next.fill('把这项事交到三组人手里，给我一份可以照着执行的底稿');
      await next.press('Enter');
      const draft=await wait(5);
      const [probe]=await page.evaluate(()=>window.decisions);
      assert.equal(probe.interpret.scope,'work');
      assert.equal(probe.context,undefined);
      assert.equal(probe.work,undefined);
      assert.equal(probe.requestId,draft.requestId);
      assert.equal(draft.channel,'management');
      assert.equal(draft.work.action,'management');
      assert.equal((await read()).studio.turns.at(-1).work.offer.edition.kind,'management');
      assert.equal((await read()).body,initial.body);
      await decide('ideas');
      const changeTrip='在海湾停半天，有哪些角落能感受到渔港的日常？';
      await next.fill(changeTrip);
      await next.press('Enter');
      const tripSetup=page.getByRole('dialog',{name:'旅行条件'});
      await tripSetup.waitFor();
      assert.equal(await tripSetup.getByLabel('旅行想法').inputValue(),changeTrip);
      assert.equal((await read()).studio.work.travelQuestion,changeTrip);
      await page.reload();
      await nav.waitFor();
      if(!await tripSetup.isVisible())await nav.getByRole('button',{name:'帮你记',exact:true}).click();
      if(!await tripSetup.isVisible())await page.getByText(initial.title,{exact:true}).first().click();
      await tripSetup.waitFor();
      assert.equal(await tripSetup.getByLabel('旅行想法').inputValue(),changeTrip);
      await page.keyboard.press('Escape');
      await page.waitForFunction(k=>!JSON.parse(localStorage.getItem(k)).notes[0].studio.work.travelQuestion,key);
      assert.equal(await next.inputValue(),changeTrip);
      assert.equal((await read()).studio.turns.length,6);
      assert.equal((await read()).body,initial.body);
    }
    if(!home){
      const lookup=async text=>{
        await page.locator('.qds-compose button[aria-label="发送"]').waitFor();
        const count=await page.locator('.qds-turn').count();
        await next.fill(text);await next.press('Enter');
        const turn=page.locator('.qds-turn').nth(count);
        await turn.waitFor();
        return turn;
      };
      const history=await lookup('根据以前的旅行记录写一份研究报告');
      await history.getByText('已核对本轮资料',{exact:true}).waitFor();
      assert.deepEqual(await page.evaluate(()=>window.historyRequests[0].channels),['research']);
      assert.equal(await page.locator('dialog[open]').count(),0);
      const rewrite=await lookup('把刚才的研究报告改成工作汇报');
      await rewrite.getByText('已核对本轮资料',{exact:true}).waitFor();
      const [first,second]=await page.evaluate(()=>window.historyRequests);
      assert.ok(first.records.some(row=>row.includes('钟楼花园')),JSON.stringify(first.records));
      assert.deepEqual(second.channels,['briefing']);
      assert.deepEqual(second.records,first.records);
      assert.equal(second.history.length,1);
      assert.match(second.history[0],/已核对本轮资料/);
      await picker.selectOption('management');
      const manual=await lookup('根据过去的旅行记录，分析住宿选择');
      await manual.getByText('已核对本轮资料',{exact:true}).waitFor();
      assert.deepEqual(await page.evaluate(()=>window.historyRequests[2].channels),['management']);
      assert.deepEqual(await page.evaluate(()=>window.historyRequests[2].history),[]);
      assert.equal(await picker.inputValue(),'');
      const local=await lookup('仅本机，查看之前的旅行记录');
      await local.locator('.qds-answer').waitFor();
      assert.equal(await local.locator('.qds-author b').first().textContent(),'本机');
      assert.equal(await page.evaluate(()=>window.historyRequests.length),3);
      assert.equal((await requests()).length,5);
      assert.equal((await read()).body,initial.body);
    }
    await page.reload();
    await nav.waitFor();
    assert.equal((await read()).studio.turns.filter(turn=>!turn.workspace).at(-1).channel,'management');
    if(home){
      // Keep the work edition intact. Start a trip from the same field and
      // exercise the exact transition from ticket details back to discovery.
      const title='我想去曼谷，2035年12月29日出发，4天，和朋友';
      await nav.getByRole('button',{name:'帮你记',exact:true}).click();
      if(!await next.isVisible())await page.getByText(initial.title,{exact:true}).first().click();
      const discussion=page.getByRole('tab',{name:'对话',exact:true});
      await next.or(discussion).first().waitFor();
      if(!await next.isVisible())await discussion.click();
      await install();
      await next.fill(title);
      await next.press('Enter');
      const setup=page.getByRole('dialog',{name:'旅行条件'});
      await setup.waitFor();
      assert.equal(await setup.getByLabel('旅行想法').inputValue(),title);
      assert.equal(await setup.getByRole('checkbox',{name:/参考原稿/}).isChecked(),false);
      await setup.getByText('开始梳理').click();
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.kind==='travel',key);
      const initialTrip=await wait(0);
      assert.equal(initialTrip.mode,'ideas');
      assert.equal(initialTrip.interpret,undefined);
      assert.doesNotMatch(initialTrip.context,/研究正文标记|汇报正文标记|市场研究报告/);
      const chat=page.getByLabel('继续梳理',{exact:true});
      const follow=async(text,i)=>{
        await chat.fill(text);await chat.press('Enter');
        const request=await wait(i);
        assert.equal(request.question,text);
        return request;
      };
      assert.equal((await follow('帮我看一下机票',1)).mode,'flights');
      const tickets=await follow('从香港出发，2人，直飞',2);
      assert.equal(tickets.mode,'flights');
      assert.deepEqual(tickets.flight.from,['HKG']);
      assert.equal(tickets.flight.adults,2);
      assert.equal(tickets.flight.nonstop,true);
      const places=await follow('再看一下白塔古城',3);
      assert.equal(places.mode,'ideas');
      assert.deepEqual(places.interpret,{scope:'trip',previous:'flights'});
      assert.doesNotMatch(places.context,/机票|直飞|HKG|市场研究报告/);
      await page.locator('.qds-ideas').getByRole('button',{name:'想去 · 钟楼花园',exact:true}).click();
      await button('取消想去 · 钟楼花园').first().waitFor();
      const plan=await follow('结合收藏生成两天行程',4);
      assert.equal(plan.mode,'plan');
      assert.equal(plan.interpret,undefined);
      assert.match(plan.context,/用户想去.*钟楼花园/);
      assert.doesNotMatch(plan.context,/研究正文标记|汇报正文标记/);
      assert.equal((await requests()).length,5);
      assert.equal(await page.evaluate(()=>window.historyRequests.length),0);
      assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[1].body,key),initial.body);
      const trip=await read();
      await decide('plan');
      const rebound=await follow('把我收藏的几个点接成一条环线，上下午分开',5);
      assert.equal(rebound.mode,'plan');
      assert.match(rebound.context,/用户想去.*钟楼花园/);
      assert.equal(await page.evaluate(()=>window.historyRequests.length),0);
      await decide('briefing',true);
      const handoff=await follow('把试印从两步改成一步了。给负责人交底，讲清试印到哪一步，末尾点出等他拍板的事',6);
      const choice=await page.evaluate(()=>window.decisions.at(-1));
      assert.equal(choice.question,handoff.question);
      assert.equal(choice.requestId,handoff.requestId);
      assert.equal(handoff.mode,'write');
      assert.equal(handoff.channel,'briefing');
      assert.equal(handoff.interpret,undefined);
      assert.doesNotMatch(handoff.context,/机票|直飞|钟楼花园/);
      const updated=await read();
      assert.equal(updated.studio.turns.length,7);
      assert.equal(updated.studio.turns.at(-1).result.stats.length,2);
      assert.equal(updated.studio.turns.at(-1).result.shape.document,'汇报正文标记');
      assert.deepEqual(updated.projectTripPlan,trip.projectTripPlan);
      assert.equal(updated.body,trip.body);
      const detailsMenu=page.locator('.qds-turn').last().locator('.qds-process');
      await detailsMenu.locator('summary').click();
      assert.match(await detailsMenu.innerText(),/工作汇报/);
      assert.match(await detailsMenu.innerText(),/Agent 按本轮意图选择.*可编辑草稿/);
      await detailsMenu.locator('summary').click();
      await decide('management',true);
      const carry=await follow('刚才的判断要落地，怎么分头做才能按时交？',7);
      assert.match(carry.context,/汇报正文标记/);
      assert.equal(carry.channel,'management');
      await decide('consult');
      const details=await follow('再看看港口',8);
      assert.equal(details.mode,'consult');
      const decisions=await page.evaluate(()=>window.decisions.length);
      await page.locator('.qds-turn').last().getByRole('button',{name:'重新生成'}).click();
      const retried=await wait(9);
      assert.equal(retried.mode,'consult');
      assert.equal(retried.interpret,undefined);
      assert.equal(await page.evaluate(()=>window.decisions.length),decisions);
      await decide('management',true);
      await page.evaluate(()=>{window.defer=true});
      await chat.fill('下周要交样书，怎样分头跟？');
      await chat.press('Enter');
      await page.waitForFunction(()=>!!window.resumeDecision);
      await button('停止生成').click();
      await page.evaluate(()=>window.resumeDecision());
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns.at(-1).stopped,key);
      assert.equal((await requests()).length,10);
      assert.equal((await read()).body,trip.body);
      assert.deepEqual((await read()).projectTripPlan,trip.projectTripPlan);
      await page.evaluate(()=>{window.defer=false;window.choice={route:'plan',draft:false,reuse:false,revision:99999}});
      await chat.fill('挑几个地方串成一条线');
      await chat.press('Enter');
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[11]?.error,key);
      assert.match((await read()).studio.turns.at(-1).error,/没有匹配/);
      assert.equal((await requests()).length,10);
      assert.deepEqual((await read()).projectTripPlan,trip.projectTripPlan);
    }else{
      await nav.getByRole('button',{name:'帮你记',exact:true}).click();
      await capture.waitFor();
      await install();
      await picker.selectOption('travel');
      await capture.fill('仅本机，查看之前的旅行记录');
      await capture.press('Enter');
      await page.locator('.qds-turn .qds-answer').last().waitFor();
      assert.equal(await page.locator('.qds-turn .qds-author b').first().textContent(),'本机');
      assert.equal(await page.evaluate(()=>window.historyRequests.length),0);
      assert.equal((await requests()).length,0);
      const localTurns=(await read()).studio.turns;
      assert.equal(localTurns.length,1);
      assert.deepEqual(localTurns[0].workspace,{localOnly:true});
      // A project selection on a new capture opens the editor immediately.
      // It must not bypass the same presentation decision as a follow-up.
      await page.evaluate(()=>sessionStorage.setItem('quandeck.pending-capture.v1.notes',JSON.stringify({
        text:'让各组接好手里的活，写出一份能照办的安排',intent:-1,clips:[],work:{refs:[]}
      })));
      await page.reload();
      await nav.getByRole('button',{name:'帮你记',exact:true}).click();
      await capture.waitFor();
      await install();
      await decide('management',true);
      const seed=await capture.inputValue();
      await capture.press('Enter');
      const firstWork=await wait(0);
      assert.equal((await page.evaluate(()=>window.decisions))[0].interpret.scope,'work');
      assert.equal(firstWork.work.action,'management');
      assert.equal((await read()).body,seed);
      assert.equal((await read()).studio.turns[0].work.offer.edition.kind,'management');
      // A fresh question about places can stream cards directly. It should
      // neither wait for trip setup nor inherit the previous editor.
      await page.reload();
      await nav.getByRole('button',{name:'帮你记',exact:true}).click();
      await capture.waitFor();
      await install();
      await capture.fill('海湾有什么景点适合看日落？');
      await capture.press('Enter');
      const directPlaces=await wait(0);
      assert.equal(directPlaces.interpret,undefined);
      assert.equal(directPlaces.dialogue,true);
      assert.equal(await page.evaluate(()=>window.decisions.length),0);
      assert.equal(directPlaces.mode,'ideas');
      assert.equal(directPlaces.work,undefined);
      assert.equal((await read()).studio.kind,'travel');
      assert.equal((await requests()).length,1);
      await page.locator('.qds-ideas').getByRole('button',{name:'想去 · 钟楼花园',exact:true}).waitFor();
      await next.fill('帮我查机票');await next.press('Enter');
      assert.equal((await wait(1)).mode,'flights');
      await decide('consult');
      await next.fill('为什么要重新查机票？上次的价格还能用吗？');
      await next.press('Enter');
      const prior=await wait(2);
      assert.equal(prior.mode,'consult');
      assert.equal(prior.workspace,undefined);
      assert.equal(await page.evaluate(()=>window.historyRequests.length),0);
      assert.equal(await page.evaluate(()=>window.decisions.at(-1).interpret.previous),'flights');
    }
    // A direct draft, including one that looks like a workspace command, must
    // not run interpretation, write an itinerary or send synthetic context.
    await page.reload();
    await nav.getByRole('button',{name:'帮你记',exact:true}).click();
    await capture.waitFor();
    await install();
    if(home)await picker.selectOption('direct');
    const raw=home?'  请写一份旅行报告\n请原样保留「标题」  ':'  你好，想聊聊你的看法  ';
    await capture.fill(raw);
    await capture.press('Enter');
    const firstRaw=await wait(0);
    assert.equal(firstRaw.direct,true);
    assert.equal(firstRaw.mode,'note');
    assert.equal(firstRaw.question,raw);
    assert.equal(firstRaw.interpret??firstRaw.channel??firstRaw.context??firstRaw.work??firstRaw.workspace,undefined);
    assert.equal((await read()).studio.turns[0].direct,true);
    assert.equal((await read()).projectTripPlan,undefined);
    assert.equal((await read()).studio.kind,'note');
    assert.equal(await page.evaluate(()=>window.historyRequests.length+window.decisions.length),0);
    const protectedBooking=await page.evaluate(async k=>{
      const note=JSON.parse(localStorage.getItem(k)).notes[0];
      const {submitStudio}=await import('/src/data/studioStore.ts');
      try{await submitStudio(note,'note','预订',undefined,undefined,{direct:true,bookingFor:{category:'transport',day:0}})}
      catch(e){return e.message}
    },key);
    assert.match(protectedBooking,/直接对话/);
    assert.equal((await requests()).length,1);
    const receipt=page.locator('.qds-author > .qds-process').last();
    await receipt.locator(':scope > summary').click();
    await receipt.getByText('查看本次发送内容',{exact:true}).click();
    assert.equal(await receipt.locator('pre').textContent(),raw);
    await receipt.locator(':scope > summary').click();
    const follow=page.getByLabel('继续梳理',{exact:true});
    await picker.selectOption('direct');
    const retryText='  请查机票，保留空格  ';
    await page.evaluate(()=>window.rejectNext=true);
    await follow.fill(retryText);await follow.press('Enter');
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[1]?.error,key);
    assert.equal(await page.locator('.qds-interrupted details').count(),0);
    await page.locator('.qds-interrupted').getByText(/重新核对账户并发送原话/).waitFor();
    assert.match((await read()).studio.turns[1].error,/请重新测试连接/);
    await button('重试').last().click();
    const secondRaw=await wait(2);
    await page.locator('.qds-interrupted').getByText(/下方已有重试后的回复/).waitFor();
    assert.equal(await page.locator('.qds-interrupted').getByRole('button',{name:'重试'}).count(),0);
    assert.match((await read()).studio.turns[1].error,/请重新测试连接/);
    assert.equal(secondRaw.direct,true);
    assert.equal(secondRaw.question,retryText);
    assert.equal(secondRaw.context,undefined);
    assert.equal((await requests()).length,3);
    assert.equal((await read()).projectTripPlan,undefined);
    await picker.selectOption('direct');
    await follow.fill('仅本机，查看之前的旅行记录');await follow.press('Enter');
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[3]?.result,key);
    assert.ok((await read()).studio.turns[3].workspace.localOnly);
    assert.equal((await requests()).length,3);
    assert.equal(await page.evaluate(()=>window.historyRequests.length),0);
    await page.evaluate(()=>window.dropReply=true);
    await picker.selectOption('direct');
    await follow.fill('  已提交的原话  ');await follow.press('Enter');
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[4]?.error,key);
    const failed=page.locator('.qds-interrupted').last();
    await failed.getByText('查看等待时间',{exact:true}).click();
    await failed.getByText(/本轮用时.*受理.*Agent 重试 1 次/).waitFor();
    const interrupted=(await read()).studio.turns[4];
    assert.ok(interrupted.timing.receivedMs>=interrupted.timing.firstRetryMs);
    assert.equal(interrupted.timing.firstTextMs,undefined);
    assert.equal(interrupted.result,undefined);
    await failed.getByText('查看本次发送内容',{exact:true}).click();
    assert.equal(await failed.locator('pre').textContent(),'  已提交的原话  ');
    assert.equal((await requests()).length,4);
    await page.reload();
    await nav.waitFor();
    assert.ok((await read()).studio.turns[0].direct);
    assert.deepEqual((await read()).studio.turns[4].timing,interrupted.timing);
    assert.equal(await page.evaluate(async k=>{
      const note=JSON.parse(localStorage.getItem(k)).notes[0],id=note.studio.turns[0].id;
      const {sentStudioText}=await import('/src/data/studioStore.ts');
      return !!sentStudioText(note.id,id,id);
    },key),false);
    const project=await page.evaluate(async()=>{
      const {answerProjectMessage}=await import('/ui/workbench/projectChatAnswer.ts');
      const {ProjectAssistantRequest}=await import('/ui/workbench/projectAssistantRequest.ts');
      const {timingLabel}=await import('/src/data/studioProgress.ts');
      let notify,calls=0;
      window.quandeckDesktop={
        onProjectChatProgress:callback=>{notify=callback;return ()=>{notify=undefined}},
        answerProjectChat:async input=>{
          calls++;
          notify({...input,projectId:'unrelated',stage:'reconnecting'});
          notify({...input,stage:'reading'});
          notify({...input,stage:'accepted'});
          notify({...input,stage:'responding',text:'测试回复'});
          return {...input,sourceSessionId:'test',answer:'测试回复'};
        },
      };
      const answer=await answerProjectMessage({project:{id:'team'}},{body:''},[],'核对分工',()=>{},new ProjectAssistantRequest(),[]);
      return {calls,detached:!notify,timing:answer.timing,label:timingLabel(answer.timing)};
    });
    assert.equal(project.calls,1);
    assert.ok(project.detached);
    assert.ok(project.timing.acceptedMs<=project.timing.firstTextMs&&project.timing.firstTextMs<=project.timing.receivedMs);
    assert.equal(project.timing.retries,undefined);
    assert.match(project.label,/受理.*收到首段/);
    }catch(error){
      const page=context.pages()[0];
      if(page)console.error('Channel scenario',home?'home':'note',(await page.locator('body').innerText({timeout:2000}).catch(()=>'')).slice(-900));
      throw error;
    }finally{await context.close()}
  }
  assert.deepEqual(errors,[]);
  console.log('Chat channels: direct relay, local-only override, ephemeral receipt, both captures, keyboard and pointer, responsive widths, scoped prompts, retry after a switch, saved note and reload passed');
}finally{await browser.close()}
