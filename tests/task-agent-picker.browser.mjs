import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {calendarFixture,seedAgenda} from './fixtures/agenda-dispatch.mjs';

const base=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/task-agent-picker';
await mkdir(out,{recursive:true});
const button=(root,name)=>root.getByRole('button',{name,exact:true});
for(const mode of ['auto','single','changed-default','above'])await withIsolatedPage({
  viewport:{width:1280,height:mode==='above'?300:860},reducedMotion:'reduce',locale:'zh-CN',timezoneId:'Asia/Shanghai',
},async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  page.setDefaultTimeout(12000);
  const {calls}=await calendarFixture(page);
  const goal='核对甲馆的预算与座位，给出建议，不订票';
  try{
    const ref=await seedAgenda(page,base,goal);
    const expected=mode==='changed-default'?'antigravity':'codex';
    if(mode==='changed-default'){
      await page.waitForFunction(()=>!!window.noteDispatchRuntime);
      await page.evaluate(id=>window.noteDispatchRuntime.setDefaultAgent(id),expected);
      await page.reload();
    }
    const agenda=page.locator('dialog.qh-agenda-dialog:modal');
    await page.locator('[data-agenda-key$=":first"]:visible').first().getByRole('button',{name:/查看日程/}).click();
    await button(agenda,'派任务').click();
    const picker=agenda.getByLabel('选择执行 Agent',{exact:true});
    await picker.waitFor();
    await picker.click();
    const state=await picker.evaluate(el=>({
      open:el.matches(':open'),value:el.value,weight:getComputedStyle(el).fontWeight,
      icon:el.parentElement.querySelector('img')?.src,
      options:Array.from(el.options,o=>({id:o.value,text:o.textContent,weight:getComputedStyle(o).fontWeight,
        icon:new URL(JSON.parse(getComputedStyle(o,'::before').backgroundImage.slice(4,-1)),location.href).href})),
    }));
    assert.equal(state.open,true);
    assert.equal(state.value,'@auto');
    assert.deepEqual(state.options.map(o=>[o.id,o.text]),[['@auto','auto'],['codex','Codex'],['antigravity','Antigravity']]);
    assert.equal(state.weight,'400');
    assert.ok(state.options.every(o=>o.weight==='400'));
    assert.notEqual(state.options[1].icon,state.options[2].icon);
    assert.equal(state.options[0].icon,state.options.find(o=>o.id===expected).icon);
    assert.equal(state.icon,state.options[0].icon);
    await picker.evaluate(async (select,icons)=>{
      await Promise.all(icons.map(src=>{
        const image=new Image();
        image.src=src;
        return image.decode();
      }));
      await document.fonts.ready;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    },state.options.map(o=>o.icon));
    const rect=await picker.evaluate(select=>{
      const trigger=select.getBoundingClientRect();
      return {start:select.options[0].getBoundingClientRect().top,end:select.options[select.length-1].getBoundingClientRect().bottom,
        top:trigger.top,bottom:trigger.bottom,height:innerHeight};
    });
    assert.ok(rect.start>=0&&rect.end<=rect.height,JSON.stringify(rect));
    assert.ok(mode==='above'?rect.end<=rect.top:rect.start>=rect.bottom,JSON.stringify(rect));
    await page.screenshot({path:out+'/'+mode+'.png'});
    await page.keyboard.press('Escape');
    await picker.and(page.locator(':focus')).waitFor();
    assert.equal(await picker.inputValue(),'@auto');
    await picker.click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await picker.inputValue(),'codex');
    if(mode!=='single'){
      await picker.selectOption('antigravity');
      await picker.selectOption('@auto');
    }
    assert.deepEqual(await calls(),[]);
    assert.equal(await page.evaluate(()=>window.nativeRuns.length),0);
    await button(agenda,'确认派发').click();
    await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
    const [sent]=await calls();
    assert.equal(sent.taskId,ref.id);
    assert.equal(sent.agentId,expected);
    const turns=await page.evaluate(()=>window.agentDecisionRequests.map(row=>({agent:row.agentId,prompt:row.prompt})));
    if(mode==='single'){
      assert.equal(turns.length,0);
      assert.ok(!sent.parallelGroupId);
    }else{
      assert.equal(turns.length,1);
      assert.equal(turns[0].agent,expected);
      const plan=JSON.parse(turns[0].prompt.split('\n').find(line=>line.startsWith('{"goal"')&&line.includes('"roster"')));
      assert.equal(plan.goal,goal);
    }
    console.log('PASS',mode,expected,'logo, keyboard, regular weight and dispatch receipt');
    assert.deepEqual(errors,[]);
  }catch(error){
    await page.screenshot({path:out+'/error-'+mode+'.png'});
    console.error(errors);
    throw error;
  }
});
