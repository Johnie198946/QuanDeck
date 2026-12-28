// Run against the local preview with the test-only Chromium wrapper. No network
// requests, real files, account data or OS clipboard are used by this test.
import assert from 'node:assert/strict';
import {homedir} from 'node:os';
import {mkdir,writeFile} from 'node:fs/promises';
import {composeStudio} from '../desktop/app/travel-studio.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const out=process.env.QUANDECK_UI_OUTPUT||'output/photo-brief';
const key='quandeck.personal-knowledge.v1';
const browser=await chromium.launch({executablePath:homedir()+'/.codex/browser-tests/chromium'});
const summary='## 明年重点\n\n先做渠道试点〔图 1〕，再做季度客户培训〔图 6〕。\n\n## 营销材料草稿\n\n让每次试用都能验证业务价值。\n\n## 执行方案\n\n首季度制作演示稿，负责人待确认。';
const makePhotos=async(page,n)=>{
  const images=await page.evaluate(n=>Array.from({length:n},(_,i)=>{
    const canvas=document.createElement('canvas');canvas.width=820;canvas.height=480;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle=['#123a46','#2f5142','#865035','#334574'][i%4];ctx.fillRect(0,0,820,480);
    ctx.fillStyle='#fff';ctx.font='bold 42px sans-serif';ctx.fillText('年度规划  /  '+(i+1),45,80);
    ctx.font='30px sans-serif';ctx.fillText(['渠道试点','上半年培训','合作伙伴','行业材料','产品演示','季度客户培训'][i%6],45,152);
    ctx.fillText('Phase '+(i+1)+'    客户体验',45,222);
    for(let j=1;j<5;j++){ctx.fillStyle='#a6c9c2';ctx.fillRect(50+153*(j-1),425-j*36,95,j*36)}
    return canvas.toDataURL().split(',')[1];
  }),n);
  return images.map((s,i)=>({name:'计划-'+(i+1)+'.png',mimeType:'image/png',buffer:Buffer.from(s,'base64')}));
};
async function scenario(width,kind){
  const context=await browser.newContext({viewport:{width,height:940},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  const page=await context.newPage(),errors=[],calls=[],inputs=[];
  const legacy=kind==='legacy'||kind==='retry';
  const continuing=kind==='continue'||legacy;
  const button=(name,area=page)=>area.getByRole('button',{name,exact:true});
  const home=page.locator('.qds-start.compact');
  const fileBox=area=>area.locator('input[type=file][multiple][aria-label="选择照片文件"]');
  const shot=name=>page.screenshot({path:out+'/'+width+'-'+name+'.png',animations:'disabled'});
  const notes=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k))?.notes||[],key);
  const check=async area=>{
    const bad=await area.evaluate(el=>[el,...el.querySelectorAll('.qds-actions,.qds-photo-options,.qds-prompt,.qn-message-media,.composer,.composeTools')]
      .filter(v=>v.clientWidth&&v.scrollWidth>v.clientWidth+3).map(v=>[v.className,v.clientWidth,v.scrollWidth]));
    assert.deepEqual(bad,[]);
  };
  const install=()=>page.evaluate(k=>{
    window.photoTick=()=>{};
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(k),
      compareKnowledge:async(before,json)=>{
        if(localStorage.getItem(k)!==before)return false;
        localStorage.setItem(k,json);return true;
      },
      saveAttachment:async(project,{name,bytes,type})=>{
        const id=crypto.randomUUID();
        sessionStorage.setItem('img:'+id,btoa(Array.from(new Uint8Array(bytes),v=>String.fromCharCode(v)).join('')));
        const digest=await crypto.subtle.digest('SHA-256',bytes);
        return {id,name,type,size:bytes.byteLength,sha256:Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')};
      },
      readKnowledgeImage:async(_,id)=>Uint8Array.from(atob(sessionStorage.getItem('img:'+id)),c=>c.charCodeAt(0)),
      removeAttachment:async(_,id)=>sessionStorage.removeItem('img:'+id),
      composeStudio:async input=>{
        const library=JSON.parse(localStorage.getItem(k));
        const studio=library.notes.find(n=>n.id===input.noteId).studio;
        const saved=studio.turns.find(t=>t.id===input.requestId);
        if(saved?.continuation){
          const {checkNoteContinuation}=await import('/src/data/noteContinuation.ts');
          checkNoteContinuation(studio,saved,input);
        }
        return window.runFixture(input,library,(input.imageIds??[]).map(id=>sessionStorage.getItem('img:'+id)));
      },
      onNoteAnswerProgress:f=>{window.photoTick=f;return ()=>{window.photoTick=()=>{}}},
    };
  },key);
  try{
    page.setDefaultTimeout(kind==='batch'?75000:35000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
    let interrupted=false;
    await page.exposeFunction('runFixture',async(input,library,encoded)=>{
      assert.ok(!JSON.stringify(input).includes('base64'));
      inputs.push(input);
      if(kind==='plain'){
        const {mode,noteId,revision,requestId}=input,answer='测试结论。';
        return {mode,noteId,revision,requestId,sourceIds:[noteId+'@'+revision],at:new Date().toISOString(),raw:answer,stats:[],shape:readTravelReceipt({answer})};
      }
      const ticks=[];
      const progress=studio=>{
        if(studio.photoCheckpoint)ticks.push(page.evaluate(e=>window.photoTick(e),
          {noteId:input.noteId,requestId:input.requestId,stage:'responding',studio}));
      };
      try{return await composeStudio(input,{progress,
        connection:{tool:'codex',connectionId:'synthetic'},signal:new AbortController().signal,
        current:()=>true,readLibrary:()=>library,
        readAttachment:async id=>Buffer.from(encoded[input.imageIds.indexOf(id)],'base64'),
        assist:async req=>{
          calls.push(req.noteImages?.length??0);
          const ids=req.prompt.match(/图号依次是 ([\d、]+)/u)?.[1].split('、').map(Number);
          if(continuing&&!interrupted&&ids?.[0]===(legacy?5:1)){
            interrupted=true;throw Error('读取 Codex 模型列表超时，本次内容尚未发送，原文已保留。');
          }
          if(continuing&&!ids){
            assert.ok(req.prompt.startsWith(inputs[0].question));
            assert.ok(!req.prompt.includes('哪项任务'));
            for(let n=1;n<=15;n++)assert.equal(req.prompt.split('样本信号 '+n+' 号资料').length,2);
          }
          if(kind==='batch'&&!interrupted&&ids?.[0]===5){
            interrupted=true;throw Error('测试连接中断');
          }
          if(!ids&&input.imageIds.length===2)assert.match(req.prompt,/样本信号 6 号资料/);
          const sample='年度规划与渠道试点 最近修改：12月14日 10:59 【功能对比表】 样本信号 1 号资料，按季度核对各区域的试点进度与培训安排。\n'+
            '区域 | 试点范围 | 实施阶段 | 负责人 | 交付时间\n华东 | 伙伴培训 | 小范围验证 | 项目组 | 一季度\n华南 | 方案演示 | 联合评审 | 项目组 | 二季度\n'+
            '【下一步】整理试点反馈，核实目标与交付时间，再确定推广批次。';
          const answer=ids?{pages:ids.map(number=>({number,text:kind==='single'?sample:'样本信号 '+number+' 号资料',uncertain:number===2?'口径待确认':''}))}:{answer:kind==='single'?'## 白板要点\n\n整理出一个信号〔图 1〕。':summary};
          return {projectId:req.projectId,requestId:req.requestId,connectionId:req.connectionId,tool:'codex',
            contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'synthetic',output:{answer:JSON.stringify(answer)}};
        }
      })}finally{await Promise.all(ticks)}
    });
    await page.goto(url);await home.waitFor();
    if(kind==='plain'){
      const title='文字提问示例',original='归纳今年的三个设计目标。';
      await page.evaluate(({key,title,original})=>{
        const at=new Date().toISOString(),body='年度目标与试点进度。';
        const turn={id:crypto.randomUUID(),at,mode:'note',memoryScope:'',direct:true,question:original,error:'连接失败，尚未发送。'};
        const note={id:crypto.randomUUID(),title,body,revision:1,createdAt:at,updatedAt:at,attachments:[],expansions:[],history:[],
          studio:{kind:'note',seed:body,fromExisting:true,manual:true,clips:[],turns:[turn],favorites:[]}};
        localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
      },{key,title,original});
      await page.reload();await home.waitFor();await install();
      await button('打开帮你记',home).click();await button(title).click();
      await page.getByRole('tablist',{name:'笔记侧栏'}).getByRole('tab',{name:'对话'}).click();
      const field=page.getByRole('textbox',{name:/继续梳理|向 Agent 提问/});
      await field.fill('请继续。');await field.press('Enter');
      await page.waitForFunction(k=>!!JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[1]?.result,key);
      assert.deepEqual(inputs.map(i=>i.question),[original]);
      assert.ok(inputs[0].direct);
      assert.equal(await field.inputValue(),'');
      await page.getByText('请继续。 · 沿用原问题',{exact:true}).waitFor();
      await shot(kind);assert.deepEqual(errors,[]);
      console.log('PASS ordinary note, original text and delivery mode preserved');return;
    }
    if(kind!=='study'){
      assert.equal(await page.locator('[data-welcome]').count(),1);
      await page.evaluate(async()=>{
        const {localDataSource:api}=await import('/src/data/repository.ts');
        const {projectId}=await api.createProject({name:'产品规划示例'});
        await api.createTaskWithAttachments('整理季度演示稿',[],projectId);
        await api.createProject({name:'市场活动示例'});
      });
      await page.reload();await home.waitFor();
      await page.locator('[data-dashboard]:not([data-welcome])').waitFor();
      await button('快捷操作',home).waitFor();
      await check(home);
      if(width===1440){
        assert.ok(await home.locator('.qds-prompt').evaluate(el=>el.clientHeight<78));
        await shot('dashboard');
      }
    }
    await install();
    const photos=await makePhotos(page,continuing?15:8);
    if(width===1440)for(const [i,file] of photos.entries())await writeFile(out+'/ocr-example-'+(i+1)+'.png',file.buffer);
    if(kind==='study'){
      await button('打开帮你记',home).click();
      await page.getByRole('button',{name:/^做研究报告/}).click();
    }
    const area=kind==='study'?page.locator('.qds-start:not(.compact)'):home;
    const text=area.getByLabel('写下想法',{exact:true}),primary=area.locator('.qds-capture-action button');
    if(kind==='home'||continuing){
      await button('所属项目',home).click();
      const dialog=page.getByRole('dialog',{name:'项目与参考资料'});
      await dialog.getByText('产品规划示例',{exact:true}).click();
      await button('确认',dialog).click();
      await button('所属项目 · 产品规划示例',home).waitFor();
    }
    if(kind!=='study'){
      await button('快捷操作',home).click();
      await button('上传照片',area).waitFor();
      if(width===1440)await shot('shortcuts');
      await check(area);
    }
    const addPhotos=async()=>{
      assert.equal(await button('上传照片',area).count(),0);
      await button('添加素材',area).press('Enter');
      return button('从本机选择照片，可多选',page.getByRole('dialog',{name:'添加素材'}));
    };
    const upload=kind==='study'?await addPhotos():button('上传照片',area);
    if(kind==='single'){
      const [picker]=await Promise.all([page.waitForEvent('filechooser'),upload.click()]);
      await picker.setFiles(photos.slice(0,1));
      await text.fill('看图，分析，总结，入库');
      await area.getByText('逐图摘录与总结',{exact:true}).waitFor();
      await text.press('Enter');
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.notes[0]?.studio?.turns[0]?.result,key);
      const [note]=await notes(),turn=note.studio.turns[0];
      assert.deepEqual(calls,[1,0]);
      assert.equal(turn.media.photoBrief,'notes');
      assert.deepEqual(turn.methodPlan,{version:1,stage:'answer',method:'note',evidence:'photo-pages'});
      assert.match(note.body,/白板要点/);
      const figure=page.locator('.bodyContent .qn-paper-photo');
      await figure.waitFor();
      const cap=figure.locator('figcaption'),toggle=cap.locator('.qn-caption-toggle');
      assert.equal(await cap.locator('.qn-caption-head strong').innerText(),'年度规划与渠道试点');
      assert.equal(await figure.locator('img').getAttribute('alt'),'计划-1.png');
      await figure.locator('img').evaluate(el=>el.decode());
      await toggle.waitFor();
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      await figure.screenshot({path:out+'/caption.png',animations:'disabled'});
      await toggle.press('Enter');
      assert.equal(await toggle.getAttribute('aria-expanded'),'true');
      assert.match(await cap.innerText(),/整理试点反馈/);
      assert.equal(await cap.locator('table tbody tr').count(),2);
      await figure.screenshot({path:out+'/expanded.png',animations:'disabled'});
      await toggle.click();
      await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{window.copiedCaption=s}}}));
      await button('复制图 1 的说明',cap).click();
      assert.ok((await page.evaluate(()=>window.copiedCaption)).includes(turn.result.photoPages[0].text));
      await button('放大图片 计划-1.png',figure).click();
      await button('关闭图片').waitFor();await page.keyboard.press('Escape');
      await page.setViewportSize({width:620,height:880});
      await figure.screenshot({path:out+'/narrow.png',animations:'disabled'});
      assert.ok(await cap.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await page.setViewportSize({width,height:940});
      assert.equal((await notes())[0].body,note.body);
      assert.equal(turn.result.photoPages[0].fileId,note.attachments[0].id);
      await page.reload();await home.waitFor();await install();
      const searchable=await page.evaluate(async k=>{
        const {buildKnowledgeIndex,searchKnowledge}=await import('/src/data/knowledgeIndex.ts');
        const library=JSON.parse(localStorage.getItem(k));
        return searchKnowledge(buildKnowledgeIndex(library,[]),'样本信号 1 号资料').map(row=>row.noteId);
      },key);
      assert.ok(searchable.includes(note.id));
      assert.deepEqual(errors,[]);
      console.log('PASS',width,'single photo, evidence, summary, persisted local index');
      return;
    }
    if(width===1440){
      await upload.focus();
      const [picker]=await Promise.all([page.waitForEvent('filechooser'),upload.press('Enter')]);
      await picker.setFiles(photos.slice(0,6));
    }else{
      const [picker]=await Promise.all([page.waitForEvent('filechooser'),upload.click()]);
      await picker.setFiles(photos.slice(0,6));
    }
    await area.locator('.qn-paste-thumb').nth(5).waitFor();
    if(kind==='study'){
      const more=await addPhotos();
      const [picker]=await Promise.all([page.waitForEvent('filechooser'),more.press('Enter')]);
      await picker.setFiles([photos[6]]);
    }else if(width===320){
      await area.locator('.qds-prompt').evaluate((el,s)=>{
        const d=new DataTransfer();
        d.items.add(new File([Uint8Array.from(atob(s),c=>c.charCodeAt(0))],'补充.png',{type:'image/png'}));
        el.dispatchEvent(new DragEvent('drop',{dataTransfer:d,bubbles:true,cancelable:true}));
      },photos[6].buffer.toString('base64'));
    }else await fileBox(area).setInputFiles([photos[6]]);
    assert.equal(await area.locator('.qn-paste-thumb').count(),7);
    await button('移除图片 7',area).click();
    assert.equal(await area.locator('.qn-paste-thumb').count(),6);
    await area.locator('.qn-paste-thumb .qn-media-open').first().click();
    await button('关闭图片').waitFor();await page.keyboard.press('Escape');
    assert.equal((await notes()).length,0);
    if(kind==='study'){
      await text.fill('分析行业策略和证据边界');
      assert.equal(await area.getByLabel('本轮频道').inputValue(),'research');
    }else{
      await text.fill('产品线年度规划\n图 3 为旧版本，请总结明年重点。');
      if(kind==='home')await button('年度规划与营销方案',area).click();
    }
    await check(area);await shot('intake');
    if(width===768){
      await text.fill('仅本机 年度规划照片');assert.equal((await primary.innerText()).trim(),'记下');
      await text.press('Enter');
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.notes[0]?.attachments?.length===6,key);
      assert.equal((await notes())[0].studio.turns.length,0);
      assert.equal(calls.length,0);
    }
    if(kind==='layout'){console.log('PASS',width,kind);return}
    if(continuing){
      const original=kind==='retry'?'这是一组系统架构草稿，帮我研究一下。':'这些是年度产品规划，请逐图研究重点和里程碑。';
      await fileBox(area).setInputFiles(photos.slice(6));
      await area.locator('.qn-paste-thumb').nth(14).waitFor({state:'attached'});
      await text.fill(original);await text.press('Enter');
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.notes[0]?.studio?.turns[0]?.error,key);
      const [broken]=await notes(),source=broken.studio.turns[0];
      assert.equal(broken.attachments.length,15);
      assert.equal(source.media.imageIds.length,15);
      if(kind==='retry')assert.equal(source.media.photoBrief,'notes');
      assert.equal(source.photoCheckpoint?.length??0,legacy?4:0);
      assert.equal(inputs.length,1);
      if(legacy){
        // Existing installations can already contain an unhelpful reply to "继续".
        await page.evaluate(k=>{
          const library=JSON.parse(localStorage.getItem(k)),n=library.notes[0];
          const t=n.studio.turns[0],id=crypto.randomUUID(),answer='你想继续哪项任务？';
          n.studio.turns.push({id,question:'继续',at:t.at,mode:'note',memoryScope:t.memoryScope,
            work:t.work,result:{at:t.at,mode:'note',requestId:id,noteId:n.id,revision:n.revision,
              sourceIds:[],stats:[],raw:answer,clarification:true,shape:{answer,sources:[],places:[],days:[],tables:[],legs:[],flights:[],profiles:[],assumptions:[],check:[],document:'',title:'',area:''}}});
          localStorage.setItem(k,JSON.stringify(library));
        },key);
      }
      await page.reload();await home.waitFor();await install();
      await button('打开帮你记',home).click();await button(broken.title).click();
      await page.getByRole('tablist',{name:'笔记侧栏'}).getByRole('tab',{name:'对话'}).click();
      const composer=page.locator('.qd-writing .composer');
      const field=composer.getByLabel('向 Agent 提问');
      await field.waitFor();
      assert.equal(inputs.length,1,'opening a note must not replay a failed request');
      if(kind==='retry'){
        await field.fill('下一条草稿');
        await button('重新生成').last().click();
      }else{
        await field.fill('继续');
        if(legacy)await button('发送',composer).click();else await field.press('Enter');
      }
      await page.waitForFunction(({k,n})=>{
        const t=JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[n];return !!(t?.result||t?.error);
      },{k:key,n:legacy?2:1});
      const [saved]=await notes(),latest=saved.studio.turns.at(-1);
      assert.ok(latest.result,latest.error);
      assert.deepEqual(latest.continuation,{text:'继续',turnId:source.id});
      assert.deepEqual(latest.methodPlan,source.methodPlan);
      assert.equal(latest.question,original);
      assert.deepEqual(latest.media,source.media);
      assert.equal(latest.channel,source.channel);
      assert.equal(latest.memoryScope,source.memoryScope);
      assert.equal(saved.attachments.length,15);
      assert.deepEqual(latest.result.photoPages.map(p=>p.fileId),source.media.imageIds);
      assert.equal(saved.studio.turns[0].photoCheckpoint,undefined);
      assert.equal(inputs.length,2);
      assert.deepEqual(inputs[1].imageIds,inputs[0].imageIds);
      assert.deepEqual(calls,[4,4,4,4,3,0]);
      if(legacy)assert.equal(saved.body,broken.body);
      await page.getByText('继续 · 沿用原问题和 15 张图片',{exact:true}).waitFor();
      assert.equal(await field.inputValue(),kind==='retry'?'下一条草稿':'');
      await check(composer);await shot(kind);
      assert.deepEqual(errors,[]);
      console.log('PASS',kind,original,inputs.length,'requests / 15 photos / one synthesis');return;
    }
    if(kind==='batch'){
      const more=Array.from({length:54},(_,i)=>({...photos[i%8],name:'示例-'+(i+7)+'.png'}));
      await fileBox(area).setInputFiles(more);
      await area.locator('.qn-paste-thumb').nth(59).waitFor({state:'attached'});
      await fileBox(area).setInputFiles(photos.slice(0,1));
      assert.equal(await area.locator('.qn-paste-thumb').count(),60,'a failed add must preserve all previously selected photos');
      await text.fill('年度规划，请做一份工作汇报。');await text.press('Enter');
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.notes[0]?.studio?.turns[0]?.error,key);
      const [broken]=await notes();
      assert.equal(broken.studio.turns[0].photoCheckpoint.length,4);
      assert.equal(broken.attachments.length,60);
      await page.getByRole('tablist',{name:'笔记侧栏'}).getByRole('tab',{name:'对话'}).click();
      await button('重新生成').last().click();
      await page.waitForFunction(k=>{
        const t=JSON.parse(localStorage.getItem(k)).notes[0]?.studio?.turns[1];return !!(t?.result||t?.error);
      },key,{polling:250,timeout:90000});
      const [finished]=await notes();
      assert.ok(finished.studio.turns[1].result,finished.studio.turns[1].error);
      assert.equal(finished.attachments.length,60);
      assert.equal(finished.studio.turns[1].result.photoPages.length,60);
      assert.equal(finished.studio.turns[0].photoCheckpoint,undefined);
      assert.equal(finished.studio.turns[1].photoCheckpoint,undefined);
      assert.deepEqual(calls,[...Array(16).fill(4),0]);
      assert.ok(finished.body.includes('样本信号 60 号资料'));
      assert.deepEqual(errors,[]);
      console.log('PASS',width,'60 photos, rejected overflow and resumed partial batch');
      return;
    }
    assert.equal((await primary.innerText()).trim(),'一起梳理');
    await text.press('Enter');
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.notes[0]?.studio?.turns[0]?.result,key);
    const [saved]=await notes(),turn=saved.studio.turns[0];
    assert.equal(turn.channel,kind==='study'?'research':'briefing');
    assert.equal(turn.methodPlan.evidence,'photo-pages');
    assert.equal(turn.methodPlan.method,kind==='study'?'research.insight':'briefing.planning');
    assert.deepEqual(calls,[4,2,0]);
    assert.equal(saved.attachments.length,6);
    if(kind==='home')assert.ok(saved.studio.work.owner.project);
    assert.equal(turn.result.photoPages.length,6);
    assert.match(saved.body,/样本信号 6 号资料/);
    assert.match(saved.body,/营销材料草稿/);
    assert.equal((saved.body.match(/\(attachment:/g)||[]).length,6);
    await page.locator('.bodyContent').getByText('明年重点',{exact:true}).first().waitFor();
    await shot('result');
    if(kind==='home'){
      await page.reload();await home.waitFor();await install();
      await button('打开帮你记',home).click();await button(saved.title).click();
      await page.locator('.bodyContent').getByText('明年重点',{exact:true}).first().waitFor();
      await page.getByRole('tablist',{name:'笔记侧栏'}).getByRole('tab',{name:'对话'}).click();
      assert.equal(await page.locator('.bodyContent .qn-paper-photo').count(),6);
      const source=page.locator('.qn-photo-sources').first();
      await source.locator('summary').click();
      await source.getByLabel('只看待核对').check();
      assert.equal(await source.locator('.qn-photo-entry').count(),1);
      assert.match(await source.innerText(),/口径待确认/);
      assert.equal(await page.getByText(/另存到本地知识库|已存入笔记库/).count(),0);
      await source.locator('summary').click();
      const composer=page.locator('.qd-writing .composer');
      const field=composer.getByLabel('向 Agent 提问');
      await field.waitFor();
      await fileBox(composer).setInputFiles(photos.slice(6));
      await field.fill('补充两张照片，请更新执行方案。');await field.press('Enter');
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0]?.studio?.turns[1]?.result,key);
      const [next]=await notes();
      assert.equal(next.attachments.length,8);assert.equal(next.body,saved.body);
      assert.deepEqual(next.studio.turns[1].result.photoPages.map(p=>p.number),[7,8]);
      await check(composer);await shot('followup');
      assert.equal(await page.locator('[role=dialog]:visible').count(),0);
      await button('重新生成').last().click();
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0]?.studio?.turns[2]?.result,key);
      const [again]=await notes();
      assert.equal(again.attachments.length,8);
      assert.deepEqual(again.studio.turns[2].media,again.studio.turns[1].media);
      assert.deepEqual(again.studio.turns[2].result.photoPages.map(p=>p.number),[7,8]);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',width,kind,calls);
  }catch(error){
    console.log('last saved result',JSON.stringify((await notes()).map(n=>n.studio?.turns.map(t=>[t.channel,t.error,t.photoCheckpoint?.length,t.result?.photoPages?.length]))));
    await shot('failure').catch(()=>{});
    console.log('fixture diagnostics',width,errors,calls,(await notes()).map(n=>[n.title,n.studio?.turns.map(t=>[t.channel,t.error])]));
    throw error;
  }finally{await context.close()}
}
try{
  await mkdir(out,{recursive:true});
  for(const [width,kind] of [[1180,'single'],[1280,'plain'],[1320,'retry'],[1442,'legacy'],[1366,'continue'],[1440,'home'],[1024,'study'],[1260,'batch'],[768,'layout'],[320,'layout']])await scenario(width,kind);
}finally{await browser.close()}
