// Synthetic profile; the production review UI resolves stored files through its normal desktop port.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { seedNoteAgentSession } from './fixtures/note-agent-session.mjs';

import {withBrowser} from './fixtures/isolated-chromium.mjs';
const url=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output=process.env.QUANDECK_UI_OUTPUT || 'output/criterion-evidence';
await mkdir(output,{recursive:true});
await withBrowser(async newPage=>{
  for (const mode of ['missing','unreadable','complete','behavior','legacy']) {
    const page=await newPage({viewport:{width:1080,height:920}});
    page.setDefaultTimeout(10000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===url ? route.continue() : route.abort());
    await page.routeWebSocket('**/*',()=>{});
    await seedNoteAgentSession(page,{received:true,prepareSources:true,readEvidence:true});
    await page.goto(url);
    await page.waitForFunction(()=>window.inboxTest?.runs.length===1);
    await page.evaluate(async mode=>{
      const {criterionReviewHash}=await import('/src/data/evidencePreflight.ts');
      const {api,base,projectId,taskId}=window.inboxTest;
      const started=await api.syncRuntime();
      if (!started.ok) throw Error(started.message);
      const {hashText}=await import('/src/data/contentHash.ts');
      const imageBytes=new Map(), files=[], evidence=[], at=new Date().toISOString();
      const criteria=['修改按钮布局并提供前后截图','优化导航字体，提交实际运行截图'];
      if(mode==='behavior')criteria[1]+='。点击后保存，重启后仍保持。';
      async function file(id,color) {
        const canvas=document.createElement('canvas');canvas.width=160;canvas.height=80;
        const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,160,80);
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
        const bytes=new Uint8Array(await blob.arrayBuffer());
        imageBytes.set(id,bytes);
        const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
        return {id,name:id+'.png',type:'image/png',size:bytes.length,sha256:Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')};
      }
      const original=await file('reference','#684313');
      window.inboxTest.prepareAttachments=async({ids})=>ids.map(id=>{
        if(id!==original.id) throw Error('wrong source');
        return {id,name:original.name,path:'/isolated/travel/reference.png',sha256:original.sha256,
          imageUrl:'data:image/png;base64,'+btoa(String.fromCharCode(...imageBytes.get(id)))};
      });
      for (const [index,role,color,observation] of [[0,'before','#123456','旧按钮靠右'],[0,'after','#345678','新按钮居中'],[1,'result','#56789a','导航字体已放大']]) {
        if (index===1 && mode==='missing') continue;
        const attachment=await file(role,color);files.push(attachment);
        evidence.push({criterionIndex:index,role,path:attachment.name,observation,attachmentId:attachment.id,
          name:attachment.name,mimeType:attachment.type,bytes:attachment.size,sha256:attachment.sha256,
          imageSize:{width:160,height:80},verifiedAt:at});
      }
      window.inboxTest.prepareSourceAttachments=async request=>{
        if(request.taskId!==taskId || !request.reworkReviewId)throw Error('wrong result revision');
        return files.map(f=>({id:f.id,name:f.name,sha256:f.sha256,path:'/isolated/travel/'+f.name}));
      };
      window.quandeckDesktop.previewTaskAttachment=async (p,t,id)=>{
        if(p!==projectId || t!==taskId || id!==original.id)throw Error('wrong task');
        return {kind:'image',bytes:imageBytes.get(id),mime:'image/png',size:original.size,name:original.name,path:''};
      };
      window.quandeckDesktop.previewOutputAttachment=async(p,output,id)=>{
        if(p!==projectId || !['test-output','prior-output'].includes(output))throw Error('wrong output');
        return {kind:'image',mime:'image/png',bytes:mode==='unreadable' && id==='result'?[1,2,3]:imageBytes.get(id),name:id+'.png',path:''};
      };
      window.inboxTest.readEvidenceAttachment=async(p,id)=>{
        if(p!==projectId || !imageBytes.has(id))throw Error('wrong evidence file');
        return mode==='unreadable' && id==='result' ? new Uint8Array([1,2,3]) : imageBytes.get(id);
      };
      base.mutateRuntimeProject(projectId,s=>{
        const c=s.collaboration, t=c.tasks[taskId], submission=c.submissions.find(sub=>sub.id===t.latestSubmissionId);
        const artifact=c.artifacts.find(a=>a.id===submission.artifactId), spec=c.specs.find(row=>row.key===taskId && row.revision===submission.specRevision);
        spec.criteria=criteria;spec.goal=criteria.join('。');
        artifact.attachments=files;artifact.outputId='test-output';artifact.criterionEvidence=evidence;
        artifact.body='候选全文仅在查看完整成果时显示。'; artifact.hash=hashText(artifact.body);
        artifact.version=2;
        artifact.criterionVisualReview={sourceSessionId:'independent-review',checkedAt:at,criterionIndexes:[0,1],findings:[{criterionIndex:0,sourceSessionId:'independent-review',observation:'按钮在窗口水平方向居中'}]};
        artifact.criterionReviewHash=criterionReviewHash(projectId,artifact,spec);
        s.tasks[taskId].attachments=[original];
        const previous={...artifact,id:'prior',version:1,outputId:'prior-output',criterionEvidence:evidence.map(row=>({...row,observation:'上一版 · '+row.observation}))};
        previous.criterionReviewHash=criterionReviewHash(projectId,previous,spec);
        for(const record of [previous,artifact]) {
          (s.outputs??={})[record.outputId]={id:record.outputId,title:record.title,body:record.body,taskId,origin:'agent',
            status:'published',links:[],attachments:files,createdAt:at,updatedAt:at};
        }
        if (mode==='legacy') {
          const sharedName='inbox.png';
          window.quandeckDesktop.previewRunAttachment=async(runId,name)=>{
            if(!runId || name!==sharedName)throw Error('Unexpected preview request');
            return {kind:'image',mime:'image/png',name,bytes:imageBytes.get('after'),path:name};
          };
          for(const [record,body] of [[artifact,'新版的完整说明。'],[previous,'旧版的完整说明。']]) {
            delete record.criterionReviewHash;
            delete record.criterionEvidence;
            delete record.criterionVisualReview;
            record.attachments=[];
            record.body=body+'\n\n![收件箱](<'+sharedName+'>)';
            record.hash=hashText(record.body);
            Object.assign(s.outputs[record.outputId],{body:record.body,attachments:record.attachments});
          }
          t.status='done';
          t.acceptedArtifactId=artifact.id;
          c.reviews.push({id:'legacy-review',key:taskId,submissionId:submission.id,verdict:'accepted',at,note:'历史验收'});
        }
        c.artifacts.unshift(previous);
        c.submissions.unshift({...submission,id:'prior-submission',artifactId:previous.id});
      });
    },mode);
    async function verifyAutomaticRepair(detail) {
      await page.waitForFunction(()=>window.inboxTest.runs.length===2);
      const runs=await page.evaluate(()=>window.inboxTest.runs.map(({sessionId,runId,resumeFromRunId,prompt})=>({sessionId,runId,resumeFromRunId,prompt})));
      assert.equal(runs[1].sessionId,runs[0].sessionId);
      assert.equal(runs[1].resumeFromRunId,runs[0].runId);
      assert(runs[1].prompt.includes(detail));
      const accepted=await page.evaluate(async()=>{
        const {base,projectId,taskId}=window.inboxTest;
        return (await base.getProjectSnapshot(projectId)).collaboration.tasks[taskId].acceptedArtifactId;
      });
      assert(!accepted);
      assert.equal(await dialog.getByRole('button',{name:/让 Agent 补证|让 Agent 补齐|退回补齐/}).count(),0);
      assert.equal(await confirm.count(),0);
    }
    if (mode==='legacy') {
      const board=page.getByRole('region',{name:'任务管理',exact:true});
      await board.getByRole('button',{name:/^已完成/}).click();
      await board.getByRole('button',{name:/^查看任务 /}).click();
      await page.getByRole('dialog').getByRole('tab',{name:'任务处理'}).click();
      const dialog=page.getByRole('tabpanel',{name:'任务处理'});
      const options=dialog.getByRole('combobox',{name:'选择成果记录'});
      const option=options.locator('option').filter({hasText:/v2 · 已验收/});
      await options.selectOption(await option.getAttribute('value'));
      await dialog.getByRole('button',{name:'查看完整成果'}).click();
      const history=page.getByRole('dialog',{name:'查看成果'});
      await history.getByText('验收记录',{exact:true}).click();
      const evidence=history.locator('.qr-evidence');
      for(const index of [0,1]) {
        await evidence.getByRole('button',{name:new RegExp('^要求 '+(index+1))}).click();
        const current=evidence.getByRole('region',{name:'本次交付 v2'});
        const prior=evidence.getByRole('region',{name:'上一版 v1'});
        await evidence.getByText('两版引用同一图片',{exact:true}).waitFor();
        await evidence.getByText('inbox.png。历史图片未分别保存。',{exact:true}).waitFor();
        await current.getByText('新版的完整说明。',{exact:true}).waitFor();
        await prior.getByText('旧版的完整说明。',{exact:true}).waitFor();
        for(const panel of [current,prior]) {
          await panel.getByText('完整交付 · 未逐项关联',{exact:true}).waitFor();
          await panel.locator('.is-figure').scrollIntoViewIfNeeded();
          await panel.locator('img').first().waitFor();
          assert(await panel.locator('img').first().evaluate(img=>img.complete && img.naturalWidth>0));
        }
        assert(!await current.getByText('旧版的完整说明。',{exact:true}).count());
        assert(!await prior.getByText('新版的完整说明。',{exact:true}).count());
        assert(!await history.getByRole('button',{name:'验收通过'}).count());
      }
      assert.deepEqual(errors,[]);
      await page.close();
      continue;
    }
    const dialog=page.getByRole('dialog',{name:'验收成果'});
    if(mode!=='missing'){
      await page.evaluate(()=>window.dispatchEvent(new Event('quandeck:show-deck')));
      await page.getByRole('button',{name:'去验收',exact:true}).click();
      await dialog.waitFor();
    }
    const form=dialog.locator('details.qd-review-options');
    const tab2=form.getByRole('button',{name:/^要求 2/});
    const confirm=dialog.getByRole('button',{name:'验收通过',exact:true});
    assert.equal(await form.getByRole('checkbox').count(),0);
    if (mode==='missing') {
      await verifyAutomaticRepair('缺少实际运行截图');
      await page.screenshot({path:path.join(output,'missing.png')});
      assert.deepEqual(errors,[]);
      await page.close();
      continue;
    }
    await form.waitFor();
    assert.equal(await form.locator('.qr-evidence').count(),0);
    await form.getByText('验收详情',{exact:true}).click();
    await form.getByText('旧按钮靠右',{exact:true}).waitFor();
    await form.getByText('按钮在窗口水平方向居中',{exact:true}).first().waitFor();
    assert.equal(await form.getByText('导航字体已放大').isVisible(),false);
    assert.equal(await form.getByText('候选全文仅在查看完整成果时显示。').count(),0);
    await form.getByText('对照上一版 · v1').first().click();
    const originalDelivery=form.getByText('查看原交付 · v1',{exact:true});
    await originalDelivery.waitFor();
    assert.equal(await originalDelivery.count(),1);
    await originalDelivery.click();
    const raw=originalDelivery.locator('..');
    await raw.getByText('候选全文仅在查看完整成果时显示。',{exact:true}).waitFor();
    await originalDelivery.click();
    await form.getByText('上一版 · 新按钮居中',{exact:true}).waitFor();
    await form.getByText('原任务附件 · 1').click();
    await form.getByAltText('reference.png',{exact:true}).waitFor();
    await tab2.click();
    assert.equal(await form.getByText('旧按钮靠右',{exact:true}).isVisible(),false);
    if (mode==='complete' || mode==='behavior') {
      if (mode==='behavior') {
        await form.getByText('画面已核对，操作结果仍待验证。',{exact:true}).waitFor();
        assert.equal(await form.getByRole('checkbox').count(),0);
      }
      await confirm.waitFor();
      await page.setViewportSize({width:375,height:760});
      assert.equal(await dialog.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
      await dialog.screenshot({path:path.join(output,mode+'-compact.png')});
      await confirm.click();
      await page.waitForFunction(async()=>{const {base,projectId,taskId}=window.inboxTest;return (await base.getProjectSnapshot(projectId)).collaboration.tasks[taskId].status==='done';});
    } else {
      await form.getByText('文件内容与本次提交的记录不一致。',{exact:true}).waitFor();
      await confirm.click();
      await verifyAutomaticRepair('「result.png」内容已变化');
    }
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('PASS: scoped current/prior evidence, original project attachments, sparse and corrupt pictures, original chat supplement, one-click final acceptance and narrow layout.');
});
