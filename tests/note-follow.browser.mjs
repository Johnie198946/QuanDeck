// Real workbench, persistence commands, packaged domain and main-process
// coordinator. The test replaces Electron IPC, the provider and the clock.
import assert from 'node:assert/strict';
import {build} from 'vite';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
import {createNoteFollower,preserveFollows} from '../desktop/app/note-follow.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const out=process.env.QUANDECK_UI_OUTPUT||'output/note-follow';
await mkdir(out,{recursive:true});
const key='quandeck.personal-knowledge.v1';
const temp=await mkdtemp(join(tmpdir(),'qd-follow-ui-'));
try{
 await build({configFile:false,publicDir:false,logLevel:'error',build:{target:'node22',outDir:temp,emptyOutDir:false,
   lib:{entry:resolve('src/data/desktopCore.ts'),formats:['es'],fileName:()=>'workdeck-core.mjs'},minify:false}});
 const domain=await import(pathToFileURL(join(temp,'workdeck-core.mjs')));
 await withIsolatedPage({viewport:{width:1400,height:886},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'},async page=>{
   let db,clock=Date.now();
   const calls=[],errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   page.setDefaultTimeout(11000);
   await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
   const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
   const dialog=name=>page.getByRole('dialog',{name,exact:true});
   const menu=()=>button('任务与日程').click();
   const setup=dialog('设置跟进'),list=dialog('笔记跟进');
   const home=()=>button('首页',page.getByRole('navigation',{name:'主导航'})).click();
   const shot=name=>page.screenshot({path:join(out,name+'.png'),animations:'disabled'});
   const summary=()=>JSON.parse(db).notes;
   const paper=()=>summary().find(n=>n.id==='brief');
   const setWidth=async(width,root)=>{
     await page.setViewportSize({width,height:width<600?760:886});
     await root.waitFor();
     assert(await root.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1),'fits '+width);
   };
   const report=async value=>page.evaluate(({key,value})=>{
     localStorage.setItem(key,value);window.dispatchEvent(new Event('quandeck:personal-knowledge'));
   },{key,value});
   const follower=createNoteFollower({domain,read:()=>db,compare:async(before,next)=>{
     if(before!==db)return false;
     db=next;await report(next);return true;
   },connection:()=>({tool:'codex',connectionId:'saved-validation'}),enabled:()=>true,now:()=>clock,debounce:100,
   project:()=>undefined,onError:e=>errors.push(e.message),assist:async request=>{
     assert.equal(request.connectionId,'saved-validation');calls.push(request);
     const data=JSON.parse(request.prompt.split('\n').at(-1));
     const evidence=data.sources.find(s=>s.role==='本次材料')??data.sources[0];
     const proof=[{source:evidence.source,quote:evidence.text.slice(0,100)}];
     const changes=data.rows.length>1;
     const answer=changes?{summary:'两行有了新依据。',uncertain:['实际回报率仍缺少投入数据。'],edits:[
       {row:1,after:['预算','手工汇总','已通过评审'],proof},{row:2,after:['核算','按月','改为每日'],proof}
     ]}:{summary:'整理了一份草稿。',uncertain:[],edits:[{row:0,after:['本周交付草稿，供核对。'],proof}]};
     return {...request,sourceSessionId:'local-test',contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',output:{answer:JSON.stringify(answer)}};
   }});
   try{
     await installNoteBridge(page,{profileKind:'application',projectName:'展会筹备'});
     await openWorkspace(page,origin);
     db=await page.evaluate(async()=>{
       const {newBlock}=await import('/src/data/workNote.ts');
       const {markdown}=await import('/src/data/workPaper.ts');
       const matrix=newBlock('matrix','能力对照表',{id:'budget',turn:'turn1',cells:[
         ['功能','旧版','新版'],['预算','手工汇总','待核对'],['核算','按月','待确认'],['回报','未评估','待补充']
       ]});
       const at=new Date().toISOString(),answer='表格已经整理好，后续可以根据评审纪要核对。';
       const work={action:'table',refs:[],offer:{id:'turn1',data:matrix,to:{after:'',label:'文末'}}};
       const result={mode:'note',requestId:'q1',noteId:'brief',revision:1,at,sourceIds:[],stats:[],raw:answer,
         shape:{answer,sources:[],profiles:[],ideas:[],days:[],flights:[],hotels:[],recommendations:[]},
         work:{answer,links:[],blocks:[matrix],used:[],updates:[]}};
       const turn={id:'turn1',question:'帮我做个对比表',at,mode:'note',work,result,applied:true};
       const seed='产品评审手记';
       const n={id:'brief',title:seed,body:'评审以正式纪要为准。\n\n'+markdown(matrix)+'\n\n后续核对预算。',revision:1,createdAt:at,updatedAt:at,attachments:[],expansions:[],history:[],
         studio:{kind:'note',seed,manual:true,clips:[],favorites:[],turns:[turn],work:{refs:[],adopted:{turn1:['budget']}}}};
       return JSON.stringify({schema:1,decisions:[],notes:[n]});
     });
     const original=paper().body;
     await page.exposeFunction('followCommand',c=>follower.command(c));
     await page.exposeFunction('writeLibrary',async(old,value)=>{
       if(db!==old)return false;
       const saved=JSON.parse(old),next=JSON.parse(value);
       preserveFollows(saved.notes,next.notes,domain.syncFollowScope,clock);
       db=JSON.stringify(next);
       follower.changed();return true;
     });
     async function bind(){
       await page.evaluate(key=>{
         const host=window.quandeckDesktop;
         host.changeNoteFollow=input=>window.followCommand(input);
         host.compareKnowledge=async(old,value)=>{
           if(!await window.writeLibrary(old,value))return false;
           localStorage.setItem(key,value);return true;
         };
       },key);
       await report(db);
     }
     await bind();
     const openNote=async()=>{
       await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click();
       if(!await button('任务与日程').isVisible())await button('产品评审手记').first().click();
       await button('任务与日程').waitFor();
     };
     await openNote();
     assert.equal(await button('交给 Agent').count(),0);
     const suggestion=button('有新材料时，帮我核对这张表');
     await suggestion.waitFor();await shot('work');
     const followButton=button('跟进',page.locator('header').filter({has:button('任务与日程')}));
     await followButton.press('Enter');await setup.waitFor();
     assert.equal(await setup.evaluate(el=>getComputedStyle(el).animationName),'none');
     await button('等材料到齐',setup).click();await setup.getByPlaceholder('例如，财务报价').waitFor();
     await button('每周交付',setup).click();await setup.getByLabel('交付时间').waitFor();
     await page.keyboard.press('Escape');await setup.waitFor({state:'detached'});
     assert(await followButton.evaluate(el=>el===document.activeElement));
     await page.emulateMedia({reducedMotion:'no-preference'});
     await page.evaluate(()=>{
       window.followAnimations=[];
       document.addEventListener('animationstart',e=>{if(e.animationName.startsWith('qf-'))window.followAnimations.push(e.animationName)});
     });
     await followButton.click();await setup.waitFor();
     await page.waitForFunction(()=>window.followAnimations.includes('qf-enter'));
     await button('每周交付',setup).click();
     assert.notEqual(await setup.locator('.qf-modes').evaluate(el=>getComputedStyle(el,'::before').transitionDuration),'0s');
     await setup.getByLabel('交付时间').waitFor();await button('取消',setup).click();
     await setup.waitFor({state:'detached'});
     assert(await page.evaluate(()=>window.followAnimations.includes('qf-out')&&window.followAnimations.includes('qf-rise')));
     await page.emulateMedia({reducedMotion:'reduce'});
     console.log('PASS direct follow, mode switch, opening, exit, keyboard focus return, reduced motion');
     await suggestion.press('Enter');
     await setup.waitFor();await shot('scope');
     await setWidth(390,setup);await shot('scope-mobile');
     await setWidth(1400,setup);
     await page.keyboard.press('Escape');
     await setup.waitFor({state:'detached'});
     assert.equal(paper().agentFollows,undefined);assert.equal(calls.length,0);
     await button('调整行列').click();
     await button('跟进这张表').click();await setup.waitFor();await page.keyboard.press('Escape');
     await button('段落操作 2').click();
     await button('跟进这张表').click();await setup.waitFor();
     await button('确认跟进',setup).click();
     await shot('manage');await button('暂停',list).click();await button('继续跟进',list).waitFor();
     assert.equal(calls.length,0);assert.equal(paper().agentFollows.length,1);assert(paper().agentFollows[0].paused);
     const ruleId=paper().agentFollows[0].id;
     await button('修改跟进',list).click();
     const edit=dialog('修改跟进');
     await edit.getByLabel('跟进要求').fill('按评审纪要逐行核对变化。');
     await button('保存更改',edit).click();
     await list.getByText('按评审纪要逐行核对变化。',{exact:true}).waitFor();
     assert.equal(paper().agentFollows[0].id,ruleId);assert(paper().agentFollows[0].paused);
     await button('继续跟进',list).click();await button('补充材料',list).click();
     const add=dialog('添加素材');
     await shot('material');await add.getByLabel('素材内容').fill('评审纪要明确，预算已通过评审，核算改为每日。');
     await button('添加',add).click();
     await add.waitFor({state:'detached'});
     const accept=button('采纳 2 处');
     await accept.waitFor();
     assert.equal(paper().body,original);assert.equal(calls.length,1);
     await shot('review');
     await setWidth(390,dialog('核对修改建议'));await shot('review-mobile');
     await setWidth(1400,dialog('核对修改建议'));
     await page.keyboard.press('Escape');await button('待确认 1').waitFor();
     await home();
     await button(/笔记跟进.*待确认/).first().waitFor();
     await shot('center');
     await button(/笔记跟进.*待确认/).first().click();await accept.waitFor();await shot('home');
     await button('取消全选',list).click();assert(await button('采纳 0 处').isDisabled());
     await button('全选',list).click();await button('采纳 2 处').waitFor();
     await list.getByRole('checkbox',{name:/采纳第 1 行/}).uncheck();
     await button('采纳 1 处').click();await button('撤销采纳').waitFor();await shot('accepted');
     const receipt=list.locator('.qf-follow-receipt');
     for(const width of [320,390,768,1400]){
       await setWidth(width,list);
       assert(await receipt.evaluate(el=>el.clientWidth>200&&el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1),'Receipt must wrap without overlap');
     }
     console.log('PASS review receipt at 320, 390, 768 and 1400');
     const latest=await page.evaluate(async key=>{
       const {readPaper}=await import('/src/data/workPaper.ts');
       const n=JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id==='brief');
       return readPaper(n).blocks.find(b=>b.id==='budget').cells;
     },key);
     assert.equal(latest[1][2],'待核对');assert.equal(latest[2][2],'改为每日');
     await openWorkspace(page);await bind();await openNote();
     await button('跟进中 1').click();await button('撤销采纳').click();
     await list.getByText(/已撤销采纳/).waitFor();
     assert.equal(paper().body,original);assert.equal(calls.length,1);
     await button('结束跟进',list).click();await button('确认结束',list).click();
     await list.getByText(/没有正在跟进/).waitFor();await page.keyboard.press('Escape');
     assert.equal(await button('跟进中 1').count(),0);
     console.log('PASS table · contextual setup, pause/resume, automatic check, home review, partial adoption, reload, undo, end');
     const line=page.getByRole('textbox',{name:'正文段落 1'});
     await line.evaluate(el=>{
       const r=document.createRange();r.setStart(el.firstChild,0);r.setEnd(el.firstChild,6);
       const s=window.getSelection();s.removeAllRanges();s.addRange(r);
       el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));
     });
     await button('跟进选段').click();await setup.waitFor();
     assert.match(await setup.innerText(),/评审以正式纪/);
     await page.keyboard.press('Escape');
     const input=page.getByRole('textbox',{name:'向 Agent 提问'});
     await input.fill('等财务报价到了再算 ROI');await input.press('Enter');await setup.waitFor();
     assert.equal(await setup.getByLabel('等什么材料',{exact:false}).inputValue(),'财务报价');
     await button('确认跟进',setup).click();await button('补充材料').click();
     await add.getByLabel('素材内容').fill('财务报价还没到。');await button('添加',add).click();
     await add.waitFor({state:'detached'});await follower.tick();assert.equal(calls.length,1);
     await button('补充材料').click();await add.getByLabel('素材内容').fill('财务报价最终确认为 1200 元。');
     await button('添加',add).click();await button('暂不修改').waitFor();assert.equal(calls.length,2);
     await button('暂不修改').click();await list.getByText(/已完成一次跟进/).waitFor();
     assert.equal(paper().body,original);
     await page.keyboard.press('Escape');await menu();await button('管理跟进').click();
     await list.getByText(/已结束 · 2/).waitFor();await page.keyboard.press('Escape');
     console.log('PASS paragraph selection, condition from chat, missing material, real matching addition, no auto-write');
     await home();
     const field=page.locator('.qds-start.compact').getByLabel('写下想法',{exact:true});
     await field.fill('每周五下午三点半帮我准备汇报');
     await button('设置跟进').waitFor();await field.press('Enter');await setup.waitFor();
     assert.equal(await setup.getByLabel('交付时间').inputValue(),'15:30');
     await shot('weekly');await button('保存笔记并开启跟进').click();await button('跟进中 1').waitFor();
     const weekly=summary().find(n=>n.id!=='brief'&&n.agentFollows?.[0].trigger.kind==='weekly');
     assert(weekly);assert.equal(calls.length,2);
     await button('跟进中 1').click();await button('补充材料').click();
     await add.getByLabel('素材内容').fill('本周完成了两项验收，剩余一项评审。');
     await button('添加',add).click();await add.waitFor({state:'detached'});
     await page.keyboard.press('Escape');
     clock=weekly.agentFollows[0].next;
     await follower.tick();await follower.tick();await button('待确认 1').waitFor();assert.equal(calls.length,3);
     await button('待确认 1').click();await button('采纳 1 处').waitFor();
     assert.equal(summary().find(n=>n.id===weekly.id).body,weekly.body);
     console.log('PASS home weekly setup · clock, due once, pending review, no auto-write');
     await page.keyboard.press('Escape');
     await home();
     const at=new Date().toISOString();
     const plain={id:'standard',title:'活动场地',body:'预计周五确认场地费用。',revision:1,createdAt:at,updatedAt:at,
       attachments:[],expansions:[],history:[],studio:{kind:'note',seed:'活动场地',manual:true,fromExisting:true,turns:[],favorites:[],clips:[]}};
     db=JSON.stringify({schema:1,decisions:[],notes:[plain,...summary()]});await report(db);
     await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click();
     await button('活动场地').first().click();
     const editor=page.getByRole('textbox',{name:'笔记正文'});
     await editor.waitFor();
     await editor.evaluate(el=>{
       el.focus();const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
       while(w.nextNode()){
         const node=w.currentNode,i=node.nodeValue.indexOf('周五确认场地');
         if(i<0)continue;
         const r=document.createRange();r.setStart(node,i);r.setEnd(node,i+6);
         const s=window.getSelection();s.removeAllRanges();s.addRange(r);
         el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));return;
       }
       throw Error('Missing paragraph');
     });
     await button('跟进选段').waitFor();await shot('ordinary-selection');
     await button('跟进选段').click();await setup.waitFor();
     assert.match(await setup.innerText(),/周五确认场地/);
     await button('确认跟进',setup).click();await button('补充材料',list).waitFor();
     await page.keyboard.press('Escape');await button('跟进中 1').waitFor();
     for(const width of [320,390,768,1400]){
       await setWidth(width,page.locator('header.qds-header'));
       await shot('ordinary-'+width);
     }
     assert.equal(summary().find(n=>n.id==='standard').body,plain.body);
     assert.deepEqual(errors,[]);
     console.log('PASS ordinary formatted note · explicit selected passage, narrow toolbar and persistence');
   }catch(error){
     await shot('failure');console.error(errors,await page.locator('body').innerText().then(s=>s.slice(-950)));throw error;
   }finally{follower.stop()}
 });
}finally{await rm(temp,{recursive:true,force:true})}
