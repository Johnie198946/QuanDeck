import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createAttachmentPreview} from '../desktop/app/attachment-preview.mjs';
import {slidesFixture} from './fixtures/slide-deck.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const out=process.env.QUANDECK_UI_OUTPUT||'output/note-slides';
await mkdir(out,{recursive:true});
const root=await mkdtemp(path.join(tmpdir(),'qd-slides-'));
const key='quandeck.personal-knowledge.v1';
const title='春季工作室 · 讲解稿';
const target='展览 评审.pptx';
const filename=path.join(root,target),original=slidesFixture();
const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"><text x="10" y="32">旧木回收</text></svg>';
try{
  await writeFile(filename,original);
  await writeFile(path.join(root,'工艺.svg'),svg);
  const service=createAttachmentPreview({readRun:async id=>id==='run-deck'?{projectPath:root}:null});
  for(const closed of [false,true])await withIsolatedPage({viewport:{width:1420,height:920},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
    const errors=[],reads=[];
    page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)});
    page.setDefaultTimeout(11000);
    page.setDefaultNavigationTimeout(90000);
    const shot=name=>page.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});
    try{
      await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
      const button=(name,scope=page)=>scope.getByRole('button',{name,exact:typeof name==='string'});
      const note=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
      await page.exposeFunction('__localSlide',async(id,file)=>{
        const data=await service.preview(id,file);
        reads.push([id,file]);
        if(data.kind==='slides')return {...data,pictures:data.pictures.map(p=>({...p,bytes:[...p.bytes]}))};
        return {...data,bytes:[...data.bytes]};
      });
      await page.goto(url);
      await button('帮你记').waitFor();
      await page.evaluate(async({key,title,target,closed})=>{
        const {localDataSource:api}=await import('/src/data/repository.ts');
        const {makeSelection}=await import('/src/data/knowledgeNotes.ts');
        const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
        const at=m=>new Date(Date.now()-m*60000).toISOString(),noteId='workshop',body='先说清楚木工课的三个步骤。';
        const note={id:noteId,title,body,revision:1,createdAt:at(80),updatedAt:at(5),attachments:[],history:[],expansions:[],
          studio:{kind:'note',manual:true,fromExisting:true,seed:title,work:{refs:[]},turns:[],clips:[],favorites:[]}};
        localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
        const {projectId}=await api.createProject({name:'春季工作室'});
        const source={noteId,lineIndex:0,selection:makeSelection(body,0,body.length)};
        const task='为木工开放日出一份讲解稿';
        const {taskId}=await api.createTaskWithAttachments(task,[],projectId,{key:noteSelectionTaskKey(source,task),title:task,noteSource:source});
        api.mutateRuntimeProject(projectId,p=>{
          const current=p.tasks[taskId],sid='run-studio';
          current.sessionIds=[sid];current.createdAt=at(50);current.inputs[0].at=at(50);
          if(closed)current.manualClosure={manual:'complete',at:at(3)};
          p.sessions[sid]={id:sid,taskId,agentId:'codex',origin:'dispatch',title:task,tokens:null,step:null,subAgents:[],
            status:'cancelled',startedAt:at(40),lastActivity:at(8),dispatchPhase:'acknowledged',
            rounds:[{id:'v2',reply:(closed?'## P01 选择材料\n\n先介绍两种木料。\n\n## P02 讲师示范\n\n现场演示制作。':'先从材料说起，讲师示范放在第二页。')+
              '\n\n[讲解稿](./'+target+') · [工艺示意](./工艺.svg)',at:at(8)}],
            runtime:{runId:'run-deck',relay:true,purpose:'execution',projectId,taskId,publicReplyIds:['v2'],
              stoppedConfirmed:true,taskInputIds:[current.inputs[0].id]}};
        });
      },{key,title,target,closed});
      async function openNote(){
        await page.reload();
        await button('帮你记').click();
        await button(title).click();
        await page.evaluate(key=>{
          window.quandeckDesktop={
            readKnowledge:async()=>localStorage.getItem(key),
            compareKnowledge:async(before,payload)=>{
              if(localStorage.getItem(key)!==before)return false;
              localStorage.setItem(key,payload);return true;
            },
            previewRunAttachment:async(id,path)=>{
              const data=await window.__localSlide(id,path);
              return data.kind==='slides'?{...data,pictures:data.pictures.map(p=>({...p,bytes:Uint8Array.from(p.bytes)}))}:
                {...data,bytes:Uint8Array.from(data.bytes)};
            },
          };
        },key);
      }
      await openNote();
      await button('本篇任务 · 1').click();
      await button(/^放大阅读 · /,page.getByRole('dialog',{name:'任务与结果'})).click();
      await page.getByRole('dialog',{name:'阅读任务回复'}).waitFor();
      await button(closed?'接着做':'继续追问').waitFor();
      console.log('Task capsule result',closed);
      const files=page.locator('.qn-work-files:visible').first();
      const file=button('预览附件：讲解稿',files);
      const follow=page.getByRole('textbox',{name:/^追问$|记录进展或补充任务要求/});
      if(closed){
        const use=button('使用回复');
        await use.click();
        const options=page.getByRole('dialog',{name:'使用回复'});
        await button('选段写入',options).waitFor();
        await button(/按大纲建 2 页/,options).waitFor();
        assert.ok(await options.evaluate(el=>{
          const menu=el.getBoundingClientRect(),dialog=el.closest('dialog').getBoundingClientRect();
          return menu.top>=dialog.top&&menu.right<=dialog.right&&menu.bottom<=dialog.bottom;
        }));
        await shot('reader-actions');
        await page.keyboard.press('Escape');
        await options.waitFor({state:'hidden'});
        assert.ok(await use.evaluate(el=>document.activeElement===el));
      }else{
        assert.ok(!await follow.isVisible(),'the empty task composer should be folded');
        await button('继续追问').click();
        await follow.fill('保留原先的开头。');
        await button('收起追问').click();
        await page.waitForFunction(()=>document.activeElement?.textContent==='继续追问');
        assert.ok(!await follow.isVisible());
        await page.keyboard.press('Control+j');
        await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='追问');
        assert.equal(await follow.inputValue(),'保留原先的开头。');
        await button('收起追问').click();
      }
      assert.equal(await page.getByText(/\[讲解稿\]\(/).count(),0);
      assert.equal(await button('预览附件：工艺示意').count(),1);
      await shot(closed?'closed':'open');
      await file.click();
      const modal=page.getByRole('dialog',{name:'附件：讲解稿'});
      await modal.getByRole('img',{name:'第 1 页简化预览'}).waitFor();
      await button('下一页',modal).click();
      await modal.getByRole('img',{name:'第 2 页简化预览'}).waitFor();
      await shot('slides');
      await button('看文字',modal).click();
      await modal.getByText('讲师先演示，随后分组练习。',{exact:true}).waitFor();
      await button('追问这一页',modal).click();
      const prefix='关于《'+target+'》第 2 页「讲师安排」，';
      if(closed){
        await page.waitForFunction(prefix=>Array.from(document.querySelectorAll('textarea,input')).some(el=>el.value===prefix),prefix);
        await shot('next-task');
        assert.equal((await note()).pageBook,undefined);
        assert.deepEqual(errors,[]);
        console.log('PASS closed reply → new follow-up prefilled, not submitted');
        return;
      }
      await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')?.includes('追问'));
      assert.equal(await follow.inputValue(),'保留原先的开头。\n'+prefix);
      await shot('follow');
      await file.click();
      await button('按页建子页',modal).click();
      const create=page.getByRole('dialog',{name:'新建子页'});
      await create.waitFor();
      assert.equal(await create.getByLabel('标题 2').inputValue(),'讲师安排');
      await shot('split');
      await writeFile(filename,slidesFixture('已变更'));
      await button('创建 2 页',create).click();
      await create.getByText(/演示稿已变化/).waitFor();
      assert.equal((await note()).pageBook,undefined);
      await writeFile(filename,original);
      await create.getByLabel('标题 2').fill('讲师示范');
      await button('创建 2 页',create).click();
      await create.waitFor({state:'hidden'});
      const first=await note();
      assert.deepEqual(first.pageBook.items.map(p=>p.title),['一把椅子的诞生','讲师示范']);
      assert.equal(first.pageBook.items[1].body,'讲师先演示，随后分组练习。');
      assert.equal(first.body,'先说清楚木工课的三个步骤。');
      assert.equal(first.studio.turns.length,0);
      assert.ok(reads.filter(([id,file])=>id==='run-deck'&&file==='./'+target).length>=4);
      if(await button('关闭阅读').isVisible())await button('关闭阅读').click();
      await page.getByRole('tab',{name:/第 2 页 · 讲师示范/}).click();
      const source=button('预览附件：讲解稿',page.locator('.qnp-page-info'));
      await button('管理页面').click();
      await page.getByRole('dialog',{name:'管理页面'}).getByRole('button',{name:/讲师示范/}).press('Alt+ArrowUp');
      await page.getByRole('tab',{name:/第 1 页 · 讲师示范/}).waitFor({state:'attached'});
      await button('关闭管理页面',page.getByRole('dialog')).click();
      await source.click();
      await modal.getByRole('img',{name:'第 2 页简化预览'}).waitFor();
      await page.keyboard.press('Escape');
      await shot('original');
      await writeFile(filename,slidesFixture('换过的稿件'));
      await source.click();
      await modal.getByText(/原演示稿已变化/).waitFor();
      await page.keyboard.press('Escape');
      await writeFile(filename,original);
      await button('本篇任务 · 1').click();
      await button(/^放大阅读 · /,page.getByRole('dialog',{name:'任务与结果'})).click();
      await page.getByRole('dialog',{name:'阅读任务回复'}).waitFor();
      await button('预览附件：工艺示意',files).click();
      await button('选用 SVG').click();
      await button('复制源码').first().waitFor();
      await shot('draw');
      await page.keyboard.press('Escape');
      await page.evaluate(async()=>{
        delete window.quandeckDesktop;
        const {localDataSource:api}=await import('/src/data/repository.ts');
        const project=(await api.listProjects()).find(p=>p.sessions['run-studio']);
        api.mutateRuntimeProject(project.project.id,p=>{
          const s=p.sessions['run-studio'],at=new Date().toISOString();
          s.lastActivity=at;
          s.rounds.push({id:'v3',reply:'第三轮只提供文字建议。',at});
          s.runtime.publicReplyIds.push('v3');
        });
      });
      await openNote();
      await page.getByRole('tab',{name:/第 1 页 · 讲师示范/}).click();
      await source.click();
      await modal.getByRole('img',{name:'第 2 页简化预览'}).waitFor();
      await page.keyboard.press('Escape');
      await button('本篇任务 · 1').click();
      await button(/^放大阅读 · /,page.getByRole('dialog',{name:'任务与结果'})).click();
      await page.getByRole('dialog',{name:'阅读任务回复'}).waitFor();
      await page.getByText('第三轮只提供文字建议。',{exact:true}).first().waitFor();
      assert.equal(await file.count(),0,'no old attachments on the new turn');
      await page.getByLabel('选择历史回复').selectOption({index:1});
      await file.click();
      await modal.getByRole('img',{name:'第 1 页简化预览'}).waitFor();
      await page.keyboard.press('Escape');
      await shot('history');
      console.log('PASS manuscript and history keep the original deck through a text-only follow-up');
      assert.deepEqual(errors,[]);
      console.log('PASS result → preview → preserve draft → active task → stale deck rejected → selected pages → use SVG');
    }catch(e){
      console.error((await page.locator('body').innerText()).slice(0,900));
      await shot('error').catch(()=>{});
      throw e;
    }
  });
}finally{await rm(root,{recursive:true,force:true})}
