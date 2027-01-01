// Use the real launchers, note deletion and search. Only the desktop transport
// and the Agent's reply are synthetic. Each scenario starts with an empty profile.
import assert from 'node:assert/strict';
import {dialogueShape} from '../desktop/app/travel-dialogue.mjs';
import {withBrowser} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const title='我想去海湾',answer='北岸适合傍晚散步。';
await withBrowser(async newPage=>{
  for(const scenario of ['home','notes','leave','retry','save','race','manual']){
    const page=await newPage({viewport:{width:1360,height:870},locale:'zh-CN',reducedMotion:'reduce'});
    const errors=[];
    page.setDefaultTimeout(13000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
    const nav=page.getByRole('navigation',{name:'主导航'});
    const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
    const directory=async()=>{
      await button('展开导航').click();
      await button('笔记库',page.getByRole('dialog',{name:'工作台导航'})).click();
      await page.getByLabel('搜索笔记',{exact:true}).waitFor();
    };
    const finish=()=>page.evaluate(()=>window.finish());
    const save=button('保存为笔记');
    try{
      await page.goto(origin);
      await nav.waitFor();
      await page.evaluate(async title=>{
        const {createStudio}=await import('/src/data/studioStore.ts');
        const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
        await createStudio(blankNote('old-trip'),title,true);
      },title);
      await directory();
      const old=page.locator('[data-library-id="old-trip"]');
      await old.hover();
      await button('删除笔记「'+title+'」').click();
      await button('删除笔记',page.getByRole('dialog',{name:'删除「'+title+'」？'})).click();
      await old.waitFor({state:'detached'});
      const deleted=await read();
      assert.deepEqual(deleted.notes,[]);
      assert.deepEqual(deleted.deletedNoteIds,['old-trip']);
      await page.reload();
      await nav.waitFor();
      if(scenario==='notes'||scenario==='manual')await button('帮你记',nav).click();
      await page.evaluate(({key,shape,scenario})=>{
        window.requests=[];window.stops=[];window.writes=0;
        window.quandeckDesktop={
          readKnowledge:async()=>localStorage.getItem(key),
          compareKnowledge:async(before,after)=>{
            if(localStorage.getItem(key)!==before)return false;
            window.writes++;
            if(scenario==='race'&&window.writes===1)await new Promise(resolve=>window.allowWrite=resolve);
            localStorage.setItem(key,after);
            return true;
          },
          onNoteAnswerProgress:()=>()=>{},
          stopAssistant:async id=>{window.stops.push(id);return {requestId:id,stopped:true}},
          composeStudio:async input=>{
            const {noteId,requestId,mode,revision}=input;
            window.requests.push(input);
            if(scenario==='retry'&&window.requests.length===1)throw Error('模拟连接中断');
            await new Promise(resolve=>window.finish=resolve);
            return {noteId,requestId,mode,revision,shape,at:new Date().toISOString(),raw:shape.answer,
              sourceIds:[noteId+'@'+revision],stats:[],coverOnly:true};
          },
        };
      },{key,shape:dialogueShape(answer),scenario});
      const prompt=page.getByLabel('写下想法',{exact:true});
      await prompt.fill(title);
      if(scenario==='manual'){
        await page.getByLabel('更改本次操作').selectOption('record');
        await button('记下').click();
        await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes.length===1,key);
        assert.equal((await read()).notes[0].title,title);
        assert.deepEqual(await page.evaluate(()=>window.requests),[]);
      }else{
        if(scenario==='notes')await button('探索地点').click();
        else await prompt.press('Enter');
        await save.waitFor();
        if(scenario==='retry'){
          await button('重试').click();
          await page.waitForFunction(()=>window.requests.length===2);
        }
        await page.waitForFunction(()=>!!window.finish);
        const request=await page.evaluate(()=>window.requests.at(-1));
        assert.equal(request.discovery,true);
        assert.equal(request.dialogue,true);
        assert.equal(request.question,title);
        assert.notEqual(request.noteId,'old-trip');
        assert.deepEqual(await read(),deleted);
        assert.equal(await page.evaluate(()=>window.writes),0);
        if(scenario==='leave'){
          await button('返回笔记库 · 帮你记',page.locator('.qds-header')).click();
          await page.waitForFunction(()=>window.stops.length===1);
          await finish();
          await page.evaluate(async id=>{
            const {studioJobs}=await import('/src/data/studioStore.ts');
            const {readDiscovery}=await import('/src/data/discoveryStore.ts');
            if(studioJobs(id)?.length||readDiscovery(id))throw Error('closed preview retained');
          },request.noteId);
        }else{
          if(scenario==='race'){
            await save.click();
            await page.waitForFunction(()=>!!window.allowWrite);
          }
          await finish();
          if(scenario==='race')await page.evaluate(()=>window.allowWrite());
          await page.getByText(answer,{exact:false}).first().waitFor();
          if(scenario==='notes'){
            await button('暂不关联').click();
            await page.getByRole('group',{name:'确认项目归属'}).waitFor({state:'hidden'});
          }
        }
        if(scenario==='save'||scenario==='race'){
          if(scenario==='save'){
            await save.press('Enter');
            await save.waitFor({state:'hidden'});
            assert.equal(await page.evaluate(()=>window.writes),1);
          }
          await page.waitForFunction(k=>!!JSON.parse(localStorage.getItem(k)).notes[0]?.studio?.turns[0]?.result,key);
          const saved=await read();
          assert.deepEqual(saved.notes.map(n=>n.id),[request.noteId]);
          assert.deepEqual(saved.deletedNoteIds,['old-trip']);
          assert.equal(saved.notes[0].studio.turns[0].result.shape.answer,answer);
          assert.equal(await page.evaluate(()=>window.requests.length),1);
          await page.reload();await directory();
          await page.locator('[data-library-id="'+request.noteId+'"]').click();
          await page.getByText(answer,{exact:false}).first().waitFor();
        }else{
          assert.deepEqual(await read(),deleted);
          assert.equal(await page.evaluate(()=>window.writes),0);
          await directory();
          await page.getByLabel('搜索笔记',{exact:true}).fill(title);
          await page.getByText('没有找到匹配的笔记').waitFor();
          await page.reload();await nav.waitFor();
          await page.keyboard.press('Control+k');
          const input=page.getByLabel('搜索项目、笔记、任务或成果');
          await input.fill(title);await input.press('Enter');
          await page.locator('.qd-knowledge-hits .qd-knowledge-empty').first().waitFor();
          assert.equal(await page.locator('.qd-knowledge-hit').count(),0);
          assert.deepEqual(await read(),deleted);
        }
      }
      assert.deepEqual(errors,[]);
      console.log('PASS discovery',scenario);
    }catch(error){
      console.error(scenario,errors,(await page.locator('body').innerText()).slice(-650));
      throw error;
    }finally{await page.context().close()}
  }
});
