// A fresh desktop may still be presenting the first-run guide. Go through
// its normal dismissal before using the rail, just as a first-time user does.
export async function checkTemporaryStartup(webContents) {
  webContents.setBackgroundThrottling(false);
  return webContents.executeJavaScript(`(async () => {
    const wait = async (read, label) => {
      for (let i = 0; i < 100; i++) {
        const value = read();
        if (value) return value;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw Error('Temporary conversation: ' + label);
    };
    const button = (root, label) => Array.from(root.querySelectorAll('button'))
      .find(b => !b.disabled && (b.getAttribute('aria-label') || b.textContent.trim()) === label);
    await wait(() => !document.querySelector('.qd-launch'), 'first launch did not finish');
    const guide = document.querySelector('dialog[open][aria-label="Agent 快速开始"]');
    if (guide) {
      (await wait(() => button(guide, '先逛逛'), 'welcome action unavailable')).click();
      await wait(() => !guide.open || !guide.isConnected, 'welcome still open');
    }
    const open = async () => {
      const trigger = await wait(() => {
        const entry = document.querySelector('.qd-product-navigation button[aria-label="临时问问"]');
        if (!entry || entry.disabled) return;
        const rect = entry.getBoundingClientRect();
        return entry.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)) && entry;
      }, 'entry obstructed');
      trigger.click();
      const panel = await wait(() => document.querySelector('dialog[open][aria-label="临时问问"]'), 'entry did not open');
      const field = await wait(() => panel.querySelector('textarea[aria-label="临时提问"]'), 'missing composer');
      if (field.value || panel.querySelector('article')) throw Error('Temporary conversation restored discarded content');
      for (const name of ['洞察研究', '旅行规划', '工作汇报', '项目管理']) {
        if (!button(panel, name)) throw Error('Missing temporary channel: ' + name);
      }
      return {panel, field};
    };
    const end = async panel => {
      button(panel, '结束并清空').click();
      await wait(() => !panel.isConnected, 'temporary panel did not close');
    };
    const {panel, field} = await open();
    // No Agent is configured on this isolated installation. An unanswered
    // request must stay local to this dialog and disappear on dismissal.
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, '安装检查用的临时问题');
    field.dispatchEvent(new Event('input', {bubbles:true}));
    (await wait(() => button(panel, '发送临时提问'), 'send unavailable')).click();
    await wait(() => button(panel, '重新提问'), 'missing unanswered turn');
    await end(panel);
    await end((await open()).panel);
    return {channels:4, cleared:true, welcomeDismissed:!!guide};
  })()`);
}

