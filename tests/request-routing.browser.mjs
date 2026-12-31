// Local synthetic conversations only. Exercise the real forms, persistence and
// follow-up path, substituting only the transport and the provider response.
import assert from 'node:assert/strict';
import {homedir} from 'node:os';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const key='quandeck.personal-knowledge.v1';
const output='第一版讨论稿\n\n第 1 页：结论与依据\n\n第 2 页：方案比较\n\n第 3 页：支持请求';
const prompt='给技术领导准备一份创新业务汇报PPT，先只列大纲';
const follow='把第 2 页改成项目风险与依赖';
const source='<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><rect width="1600" height="900" fill="#f4f7fc"/><text x="96" y="128" font-size="52" fill="#123456">试点依赖两项准备</text><path d="M96 220 H1490" stroke="#57799c" stroke-width="5"/><g fill="#306797"><rect x="96" y="312" width="615" height="348" rx="12"/><rect x="850" y="312" width="615" height="348" rx="12"/></g><g fill="white" font-size="45"><text x="156" y="496">01  明确场地容量</text><text x="910" y="496">02  核对讲师排班</text></g></svg>';
const pagePrompt='按已确认的文案，只给第 2 页的静态 SVG，供我自己在 PowerPoint 里重画';
const drawing='\x60\x60\x60svg\n'+source+'\n\x60\x60\x60';
assert.equal(readTravelReceipt({answer:drawing}).answer,drawing);
const browser=await chromium.launch({executablePath:homedir()+'/.codex/browser-tests/chromium'});
async function scenario(kind){
  const context=await browser.newContext({viewport:{width:1440,height:940},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  try{
    const page=await context.newPage(),errors=[];
    page.setDefaultTimeout(15000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
    await openWorkspace(page,url);
    const home=page.locator('.qds-start.compact');
    await home.waitFor();
    if(kind==='notes')await home.getByRole('button',{name:'打开帮你记'}).click();
    if(kind==='work'){
      const title='工作坊试点方案';
      await page.evaluate(({key,title})=>{
        const at=new Date().toISOString();
        const studio={kind:'note',manual:true,fromExisting:true,seed:title,work:{refs:[]},turns:[],clips:[],favorites:[]};
        const note={id:'work-slides',title,body:'## 第 2 页\n\n先明确场地容量，再核对讲师排班。',revision:1,
          createdAt:at,updatedAt:at,attachments:[],expansions:[],history:[],studio};
        localStorage.setItem(key,JSON.stringify({schema:1,notes:[note],decisions:[]}));
      },{key,title});
      await page.reload();
      await page.getByRole('button',{name:'帮你记',exact:true}).first().click();
      await page.getByRole('button',{name:title,exact:true}).click();
      await page.locator('main.paperArea').waitFor();
      await page.getByRole('tab',{name:'对话',exact:true}).click();
    }
    const field=kind==='work'?page.locator('#work-prompt'):page.getByLabel('写下想法',{exact:true});
    await field.waitFor();
    await page.evaluate(({key,output,base,drawing,pagePrompt})=>{
      if(window.quandeckDesktop)throw Error('Expected a fresh test context');
      window.testRequests=[];window.vaultRequests=[];
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,json)=>{
          if(localStorage.getItem(key)!==before)return false;
          localStorage.setItem(key,json);return true;
        },
        prepareAssistant:async()=>{},onNoteAnswerProgress:()=>()=>{},
        composeStudio:async input=>{
          window.testRequests.push(input);
          if(window.failOnce){window.failOnce=false;throw Error('模拟服务在受理前中断')}
          const {requestId,noteId,revision,mode}=input;
          const answer=input.question===pagePrompt?drawing:output;
          return {requestId,noteId,revision,mode,at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],
            work:input.work?{answer,blocks:[],links:[],used:[],updates:[]}:undefined,
            stats:[{provider:'codex',requestId,model:'fixture'}],raw:answer,shape:{...base,answer}};
        },
        markdownVault:async(action,term)=>{
          window.vaultRequests.push([action,term]);
          return {connected:true,matches:[{file:'fixture.md',text:'示例资料：核对过的目标'}]};
        },
        askWorkspaceChat:async input=>{
          window.testRequests.push(input);
          return {requestId:input.requestId,provider:'fixture',answer:output};
        },
      };
    },{key,output,drawing,pagePrompt,base:readTravelReceipt({})});
    const saved=async index=>{
      await page.waitForFunction(({key,index})=>{
        const t=JSON.parse(localStorage.getItem(key))?.notes[0]?.studio?.turns[index];
        return t?.result||t?.error;
      },{key,index});
      const note=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
      const turn=note.studio.turns[index];
      assert.ok(!turn.error,turn.error);
      assert.ok(!turn.applied&&!turn.work?.offer);
      assert.ok(!note.body.includes('第一版讨论稿'));
      return turn;
    };
    const send=async(el,text)=>{await el.fill(text);await el.press('Enter')};
    const requests=()=>page.evaluate(()=>window.testRequests);
    const checkSlide=async(next,index)=>{
      const body=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0].body,key);
      const before=await body();
      await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,
        value:{writeText:async text=>{window.copied=text}}}));
      await send(next,pagePrompt);
      const slide=await saved(index);
      assert.equal(slide.methodPlan.stage,'presentation-outline');
      assert.equal(slide.result.shape.answer,drawing);
      const img=page.getByRole('img',{name:'单页 SVG 预览'});
      await img.waitFor();
      assert.deepEqual(await img.evaluate(async el=>{await el.decode();return [el.naturalWidth,el.naturalHeight]}),[1600,900]);
      await img.scrollIntoViewIfNeeded();
      if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/'+kind+'-slide.png'});
      await img.click();
      const zoom=page.getByRole('dialog',{name:'单页 SVG 预览'});
      const full=zoom.getByRole('img',{name:'单页 SVG 预览'});
      await full.waitFor();
      assert.ok((await full.boundingBox()).width>900);
      if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/'+kind+'-zoom.png'});
      await page.keyboard.press('Escape');
      await zoom.waitFor({state:'hidden'});
      await page.getByRole('button',{name:'复制 SVG 源码',exact:true}).click();
      assert.equal(await page.evaluate(()=>window.copied),source);
      assert.equal(await body(),before);
      assert.deepEqual(await page.evaluate(async str=>{
        const {slideReply}=await import('/src/components/results/ResultDocument.tsx');
        return [str+'其他说明',str.replace('<rect','<image href="https://example.invalid/x"/><rect'),
          str.replace('<rect','<script/><rect'),str.replace('<rect','<rect onclick="x()"'),
          str.replace('#f4f7fc','u&#114;l(file:///x)'),str.replace('viewBox','data-viewBox'),str.replace('0 0 1600 900','0 0 0 0'),
          str.replace('width="1600"','style="width:100px"'),str.replace('</svg>','')]
          .filter(text=>slideReply(text,'presentation-outline')||slideReply(str,'draft'));
      },drawing),[]);
    };
    if(kind==='work')await checkSlide(field,0);
    else if(kind==='study'){
      await send(field,'对比三家竞品，写一份研究报告');
      const dialog=page.getByRole('dialog',{name:'整理成'});
      await dialog.waitFor();
      const lens=()=>dialog.locator('.qdw-study button[aria-pressed=true] strong').innerText();
      assert.equal(await lens(),'横向对标');
      await dialog.getByLabel('成稿要求').fill('按多种情景推演行业发展，写研究报告');
      assert.equal(await lens(),'情景推演');
      await dialog.getByRole('button',{name:/决策简报/}).click();
      await dialog.getByLabel('成稿要求').fill('比较三个竞品的趋势，写研究报告');
      assert.equal(await lens(),'决策简报');
      await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
      assert.equal((await requests()).length,0);
    }else{
      const question=kind==='clarify'?'准备工作汇报还是研究报告？':
        kind==='workspace'?'根据知识库中的示例资料，'+prompt:prompt;
      await send(field,question);
      const turn=await saved(0);
      assert.equal(turn.mode,'note');
      const [first]=await requests();
      assert.ok(!first.direct&&!first.interpret);
      if(kind==='clarify'){
        assert.equal(turn.methodPlan.stage,'clarify');
        assert.equal(turn.result.clarification,true);
      }else{
        assert.equal(turn.methodPlan.method,'briefing.leadership');
        assert.equal(turn.methodPlan.audience,'technical');
        assert.equal(turn.methodPlan.stage,'presentation-outline');
        assert.equal(turn.methodPlan.innovation,true);
        if(kind==='workspace'){
          assert.ok(turn.workspace&&first.history);
          assert.deepEqual(await page.evaluate(()=>window.vaultRequests),[['preview','示例']]);
          assert.match(first.records.join(' '),/核对过的目标/);
        }
        const steps=page.locator('.qds-process').first();
        await steps.locator('summary').click();
        assert.match(await steps.innerText(),/阶段性业务汇报 · 演示文稿大纲/);
        await steps.locator('summary').click();
        const next=page.locator('textarea[aria-label="继续梳理"]:visible, textarea[aria-label="向 Agent 提问"]:visible').last();
        if(kind==='resume')await page.evaluate(()=>{window.failOnce=true});
        await send(next,follow);
        if(kind==='resume'){
          await page.waitForFunction(k=>!!JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[1]?.error,key);
          await send(next,'继续');
        }
        const again=await saved(kind==='resume'?2:1);
        if(kind==='resume'){
          assert.equal(again.continuation?.text,'继续');
          assert.equal(again.question,follow);
        }
        assert.deepEqual(again.methodPlan,turn.methodPlan);
        const calls=await requests();
        assert.equal(calls.length,kind==='resume'?3:2);
        assert.match(calls.at(-1).context??calls.at(-1).history?.join(' ')??'',/第 3 页/);
        if(kind==='notes')await checkSlide(next,2);
      }
      assert.equal(await page.locator('[role=dialog]:visible').count(),0);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',kind);
  }finally{await context.close()}
}
try{
  for(const scenarioName of ['study','home','notes','clarify','workspace','resume','work'])await scenario(scenarioName);
}finally{await browser.close()}
