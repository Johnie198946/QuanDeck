// The real Home/Notes, sidebar, progress store, receipt reader and portal.
// Replace only transport and image hosts. Never connect to an account.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {dialogueShape} from '../desktop/app/travel-dialogue.mjs';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const output=process.env.QUANDECK_UI_OUTPUT;
if(output)await mkdir(output,{recursive:true});
const key='quandeck.personal-knowledge.v1';
const answer='北岸有一段可以步行的温泉街，傍晚比较安静。';
const source='https://guide.example.org/shore';
const shape=dialogueShape(answer+'\n'+String.fromCharCode(96).repeat(3)+'quandeck-travel\n'+JSON.stringify({
  area:'海湾',sources:[['s1','北岸指南',source]],places:[['p1','北岸温泉街','海湾','温泉','沿河散步','s1','北岸温泉街']],
  profiles:[{id:'p1',reason:'散步后就能泡温泉',photos:['unavailable','shore'].map(n=>[source+'/'+n+'.jpg',source,'北岸雪景','北岸指南'])}]
})+'\n'+String.fromCharCode(96).repeat(3));
const errors=[];
try{
  for(const home of [true,false]){
    const page=await browser.newPage({viewport:{width:1512,height:875},locale:'zh-CN'});
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
    const capture=async name=>{if(output)await page.screenshot({path:output+'/'+(home?'home-':'note-')+name+'.png',animations:'disabled'})};
    const button=name=>page.getByRole('button',{name,exact:true});
    const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
    const image=Promise.withResolvers();
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    await page.route(source+'/shore.jpg',async route=>{
      await image.promise;
      await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><rect width="640" height="420" fill="#bbcddc"/></svg>'});
    });
    await page.addInitScript(({key,shape,follow})=>{
      let data,question,notify,finish;
      window.requests=[];window.lookups=[];window.answers=[];
      window.ask=(id,questions)=>new Promise(resolve=>{
        const studioRequestId=window.requests.at(-1).requestId;
        question({id,tool:'codex',questions,optional:true,studioRequestId},reply=>{
          question({id,closed:true});
          window.answers.push(reply);
          resolve(reply);
        });
      });
      window.finish=()=>finish();
      window.quandeckDesktop={
        bootstrap:async()=>{data=(await import('/src/data/repository.ts')).localDataSource;return {}},
        getConnection:async()=>({baseUrl:'http://127.0.0.1:1',token:''}),
        onStorageError:()=>()=>{},onNavigate:()=>()=>{},onSnapshot:fn=>data.subscribe(fn),command:(name,args)=>data[name](...args),
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(a,b)=>{if(localStorage.getItem(key)!==a)return false;localStorage.setItem(key,b);return true},
        onNoteAnswerProgress:fn=>{notify=fn;return ()=>{if(notify===fn)notify=undefined}},
        onAgentQuestion:fn=>{question=fn;return ()=>{if(question===fn)question=undefined}},
        loadIdeaAlbum:async q=>{window.lookups.push('album');return {...q,photos:[]}},
        notePlaceGuide:async()=>{window.lookups.push('guide')},travelPicture:async()=>'',
        googleNoteMapFrame:async()=>{window.lookups.push('map');throw Error('地图未连接')},
        composeStudio:async input=>{
          const {mode,requestId,noteId,revision}=input;
          window.requests.push(input);
          const events=studio=>notify({requestId,noteId,stage:'responding',studio:{stage:'searching',provider:'codex',...studio}});
          const response={mode,requestId,noteId,revision,at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],
            shape:follow,raw:follow.answer,stats:[{provider:'codex',requestId}],coverOnly:true};
          if(window.requests.length>1)return response;
          events({source:'responding',update:'我先了解你喜欢的旅行方式。'});
          const answers=[];
          for(const [i,qs] of [[{id:'q0',question:'想体验什么？',options:[{label:'自然风景和温泉'},{label:'城市漫步'}]},
            {id:'q1',question:'大概几天？',options:[]}],[{id:'q0',question:'从哪里出发？',options:[]}]].entries()){
            const reply=await window.ask('form'+i,qs);
            for(const q of qs){
              const value=reply?.answers[q.id]?.answers[0];
              if(value)answers.push({question:q.question,answer:value});
            }
            events({answers:[...answers],update:undefined});
          }
          events({text:shape.answer});
          await new Promise(resolve=>{finish=resolve});
          return {...response,answers,shape,raw:shape.answer};
        }
      };
    },{key,shape,follow:dialogueShape('这趟更看重安静还是交通方便？')});
    try{
      await page.goto(origin);
      const nav=page.getByRole('navigation',{name:'主导航'});
      await nav.waitFor();
      if(!home)await nav.getByRole('button',{name:'帮你记',exact:true}).click();
      const prompt=page.getByLabel('写下想法',{exact:true});
      await prompt.fill('我过年想去日本');
      if(home)await prompt.press('Enter');else await button('一起梳理').click();
      const panel=page.locator('.qd-studio-question-slot .qd-runtime-request');
      await panel.waitFor();
      assert.equal(await page.getByRole('dialog').count(),0);
      const first=await page.evaluate(()=>window.requests);
      assert.equal(first.length,1);
      assert.equal(first[0].question,'我过年想去日本');
      assert.equal(first[0].dialogue,true);
      assert.ok(!first[0].interpret);
      const option=panel.getByLabel('自然风景和温泉');
      const step=panel.locator('legend');
      assert.equal(await step.count(),1);
      assert.equal(await step.innerText(),'想体验什么？');
      await option.check();
      await capture('question');
      await button('下一题').press('Enter');
      const days=panel.getByRole('textbox',{name:/大概几天/});
      assert.ok(await days.evaluate(el=>el===document.activeElement));
      await days.fill('还没想好');
      await button('上一题').click();
      assert.ok(await option.isChecked());
      await panel.getByRole('textbox').fill('我想泡温泉');
      assert.ok(!await option.isChecked());
      await option.check();
      await button('下一题').click();
      assert.equal(await days.inputValue(),'还没想好');
      await days.fill('');
      await capture('second');
      await button('上一题').click();
      assert.equal(await page.evaluate(()=>window.requests.length),1);
      assert.equal(await page.evaluate(()=>window.answers.length),0);
      assert.equal(await page.getByText('停止补充',{exact:true}).count(),0);
      await button('发送回答').click();
      await panel.getByRole('textbox',{name:/从哪里出发/}).fill('香港出发，两个人');
      await button('发送回答').press('Enter');
      await page.locator('.qds-stream').getByText(answer).waitFor();
      await page.evaluate(()=>window.finish());
      await page.locator('.qds-ideas .qds-tile').waitFor();
      assert.equal(await page.locator('.qds-progress,.qds-illustration').count(),0);
      assert.equal((await read()).studio.turns[0].result.shape.profiles[0].photos.length,0);
      image.resolve();
      for(const region of ['.qds-ideas','.qds-thread'])
        await page.locator(region+' img[data-ready][src$="/shore.jpg"]').first().waitFor();
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[0].result.shape.profiles[0].photos.length===1,key);
      await capture('cards');
      const saved=await read();
      assert.deepEqual(await page.evaluate(()=>window.lookups),[]);
      assert.deepEqual(saved.studio.turns[0].result.answers.map(r=>r.answer),['自然风景和温泉','香港出发，两个人']);
      assert.equal(saved.studio.turns[0].result.shape.profiles[0].photos[0].url,source+'/shore.jpg');
      if(home)await page.locator('.qds-thread').getByRole('button',{name:'更多',exact:true}).click();
      else{
        const next=page.getByLabel('继续梳理',{exact:true});
        await next.fill('安静一点，五天够吗？');await next.press('Enter');
      }
      await page.getByText('这趟更看重安静还是交通方便？',{exact:true}).first().waitFor();
      await button('写下回答').click();
      assert.ok(await page.getByLabel('继续梳理',{exact:true}).evaluate(el=>el===document.activeElement));
      const calls=await page.evaluate(()=>window.requests);
      assert.equal(calls.length,2);
      assert.equal(calls[1].noteId,first[0].noteId);
      assert.equal(calls[1].dialogue,true);
      assert.equal(!!calls[1].expandIdeas,home);
      assert.match(calls[1].context,/香港出发，两个人/);
      assert.doesNotMatch(calls[1].context,/未定也能先给|逐项说明取舍/);
      const reopened=(await read()).id;
      await page.reload();
      await nav.waitFor();
      await nav.getByRole('button',{name:'帮你记',exact:true}).click();
      if(!await page.locator('.qds-work').isVisible())await page.getByText('我过年想去日本',{exact:true}).first().click();
      await page.locator('.qds-thread img[data-ready][src$="/shore.jpg"]').first().waitFor();
      assert.equal((await read()).id,reopened);
      assert.equal(await page.locator('.qds-me').getByText('香港出发，两个人',{exact:false}).count(),1);
      assert.deepEqual(await page.evaluate(()=>window.requests),[]);
      await capture('reopen');
      console.log(home?'Home':'Notes','passed',calls.map(c=>c.mode));
    }catch(e){
      image.resolve();await capture('failed');
      console.error(await page.evaluate(()=>[window.requests?.map(r=>[r.mode,r.dialogue]),document.body.innerText.slice(-550)]));
      throw e;
    }finally{await page.close()}
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