/** Verify the desktop project route and the Home task composer. */
export async function checkProjectWorkspaceFromInbox(webContents, projectId, expected) {
  await webContents.executeJavaScript(`(async () => {
    const id = ${JSON.stringify(projectId)};
    const wait = async (read, label) => {
      for (let i = 0; i < 100; i++) {
        const found = read();
        if (found) return found;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw Error('Project navigation: ' + label);
    };
    const navigate = label => [...document.querySelectorAll('nav[aria-label="主导航"] button')]
      .find(button => (button.getAttribute('aria-label') || button.textContent.trim()) === label).click();
    const entry = () => [...document.querySelectorAll('.qdesk-name[data-project-id]')].find(button => button.dataset.projectId === id);
    const summary = () => document.querySelector('.qspace[data-project-view="summary"] .qspace-nav [data-view="summary"][aria-current="page"]')
      && document.querySelector('.qdesk-overview')?.dataset.projectId === id;
    navigate('帮你管');
    const open = await wait(entry, 'project directory');
    const name = open.querySelector('strong').textContent.trim();
    const more = open.closest('li')?.querySelector('.qdesk-more');
    if (!more || more.getAttribute('aria-label') !== '更多操作：' + name) throw Error('Missing project actions');
    more.click();
    const menu = await wait(() => open.closest('li').querySelector('.qdesk-menu:popover-open'), 'project actions menu');
    const remove = menu.querySelector('button[aria-label^="删除项目 "]');
    if (remove?.getAttribute('aria-label') !== '删除项目 ' + name || remove.disabled)
      throw Error('Project directory is missing its named delete action');
    menu.hidePopover();
    open.click();
    await wait(summary, 'project overview');
    const views = [...document.querySelectorAll('.qspace-nav [data-view]')].map(button=>button.textContent.trim());
    if (views.join('/') !== '概览/任务/日程/看板/时间线/资料与成果') throw Error('Incomplete project views');
    const visit = async (view, content) => {
      const tab = await wait(() => document.querySelector('.qspace-nav [data-view="' + view + '"]'), view + ' entry');
      tab.click();
      return wait(() => tab.getAttribute('aria-current') === 'page'
        && document.querySelector('.qspace[data-project-view="' + view + '"] ' + content), view + ' content');
    };
    await visit('agenda', '.qpa select[aria-label="筛选项目日程"]');
    await visit('board', '.qpw-board .qpw-lane');
    await visit('timeline', '.qpt .qhg-grid .qhg-task');
    const plan = await wait(() => document.querySelector('.qspace-nav [data-view="overview"]'), 'project plan entry');
    plan.click();
    await wait(() => plan.getAttribute('aria-current') === 'page', 'project plan selected');
    const taskLabel = '查看任务 ' + ${JSON.stringify(expected.task)};
    const task = await wait(() => [...document.querySelectorAll('.qspace button[aria-label]')]
      .find(button => button.getAttribute('aria-label') === taskLabel), 'persisted task');
    task.click();
    const panels = await wait(() => {
      const buttons = [...document.querySelectorAll('dialog[open] .qps-task-tabs [role="tab"]')];
      return buttons.length===3 && buttons;
    }, 'task drawer tabs');
    if(panels.map(b=>b.textContent.trim()).join('/')!=='目标与验收/进展记录/任务成果') throw Error('Unexpected task drawer tabs');
    const [brief,progress,delivery]=panels;
    progress.click();
    await wait(()=>progress.getAttribute('aria-selected')==='true' && document.querySelector('.qps-task-drawer-body')?.getAttribute('aria-labelledby')===progress.id,'task progress');
    brief.click();
    await wait(()=>['任务目标','预期成果','验收标准'].every(label=>
      [...document.querySelectorAll('.qps-criteria-report section[aria-labelledby]')].some(el=>
        document.getElementById(el.getAttribute('aria-labelledby'))?.textContent.trim()===label)),'task goal, deliverable and acceptance');
    await wait(()=>document.querySelector('.qps-task-drawer-body')?.textContent.includes(${JSON.stringify(expected.criterion)}),'persisted acceptance criteria');
    delivery.click();
    await wait(()=>document.querySelector('.qps-report-body')?.textContent.includes(${JSON.stringify(expected.delivery)}),'accepted task delivery');
    document.querySelector('button[aria-label="关闭任务面板"]').click();
    navigate('首页');
    await wait(() => document.querySelector('section.qh-project-notes[aria-label="我的项目"] button[aria-label^="打开项目："]'), 'Home project entry');
    const tools = await wait(() => document.querySelector('[aria-label="任务管理"] button[aria-label="新建任务"]'), 'Home task-management entry');
    tools.click();
    const taskDialog = await wait(() => document.querySelector('.qh-task-dialog[open]'), 'Home task creation modal');
    if (!taskDialog.querySelector('select[required]')) throw Error('Task creation requires a project');
    taskDialog.querySelector('button[aria-label="关闭"]').click();
    navigate('帮你管');
    const directoryRow = await wait(entry, 'project directory after task modal');
    directoryRow.click();
    await wait(summary, 'project overview after Home');
    const directory = await visit('documents', '.qpr');
    if (!directory.querySelector('input[aria-label="搜索资料与成果"]')) throw Error('Missing project resource search');
    const guide = [...directory.querySelectorAll('header button')].find(button =>
      ['成果笔记','行程攻略'].includes(button.textContent.trim()));
    if (!guide) throw Error('Missing project outcome');
    guide.click();
    await wait(()=>document.querySelector('.qspace[data-project-view="guide"] .qspace-nav [data-view="documents"][aria-current="page"]'),'project guide entry');
    if(document.querySelector('button[aria-label="打开项目工具"], nav[aria-label="项目页签"]'))
      throw Error('Desktop navigation returned to the retired project tools');
  })()`);
}

