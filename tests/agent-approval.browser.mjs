// Synthetic renderer only. No live provider, file write or user setting.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import { withIsolatedPage } from './fixtures/isolated-chromium.mjs';
const output=process.env.QUANDECK_UI_OUTPUT||'output/agent-approval';
await mkdir(output,{recursive:true});
await withIsolatedPage({viewport:{width:1024,height:660}}, async page => {
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(15000);
  await page.addInitScript(()=>{
    window.replies=[];
    window.quandeckDesktop={
      platform:'darwin',bootstrap:async()=>({}),onStorageError:()=>()=>{},onRunEvent:()=>()=>{},
      getConnection:async()=>({baseUrl:'http://127.0.0.1:4175',token:'fixture'}),
      getRun:async()=>({runId:'ui',title:'工作笔记',tool:'codex',status:'waiting_reply',events:[],controls:{canReply:true}}),
      onAgentQuestion:listen=>{
        window.request=data=>listen(data,value=>{
          window.replies.push([data.id,value??null]);
          listen({id:data.id,closed:true});
        });
        return ()=>{delete window.request};
      },
    };
  });
  await page.goto((process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173')+'/?run=ui');
  await page.getByRole('heading',{name:'工作笔记',exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.replies),[]);
  await page.waitForFunction(()=>typeof window.request==='function');
  const command="cat > '示例.html' <<'END'\n"+'<script>window.injected=true</script>'.repeat(5000)+'\nEND';
  const permission={summary:'将排练稿保存到所选文件夹？\n'+command,choices:[
    {label:'允许本次',scope:'once'},{label:'在此会话中允许',scope:'session'},
    {label:'记住这条命令规则',scope:'rule',rule:'command '.repeat(5000)},
    {label:'拒绝',scope:'deny'},{label:'取消本轮',scope:'cancel'}]};
  const send=data=>page.evaluate(data=>window.request(data),data);
  const dialog=page.getByRole('dialog',{name:'Codex 请求授权'});
  const visible=async()=>{
    const metrics=await dialog.evaluate(el=>{
      const rect=el.getBoundingClientRect();
      const buttons=[...el.querySelectorAll('footer button')];
      return {inside:rect.top>=0&&rect.bottom<=innerHeight&&rect.left>=0&&rect.right<=innerWidth,
        fit:el.scrollWidth<=el.clientWidth&&el.scrollHeight<=el.clientHeight,
        actions:buttons.filter(b=>{
          const r=b.getBoundingClientRect();
          return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
        }).length};
    });
    assert.deepEqual(metrics,{inside:true,fit:true,actions:permission.choices.length});
  };
  await send({id:'large',tool:'codex',permission});
  await dialog.waitFor();
  const gate=dialog.locator('.qd-agent-gate');
  assert.equal(await gate.getAttribute('aria-hidden'),'true');
  assert.equal(await dialog.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
  assert.equal(await dialog.locator('details[open]').count(),0);
  assert.equal(await dialog.locator('[data-qd-dismiss]').evaluate(b=>b===document.activeElement),true);
  await visible();
  await page.screenshot({path:output+'/approval-closed.png',animations:'disabled'});
  await dialog.getByText('查看操作详情',{exact:true}).click();
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.qd-gate-paper')).transform!=='none');
  assert.deepEqual(await page.evaluate(()=>window.replies),[]);
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await gate.locator('.qd-gate-paper').evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
  await page.emulateMedia({reducedMotion:'no-preference'});
  assert.equal(await dialog.locator('pre').first().textContent(),command);
  assert.equal(await page.evaluate(()=>window.injected),undefined);
  await visible();
  await page.screenshot({path:output+'/approval-expanded.png'});
  await page.setViewportSize({width:390,height:520});
  await dialog.locator('details summary').last().click();
  await visible();
  await page.screenshot({path:output+'/approval-narrow.png'});
  await send({id:'expired',tool:'codex',permission});
  await send({id:'expired',closed:true});
  await send({id:'ask',tool:'codex',questions:[{id:'name',question:'继续时用什么名称？'}]});
  await dialog.getByRole('button',{name:'在此会话中允许',exact:true}).click();
  await page.getByRole('dialog',{name:'Agent 提问'}).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({state:'detached'});
  await send({id:'no',tool:'codex',permission:{...permission,summary:'x'.repeat(50000)}});
  await dialog.waitFor();
  await visible();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  await send({id:'once',tool:'codex',permission});
  await dialog.getByRole('button',{name:'允许本次',exact:true}).click();
  await dialog.waitFor({state:'detached'});
  assert.deepEqual(await page.evaluate(()=>window.replies),[['large',1],['ask',null],['no',null],['once',0]]);
  assert.deepEqual(errors,[]);
  console.log('PASS: long command and rule, narrow viewport, isolated reply queue, keyboard dismissal, literal text');
});
