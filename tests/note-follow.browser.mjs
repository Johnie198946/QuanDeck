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
   const history=()=>button('跟进记录',page.locator('header').filter({has:button('任务与日程')})).click();
   const setup=dialog('设置跟进'),list=dialog('笔记跟进'),review=dialog('核对修改建议');
   const more=button('更多操作',list);
   const ended=list.getByText('跟进已结束',{exact:true});
   const checkDial=async root=>assert(await root.locator('.qf-dial').first().evaluate(el=>{
     const bounds=el.closest('dialog').getBoundingClientRect(),dial=el.getBoundingClientRect();
     return dial.left>=bounds.left+12&&dial.top>=bounds.top&&dial.width>=24&&el.parentElement.clientWidth>=100;
   }),'State indicator and text fit inside the dialog');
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
     await more.waitFor();await checkDial(list);await shot('manage');
     await more.press('Enter');await button('暂停',list).click();await button('继续跟进',list).waitFor();
     assert.equal(calls.length,0);assert.equal(paper().agentFollows.length,1);assert(paper().agentFollows[0].paused);
     const ruleId=paper().agentFollows[0].id;
     await more.click();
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
     const board=page.getByRole('region',{name:'任务管理',exact:true});
     const toolbar=board.locator('.qh-home-toolbar');
     const center=button(/^笔记跟进/,toolbar);
     const completed=button(/^已完成/,toolbar);
     await center.waitFor();
     assert.equal(await board.locator('.qh-panel-scroll .qf-center').count(),0);
     assert.equal(await center.getAttribute('aria-haspopup'),'dialog');
     assert.match(await center.getAttribute('aria-label'),/待确认 1/);
     assert.equal(await center.locator('small').innerText(),'1');
     for(const width of [320,390,768,1024,1440]){
       await setWidth(width,toolbar);
       assert(await center.evaluate(el=>{
         const row=el.closest('header'),rect=el.getBoundingClientRect(),bar=row.getBoundingClientRect();
         const filters=row.querySelector('.qh-quick-state').getBoundingClientRect();
         return rect.left>=filters.right&&rect.right<=bar.right+1&&Math.abs(rect.top+rect.height/2-filters.top-filters.height/2)<2;
       }),'Follow action stays beside the filters at '+width);
     }
     await completed.click();await center.press('Enter');await review.waitFor();
     await page.keyboard.press('Escape');await review.waitFor({state:'detached'});
     assert.equal(await completed.getAttribute('aria-pressed'),'true');
     assert(await center.evaluate(el=>el===document.activeElement));
     await button('展开任务管理',board).click();
     const taskList=button('任务列表',toolbar);
     await taskList.click();await center.click();await review.waitFor();
     await page.keyboard.press('Escape');await review.waitFor({state:'detached'});
     assert.equal(await taskList.getAttribute('aria-pressed'),'true');
     assert(await center.evaluate(el=>el===document.activeElement));
     await button('收起任务管理',board).click();await completed.waitFor();
     console.log('PASS follow stays in the toolbar beside filters and expanded views, preserves selection and restores focus');
     await shot('center');
     await center.click();await accept.waitFor();await shot('home');
     await button('取消全选',review).click();assert(await button('采纳 0 处').isDisabled());
     await button('全选',review).click();await button('采纳 2 处').waitFor();
     await review.getByRole('checkbox',{name:/采纳第 1 行/}).uncheck();
     await button('结束跟进',review).click();
     const discard=dialog('结束这条跟进？');
     await button('取消',discard).waitFor();await shot('discard');
     await page.keyboard.press('Escape');await discard.waitFor({state:'detached'});
     assert(await button('结束跟进',review).evaluate(el=>el===document.activeElement));
     assert(paper().agentFollows[0].review);
     await button('采纳 1 处').click();await list.getByText('已采纳 1 处').waitFor();await shot('accepted');
     assert.equal(await button('完成',list).count(),0);
     assert.equal(await button('撤销采纳',list).count(),0);
     await more.click();await button('撤销采纳',list).waitFor();await shot('more');
     await page.keyboard.press('Escape');assert(await more.evaluate(el=>el===document.activeElement));
     const receipt=list.locator('.qf-follow-receipt');
     for(const width of [320,390,768,1400]){
       await setWidth(width,list);
       await checkDial(list);
       await shot('accepted-'+width);
       assert(await receipt.evaluate(el=>el.clientWidth>200&&el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1),'Receipt must wrap without overlap');
       assert(await list.locator('.qf-tools').evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.clientHeight<48),'Actions stay in one row');
     }
     console.log('PASS review receipt at 320, 390, 768 and 1400');
     const latest=await page.evaluate(async key=>{
       const {readPaper}=await import('/src/data/workPaper.ts');
       const n=JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id==='brief');
       return readPaper(n).blocks.find(b=>b.id==='budget').cells;
     },key);
     assert.equal(latest[1][2],'待核对');assert.equal(latest[2][2],'改为每日');
     await page.emulateMedia({reducedMotion:'no-preference'});
     await button('结束跟进',list).click();await ended.waitFor();
     await page.waitForFunction(()=>window.followAnimations.includes('qf-check'));
     await checkDial(list);await shot('ended');
     assert(await list.locator('h2').evaluate(el=>el===document.activeElement));
     assert(paper().agentFollows[0].ended);assert(paper().agentFollows[0].applied);
     assert.equal(await page.locator('.qf-center').count(),0);
     assert.equal(await button('结束跟进',list).count(),0);
     await page.keyboard.press('Escape');await list.waitFor({state:'detached'});
     assert(await page.evaluate(()=>document.activeElement.matches('.qh-home-add')));
     await page.emulateMedia({reducedMotion:'reduce'});
     await openWorkspace(page);await bind();await openNote();
     assert.equal(await button('跟进中 1').count(),0);
     await history();
     await list.locator('summary').click();await button('撤销采纳').click();
     await list.getByText(/已撤销采纳/).waitFor();
     assert.equal(paper().body,original);assert.equal(calls.length,1);
     assert(paper().agentFollows[0].ended);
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
     await page.keyboard.press('Escape');await history();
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
     const longGoal='核对场地、预订日期、参会人数与最新评审记录的差异，列出需要复核的项目。收到新报价后，标明与上一次核算不同的金额和对应依据。';
     await setup.getByLabel('跟进要求').fill(longGoal);
     await button('确认跟进',setup).click();await button('补充材料',list).waitFor();
     await setWidth(320,list);
     const goal=list.getByText(longGoal,{exact:true});
     assert(await goal.evaluate(el=>el.scrollHeight>el.clientHeight),'Long goal is compact by default');
     await more.click();
     assert(await goal.evaluate(el=>el.scrollHeight<=el.clientHeight+1),'Details reveal the complete goal');
     await page.keyboard.press('Escape');assert(await more.evaluate(el=>el===document.activeElement));
     await setWidth(1400,list);
     await page.keyboard.press('Escape');await button('跟进中 1').waitFor();
     for(const width of [320,390,768,1400]){
       await setWidth(width,page.locator('header.qds-header'));
       await shot('ordinary-'+width);
     }
     assert.equal(summary().find(n=>n.id==='standard').body,plain.body);
     await home();
     await center.waitFor();
     assert.equal(await center.locator('small').innerText(),'2');
     assert.match(await center.getAttribute('aria-label'),/待确认 1/);
     await center.click();
     assert.equal(await list.getByRole('article').count(),2);
     await shot('multiple');
     await button(/查看建议/,list).click();await button('结束跟进',review).click();
     await button('确认结束',discard).click();await ended.waitFor();
     const scheduled=()=>summary().find(n=>n.id===weekly.id);
     assert(scheduled().agentFollows[0].ended&&!scheduled().agentFollows[0].review);
     assert.equal(scheduled().body,weekly.body);
     assert.equal(await page.locator('.qf-center small').innerText(),'1');
     assert.match(await page.locator('.qf-center').getAttribute('aria-label'),/跟进中 1/);
     await button('全部跟进',list).click();
     await button('活动场地',list).waitFor();await checkDial(list);
     const standard=()=>summary().find(n=>n.id===plain.id);
     // A rejected write must not fake success. A slow write must lock repeated
     // activation until the persisted rule has actually left the active list.
     await page.evaluate(()=>{
       const host=window.quandeckDesktop,send=host.changeNoteFollow;
       window.endWrites=0;
       host.changeNoteFollow=async input=>{
         if(input.action==='end'){
           if(++window.endWrites===1)throw Error('跟进未保存，请重试。');
           await new Promise(resolve=>window.allowEnd=resolve);
         }
         return send(input);
       };
     });
     const stop=button('结束跟进',list);
     await stop.press('Enter');await list.getByRole('alert').waitFor();
     assert.equal(standard().agentFollows[0].ended,undefined);
     assert.equal(await ended.count(),0);await shot('retry');
     await stop.press('Enter');await page.waitForFunction(()=>!!window.allowEnd);
     assert(await button('正在结束…',list).isDisabled());
     await page.keyboard.press('Escape');assert(await list.isVisible());
     await button('正在结束…',list).evaluate(el=>el.click());
     assert.equal(await page.evaluate(()=>window.endWrites),2);
     await page.evaluate(()=>window.allowEnd());await ended.waitFor();
     assert(standard().agentFollows[0].ended);assert.equal(standard().body,plain.body);
     assert.equal(await page.locator('.qf-center').count(),0);
     assert.equal(await list.locator('.qf-dial').evaluate(el=>getComputedStyle(el).animationName),'none');
     await page.keyboard.press('Escape');
     clock+=8*86400000;
     await follower.tick();assert.equal(calls.length,3);
     await openWorkspace(page);await bind();await home();
     assert.equal(await page.locator('.qf-center').count(),0);
     console.log('PASS confirm only on discard, multiple notes, failed and delayed end, keyboard, weekly deadline and reopen');
     assert.deepEqual(errors,[]);
     console.log('PASS ordinary formatted note · explicit selected passage, narrow toolbar and persistence');
   }catch(error){
     await shot('failure');console.error(errors,await page.locator('body').innerText().then(s=>s.slice(-950)));throw error;
   }finally{follower.stop()}
 });
}finally{await rm(temp,{recursive:true,force:true})}