/** Installer-only regression: the caller selects isolated --smoke-test user data. */
export async function checkIntegration(core, store, webContents) {
  const require = (value, message) => { if (!value) throw new Error('Integration smoke: ' + message); };
  const wait = async (predicate, label = 'semantic review') => {
    for (let attempt = 0; attempt < 100; attempt++) { const value = await predicate(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 100)); }
    throw new Error('Integration smoke timed out: ' + label);
  };
  const project = await core.createProject({ name: '安装验证 · 多任务完整成果' });
  require(project.ok && project.projectId, 'project creation');
  let serial = 0;
  const collaborate = async (type, taskId, payload) => {
    const snapshot = await core.load();
    const result = await core.collaborate({ projectId: project.projectId, idempotencyKey: `integration-collab-smoke-${++serial}`, type, taskId, payload,
      ...(taskId ? { expectedVersion: snapshot.collaboration.tasks[taskId].version } : {}) });
    require(result.ok, `${type}: ${result.message}`); return result;
  };
  const createSource = async (title, body) => {
    const taskId = (await collaborate('create_task', undefined, { title, goal: title, owner: 'me', criteria: ['记录当天安排并保留来源'] })).resourceId;
    const submission = await collaborate('submit', taskId, { title, body, sourceIds: [], unresolved: [], nextSteps: [] });
    await collaborate('review', taskId, { submissionId: submission.resourceId, verdict: 'accepted', checks: [true], note: '隔离安装验收样例，已人工核对' });
    return { taskId, artifactId: (await core.load()).collaboration.tasks[taskId].acceptedArtifactId };
  };
  const first = await createSource('第一天 · 抵达曼谷', '抵达后先办理入住，留出休息时间。');
  const second = await createSource('第二天 · 街区漫步', '上午街区漫步，下午自由活动。');
  const sourceIds = [first.artifactId, second.artifactId];
  const artifactsBefore = JSON.stringify((await core.load()).collaboration.artifacts);
  const integrate = async (type, draftId, payload, overrides = {}) => {
    const snapshot = await core.load();
    return core.integrate({ projectId: project.projectId, idempotencyKey: `integration-smoke-${++serial}`, type, draftId, payload,
      ...(draftId ? { expectedRevision: snapshot.integration.drafts[draftId].revision } : {}), ...overrides });
  };
  const success = (result, operation) => { require(result.ok, `${operation}: ${result.message}`); return result; };
  const content = async draftId => { const state = (await core.load()).integration; return state.revisions.find(revision => revision.id === state.drafts[draftId].revisionId); };
  const created = success(await integrate('create', undefined, { title: '泰国两日 · 安装验收完整攻略', sourceIds }), 'create');
  const initial = await content(created.draftId);
  success(await integrate('save', created.draftId, { title: initial.title, sourceIds, sections: initial.sections.map((section, index) => ({ ...section, schedule: { date: `2026-12-${10 + index}` } })) }), 'date-only save');
  success(await integrate('publish', created.draftId, { expectedBundleVersion: 0, reviewed: true, reviewNote: '人工核对两个样例来源与分日安排' }), 'publish v1');
  const publishedV1 = JSON.stringify((await core.load()).integration.versions[0]);
  const left = success(await integrate('create', undefined, { bundleId: created.bundleId }), 'left draft').draftId;
  const right = success(await integrate('create', undefined, { bundleId: created.bundleId }), 'right draft').draftId;
  const leftContent = await content(left), rightContent = await content(right);
  success(await integrate('save', left, { title: leftContent.title, sourceIds, sections: leftContent.sections.map((section, index) => index === 0 ? { ...section, body: section.body + '\n\n补充：入住后确认次日出发安排。' } : section) }), 'save first task change');
  success(await integrate('save', right, { title: rightContent.title, sourceIds, sections: rightContent.sections.map((section, index) => index === 1 ? { ...section, body: section.body + '\n\n补充：自由活动结束后核对返程准备。' } : section) }), 'save second task change');
  const beforeCAS = JSON.stringify((await core.load()).integration);
  const staleWrite = await integrate('save', right, { title: rightContent.title, sourceIds, sections: rightContent.sections }, { expectedRevision: 1 });
  require(!staleWrite.ok && JSON.stringify((await core.load()).integration) === beforeCAS, 'stale revision rejects without mutation');
  const unavailable = await core.reviewIntegration(right, project.projectId);
  if (unavailable.ok) {
    require(unavailable.jobId, 'queued semantic review supplies its persisted job ID');
    const failed = await wait(async () => { const job = (await core.load()).integration.reviewJobs?.[unavailable.jobId]; return job?.status === 'failed' ? job : false; });
    require(failed.actualTokens === 0 && failed.usageFinal === true && !failed.sourceSessionId && !(await core.load()).integration.reviews?.length, 'unconfigured Agent records failure and zero usage without fabricated review');
  } else require(!(await core.load()).integration.reviews?.length, 'rejected semantic review cannot fabricate a passed result');
  success(await integrate('publish', left, { expectedBundleVersion: 1, reviewed: true, reviewNote: '第一天人工核对完成' }), 'publish v2');
  const stalePublish = await integrate('publish', right, { expectedBundleVersion: 2, reviewed: true, reviewNote: 'should be blocked by stale base' });
  require(!stalePublish.ok, 'stale base cannot overwrite newer published result');
  success(await integrate('rebase', right, { expectedBundleVersion: 2, choices: {} }), 'merge independent task changes');
  success(await integrate('publish', right, { expectedBundleVersion: 2, reviewed: true, reviewNote: '已合入第一天更新，并核对第二天与返程安排兼容' }), 'publish v3');
  const snapshot = await core.load();
  const current = snapshot.integration.versions.find(version => version.id === snapshot.integration.bundles[created.bundleId].publishedVersionId);
  require(current.version === 3 && current.sections[0].body.includes('次日出发') && current.sections[1].body.includes('返程准备'), 'both non-overlapping changes survive merge');
  require(JSON.stringify(snapshot.integration.versions[0]) === publishedV1 && JSON.stringify(snapshot.collaboration.artifacts) === artifactsBefore, 'published history and source artifacts stay unchanged');
  require(!snapshot.agents.length && !Object.keys(snapshot.sessions).length && !Object.keys(snapshot.collaboration.runs).length && !(snapshot.integration.reviews ?? []).length, 'manual integration must not fabricate AI sessions or reviews');
  const lookup = await core.queryTaskMemory({ projectId: project.projectId, query: first.taskId, limit: 2 });
  require(lookup.total === 1 && lookup.items[0].taskId === first.taskId && lookup.items[0].summary.includes('办理入住') && lookup.items[0].executions.length === 0, 'exact task lookup provides bounded accepted-result card');
  const persisted = store.read('quandeck.projects.v1');
  require(persisted.projects[project.projectId].integration.versions.length === 3, 'versions persisted to SQLite');
  persisted.projects[project.projectId].integration.versions[0].sections[0].body = 'illegal rewrite';
  let rejected = false; try { store.write('quandeck.projects.v1', persisted); } catch { rejected = true; }
  require(rejected && JSON.stringify(store.read('quandeck.projects.v1').projects[project.projectId].integration.versions[0]) === publishedV1, 'immutable published history rejects direct rewrite');
  await checkProjectWorkspaceFromInbox(webContents, project.projectId, {task:'第一天 · 抵达曼谷',criterion:'记录当天安排并保留来源',delivery:'办理入住'});
  await webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('quandeck:show-results'))`);
  await wait(() => webContents.executeJavaScript(`(() => {
    const button = Array.from(document.querySelectorAll('nav[aria-label="成果内容"] button')).find(button => button.textContent.trim() === '完整成果 · 历史');
    if (!button) return false;
    button.click(); return true;
  })()`), 'open integration history for the active project');
  await wait(() => webContents.executeJavaScript(`(() => {
    const select = document.querySelector('select[aria-label="选择历史完整成果"]');
    if (!select) return false;
    select.value = ${JSON.stringify(current.id)};
    select.dispatchEvent(new Event('change', {bubbles:true}));
    return true;
  })()`), 'select the verified published revision');
  await wait(() => webContents.executeJavaScript(`document.querySelector('.qd-integration-document h2')?.textContent === '泰国两日 · 安装验收完整攻略' && document.querySelectorAll('.qd-integration-timeline .qd-integration-chapter').length === 2`), 'read the final timeline');
  await webContents.executeJavaScript(`document.querySelector('.qd-integration-provenance > summary')?.click()`);
  require(await webContents.executeJavaScript(`document.querySelectorAll('.qd-integration-source-matrix a.is-used').length === 2 && document.querySelector('.qd-integration-route')?.textContent.includes('2026-12-10') && document.querySelector('.qd-integration-document')?.innerText.includes('次日出发') && document.querySelector('.qd-integration-document')?.innerText.includes('返程准备')`), 'real timeline and source coverage render');
  return { ok: true, versionedMerge: true, sourcePreserved: true, casProtected: true, taskLookup: true, rendered: true, immutableHistory: true };
}
