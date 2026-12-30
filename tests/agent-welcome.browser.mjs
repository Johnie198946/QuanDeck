import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withBrowser} from './fixtures/isolated-chromium.mjs';

const origin = new URL(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173').origin;
const output = process.env.QUANDECK_UI_OUTPUT;
const errors = [];
const guide = page => page.getByRole('dialog', {name:'Agent 快速开始'});
const button = (page, name) => page.getByRole('button', {name, exact:true});
const setup = page => page.getByRole('dialog', {name:'配置应用 Agent'});
async function capture(page, name) {
  if (!output) return;
  await mkdir(output, {recursive:true});
  await page.screenshot({path:output + '/agent-' + name + '.png', animations:'disabled'});
}

await withBrowser(async newPage => {
  async function desktop({agents=null, preferences=null, motion=false, note=false, reject=false, draft='', buddy=false}={}) {
    const page = await newPage({viewport:{width:1280,height:820}, locale:'zh-CN',
      reducedMotion:motion ? 'no-preference' : 'reduce'});
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type()==='error' && /hydrat/i.test(message.text())) errors.push(message.text());
    });
    page.setDefaultTimeout(60000);
    await page.route(/^https?:/, route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.addInitScript(({agents, preferences, note, reject, draft, buddy}) => {
      let repository;
      const agentKey = 'quandeck.configured-agents.v1', prefsKey = 'quandeck.preferences.v1';
      const calls = window.fixtureCalls = [];
      const at = new Date().toISOString();
      if (draft) sessionStorage.setItem('quandeck.pending-capture.v1.home', JSON.stringify({text:draft,intent:-1,clips:[]}));
      window.quandeckDesktop = {
        platform:'darwin',
        async bootstrap(values) {
          repository = (await import('/src/data/repository.ts')).localDataSource;
          return {[agentKey]:values[agentKey] ?? agents, [prefsKey]:values[prefsKey] ?? preferences};
        },
        getConnection:async () => ({native:true,baseUrl:'',token:''}),
        agentSetupDirectory:async () => '/fixture/setup',
        ...(buddy && {connectWorkBuddy:async () => {
          calls.push('connectWorkBuddy');
          return {tool:'workbuddy',connectionId:'fixture-buddy',projectPath:'/fixture/setup',status:'ready',capabilities:{dispatch:true}};
        }}),
        async agentGateway(path, input) {
          calls.push(path);
          if (path === '/v1/tools') {
            if (window.failTools) throw Error('Fixture service offline');
            return {tools:['claude','codex','cursor','opencode','hermes','dsh','workbuddy','antigravity'].map(tool=>
              ({tool,installed:['codex','claude','cursor'].includes(tool),version:'1.2.3',binary:'/fixture/'+tool}))};
          }
          if (path === '/v1/connections/probe') {
            if (window.deferProbe) await new Promise(resolve => { window.finishProbe = resolve; });
            return {status:'connected',message:'已回复',checkedAt:at};
          }
          if (path === '/v1/connections/test' && window.signIn) return {...input,status:'needs_login'};
          if (path === '/v1/connections/test' && input.tool === 'cursor')
            return {...input,status:'unsupported',discussionOpen:true,connectionId:'fixture-cursor',capabilities:{dispatch:false}};
          if (path === '/v1/connections/test') return {...input, status:'ready', connectionId:'fixture', login:'signed_in',
            capabilities:{dispatch:true}, checkedAt:at, note:'已响应'};
          if (path === '/v1/connections/health') return {status:'ready',canStart:true,checkedAt:at,checks:[]};
          if (path === '/v1/connections') return {connections:[]};
          if (path === '/v1/runtime/runs') return {runs:[]};
          throw Error('Unexpected gateway call: ' + path);
        },
        comparePreference:async (key, expected) => {
          calls.push(key);
          if (window.blockSave) await new Promise(resolve => { window.finishSave = resolve; });
          return !window.rejectSave && !reject && (localStorage.getItem(key) ?? (key === prefsKey ? '{}' : '[]')) === expected;
        },
        onStorageError:() => () => {}, onRunEvent:() => () => {},
        onAgendaReminderClick:callback => { window.showAgenda=callback; return () => { delete window.showAgenda; }; },
        onNavigate:callback => { window.nativeNavigate=callback; return () => { delete window.nativeNavigate; }; },
        onSnapshot:fn => repository.subscribe(fn),
        command:(name,args) => { calls.push(name); return repository[name](...args); },
        readKnowledge:async () => note ? JSON.stringify({schema:1,decisions:[],notes:[{id:'known',title:'已有笔记',body:'合成笔记',
          createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]}]}) : null,
      };
    }, {agents, preferences, note, reject, draft, buddy});
    await page.goto(origin);
    await page.locator('.qd-product-home').waitFor();
    return page;
  }

  const page = await desktop();
  await guide(page).waitFor();
  await page.locator('.qaw-scene').evaluate(node=>Promise.all([...node.querySelectorAll('img')].map(img=>img.decode())));
  const checkPage = async (n, width, height) => {
    const dialog = guide(page);
    assert.match(await dialog.locator('[aria-current=step]').getAttribute('aria-label'),new RegExp('第 ' + n + ' 页'));
    assert.equal(await dialog.locator('.qaw-scene img[data-shown=true]').count(),1);
    if (n === 2) await button(dialog,'重新检测').waitFor();
    const layout = await dialog.evaluate(el => {
      const box=el.getBoundingClientRect();
      const clipped = [...el.querySelectorAll('button,h2,p,blockquote')].filter(child=>{
        const b=child.getBoundingClientRect();
        return b.left<box.left-1 || b.right>box.right+1 || b.bottom>box.bottom+1;
      });
      return {fits:el.scrollWidth<=el.clientWidth+1 && el.scrollHeight<=el.clientHeight+1 &&
          box.top>=0 && box.bottom<=innerHeight+1, clipped:clipped.map(el=>el.innerText), height:box.height};
    });
    await capture(page, [width,height,n].join('-'));
    assert.ok(layout.fits && !layout.clipped.length, JSON.stringify({n,width,height,layout}));
    return layout.height;
  };
  assert.ok(await guide(page).locator('h2').evaluate(el=>el===document.activeElement));
  assert.equal(await guide(page).evaluate(el=>el.getAnimations({subtree:true}).some(a=>a.animationName?.startsWith('qaw-'))),false);
  assert.ok(!(await page.evaluate(()=>window.fixtureCalls)).includes('/v1/tools'),'no scan before intent');
  for (const [width,height] of [[1280,820],[900,600],[680,550],[390,760],[320,600]]) {
    await page.setViewportSize({width,height});
    const sizes=[];
    for (let n=1; n<=3; n++) {
      sizes.push(await checkPage(n,width,height));
      await button(guide(page),'下一页').click();
    }
    assert.equal(new Set(sizes).size,1,'stable carousel height ' + sizes);
  }
  console.log('Checked guide illustrations and viewport fit');
  await page.setViewportSize({width:1280,height:820});
  const act = (name, p=page) => button(guide(p),name).click();
  const heading = (name, p=page) => guide(p).getByRole('heading',{name,exact:true}).waitFor();
  const configs = p => p.evaluate(()=>JSON.parse(localStorage.getItem('quandeck.configured-agents.v1') || '[]'));
  await act('连接 Agent');
  await act('配置 Hermes');
  await heading('准备好 Hermes');
  await capture(page,'install');
  await act('已准备好，重新检测');
  await heading('尚未检测到 Hermes');
  await act('重选工具');
  await act('配置 Codex');
  await heading('连接 Codex');
  await capture(page,'check');
  await act('高级配置');
  await setup(page).waitFor();
  await page.keyboard.press('Escape');
  await heading('连接 Codex');
  await page.evaluate(()=>window.signIn=true);
  await act('测试连接');
  await heading('Agent 尚未登录');
  await capture(page,'failed');
  await page.evaluate(()=>{ window.signIn=false; window.deferProbe=true; });
  await act('重新测试');
  await page.waitForFunction(()=>!!window.finishProbe);
  await capture(page,'testing');
  assert.deepEqual(await configs(page),[]);
  await page.evaluate(()=>window.finishProbe());
  await heading('测试通过');
  await capture(page,'verified');
  assert.deepEqual(await configs(page),[]);
  await page.evaluate(()=>window.rejectSave=true);
  await act('保存配置');
  await heading('配置还没保存');
  assert.deepEqual(await configs(page),[]);
  await page.evaluate(()=>{ window.rejectSave=false; window.blockSave=true; });
  await act('保存配置');
  await page.waitForFunction(()=>!!window.finishSave);
  await page.keyboard.press('Escape');
  assert.ok(await guide(page).isVisible());
  await page.evaluate(()=>window.finishSave());
  await heading('Codex 已连接');
  await capture(page,'saved');
  const profiles=await configs(page);
  assert.equal(profiles.length,1);
  assert.equal(profiles[0].tool,'codex');
  assert.equal(profiles[0].scope,'application');
  await act('拆解任务');
  const sample=await guide(page).locator('blockquote').innerText();
  await act('填入首页');
  await guide(page).waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.activeElement?.matches('.qh-start textarea'));
  assert.equal(await page.locator('.qh-start textarea').inputValue(),sample);
  assert.ok(!(await page.evaluate(()=>window.fixtureCalls)).some(name=>['createProject','createTask','/v1/runs','/v1/discussions/open'].includes(name)));
  await capture(page,'prefilled');
  await page.reload();
  await page.locator('.qd-product-home').waitFor();
  assert.equal(await guide(page).count(),0);
  assert.equal(await page.locator('.qh-start textarea').inputValue(),sample);
  console.log('Checked real setup paths, sign-in recovery, test, save, draft and reload');
  await page.close();

  const key = 'quandeck.preferences.v1';
  const skip = await desktop({note:true, agents:'[]', preferences:JSON.stringify({name:'保留原名',compact:true})});
  await heading('连接你的第一个 Agent',skip);
  await skip.locator('.qh-start h1.qd-visually-hidden').waitFor({state:'attached'});
  assert.equal(await skip.locator('.qh-start-art').count(),0,'a returning workspace still gets first Agent setup');
  await skip.keyboard.press('End');
  await heading('从一句话开始',skip);
  await skip.keyboard.press('ArrowRight');
  await heading('连接你的第一个 Agent',skip);
  await skip.keyboard.press('Escape');
  await skip.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.agentWelcomeDismissed,key);
  const kept=await skip.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  assert.ok(kept.compact && kept.name==='保留原名');
  assert.ok(!(await skip.evaluate(()=>window.fixtureCalls)).includes('/v1/tools'));
  await skip.reload();
  await skip.locator('.qd-product-home').waitFor();
  await skip.locator('.qd-launch').waitFor({state:'hidden'});
  assert.equal(await guide(skip).count(),0);
  await button(skip,'设置').first().click();
  await button(skip.locator('#qd-account-menu'),'Agent 管理').click();
  await button(skip,'快速开始').click();
  await heading('连接你的第一个 Agent',skip);
  await act('先逛逛',skip);
  await guide(skip).waitFor({state:'hidden'});
  assert.ok(await button(skip,'快速开始').evaluate(el=>el===document.activeElement));
  await skip.close();
  console.log('Checked keyboard, durable skip with existing notes, settings replay and focus restoration');

  const offline={id:'stored',tool:'cursor',projectPath:'/fixture/offline',capabilities:{dispatch:false}};
  for (const agents of [JSON.stringify([offline]), '[{"tool":"legacy"}]', '{invalid']) {
    const existing=await desktop({agents});
    await existing.locator('.qd-launch').waitFor({state:'hidden'});
    assert.equal(await guide(existing).count(),0,'do not mistake existing or unreadable records for first use');
    await existing.close();
  }
  const denied=await desktop({reject:true});
  await act('先逛逛',denied);
  await denied.getByText(/未能保存引导偏好/).first().waitFor();
  assert.equal(await denied.evaluate(k=>localStorage.getItem(k),key),null);
  await denied.close();
  console.log('Checked offline and legacy profiles, damaged settings and write conflicts');

  const animated=await desktop({motion:true, buddy:true, draft:'保留正在编辑的内容'});
  await guide(animated).waitFor();
  assert.equal(await animated.locator('.qd-launch').count(),0);
  assert.ok(await guide(animated).locator('.qaw-trail').count());
  await animated.evaluate(()=>window.failTools=true);
  await act('连接 Agent',animated);
  await guide(animated).getByText(/本机服务暂时不可用/).waitFor();
  await animated.evaluate(()=>window.failTools=false);
  await act('重新检测',animated);
  await act('配置 Codex',animated);
  await animated.evaluate(()=>window.deferProbe=true);
  await act('测试连接',animated);
  await animated.waitForFunction(()=>!!window.finishProbe);
  assert.ok(await guide(animated).locator('.qaw-plane').evaluate(el=>el.getAnimations().some(a=>a.animationName==='qaw-outbound')));
  await act('重选工具',animated);
  await animated.evaluate(()=>window.finishProbe());
  await act('配置 WorkBuddy',animated);
  await heading('连接 WorkBuddy',animated);
  assert.deepEqual(await configs(animated),[]);
  assert.ok(!(await animated.evaluate(()=>window.fixtureCalls)).includes('connectWorkBuddy'));
  await act('连接 WorkBuddy',animated);
  await heading('WorkBuddy 已连接',animated);
  await act('填入首页',animated);
  await guide(animated).waitFor({state:'hidden'});
  assert.equal(await animated.locator('.qh-start textarea').inputValue(),'保留正在编辑的内容');
  assert.equal((await configs(animated))[0].tool,'workbuddy');
  await animated.close();
  console.log('Checked motion, service retry, stale probe, explicit WorkBuddy action and draft protection');

  const conflict=await desktop();
  await act('连接 Agent',conflict);
  await act('配置 Codex',conflict);
  await act('测试连接',conflict);
  await heading('测试通过',conflict);
  await conflict.evaluate(record=>{
    localStorage.setItem('quandeck.configured-agents.v1',JSON.stringify([record]));
    window.dispatchEvent(new Event('storage'));
  },offline);
  await act('保存配置',conflict);
  await heading('配置还没保存',conflict);
  assert.deepEqual(await configs(conflict),[offline]);
  await conflict.close();
  console.log('Checked a concurrent configuration never gets overwritten');

  // Native navigation can arrive while the first-run dialog owns focus.
  // A note requested by the user must be clickable immediately.
  const navigation = await desktop();
  await guide(navigation).waitFor();
  await navigation.evaluate(()=>window.dispatchEvent(new CustomEvent('quandeck:show-notes',
    {detail:{text:'外部笔记',files:[]}})));
  await navigation.locator('.qd-notes-shell').waitFor();
  assert.equal(await guide(navigation).count(),0);
  assert.equal(await navigation.evaluate(k=>localStorage.getItem(k),key),null);
  const home=navigation.locator('nav[aria-label="主导航"] button[aria-label="首页"]');
  await home.click();
  await navigation.locator('.qd-home-shell').waitFor();
  assert.equal(await guide(navigation).count(),0);
  assert.ok(!(await navigation.evaluate(()=>window.fixtureCalls)).includes('/v1/tools'));
  await navigation.close();
  console.log('Checked native navigation can leave the guide without writing a dismissal');
  for (const target of ['agenda','schedule','permissions']) {
    const requested=await desktop();
    await guide(requested).waitFor();
    const initial=await requested.locator('.qd-product-home').elementHandle();
    await requested.evaluate(target => {
      if (target==='agenda') window.showAgenda();
      if (target==='schedule') window.dispatchEvent(new Event('quandeck:show-schedule'));
      if (target==='permissions') window.nativeNavigate({view:'permissions'});
    },target);
    if (target==='agenda') await requested.waitForFunction(el=>!el.isConnected,initial);
    else await requested.locator('dialog[open]:not(.qd-agent-welcome)').waitFor();
    await guide(requested).waitFor({state:'hidden'});
    assert.equal(await requested.locator('dialog[open]').count(),target==='agenda' ? 0 : 1);
    assert.equal(await requested.evaluate(k=>JSON.parse(localStorage.getItem(k) ?? '{}').agentWelcomeDismissed,key),undefined);
    await requested.close();
  }
  console.log('Checked agenda reminders, schedule and permissions without stacking dialogs');
  assert.deepEqual(errors,[]);
});
