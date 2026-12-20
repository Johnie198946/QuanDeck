import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { relayNoteQuestion } from '../desktop/app/knowledge-source.mjs';

const { chromium } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4948';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/selection-project';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1340, height: 840 }, deviceScaleFactor: 1 });
page.setDefaultTimeout(7500);
const quote = '你需要先设计好解决方案';
const preceding = '创建 AI 任务时，应在所属项目的日程里记录首次执行时间。';
const following = '验收后，日程需要显示完成时间。';
const question = '结合项目现有约束，该怎样设计日程？';
const firstAnswer = '建议沿用已有日程，分别记录首次执行和验收时间。';
const followAnswer = '可以按这两个时间点验证同一个任务。';
const projectName = 'QuanDeck优化';
const goal = '每个任务沿用同一条项目日程。';
const task = '日程标题需包含任务简称';
const privateMarker = '针叶林采购明细';
const attachmentText = '每个日程只允许绑定一个任务编号。';
const inputs = [];
const prompts = [];
const resolvedProjects = [];
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());

async function openSelection(text) {
  const editor = page.getByRole('textbox', { name: '笔记正文' });
  await editor.evaluate((el, value) => {
    el.focus();
    const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const node = texts.currentNode;
      const start = node.textContent.indexOf(value);
      if (start < 0) continue;
      node.parentElement.scrollIntoView({block:'center'});
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + value.length);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      return;
    }
    throw Error('Synthetic excerpt missing');
  }, text);
  await page.getByRole('button', { name: '就这段提问' }).click();
  return page.getByRole('region', { name: '就这段提问' });
}

async function taskCounts() {
  return page.evaluate(async () => (await window.discussionRepo.listProjects()).map(snapshot => ({
    id: snapshot.project.id, tasks: Object.keys(snapshot.tasks).sort(), sessions: Object.keys(snapshot.sessions).sort(),
  })));
}

try {
  // Use the real note store, project repository, project-evidence projection and native relay.
  // The synthetic Agent returns a deterministic receipt. This test never contacts an outside service.
  const relay = async (input, library, selectionOnly = true) => {
    if (selectionOnly) inputs.push(input);
    return relayNoteQuestion(input, {
      selectionOnly, agentRelay: true,
      projectId: 'personal-knowledge', connection: { connectionId: 'qa', tool: 'codex' }, readLibrary: () => library,
      readAttachment: id => { assert.equal(id, 'schedule-rules'); return Buffer.from(attachmentText); },
      priorBinding: (id, noteId) => {
        const prior = prompts.find(request => request.requestId === id && request.noteThread.noteId === noteId);
        return prior && { projectId: prior.projectId, connectionId: prior.connectionId };
      },
      readDiscussionProject: async (id, query) => {
        resolvedProjects.push(id);
        return page.evaluate(async ({ id, query }) => {
          const { savedProjectDiscussion } = await import('/src/data/projectBriefAgentInput.ts');
          const snapshot = await window.discussionRepo.getProjectSnapshot(id);
          const notes = JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes;
          return savedProjectDiscussion(snapshot, notes, query);
        }, { id, query });
      },
      assist: async request => {
        prompts.push(request);
        const answer = input.parentAnswerId ? followAnswer : input.selection.quote === quote ? firstAnswer : '已收到这段提问。';
        return { ...request, sourceSessionId: 'synthetic-discussion', contextPolicy: 'new-agent-session',
          toolPolicy: 'agent-defaults', noteConversation: 'new', output: { answer } };
      },
    });
  };
  await page.exposeFunction('discussionAgent', relay);

  await page.addInitScript(({ quote, preceding, following, projectName, goal, task, privateMarker, attachmentBytes }) => {
    const key = 'quandeck.personal-knowledge.v1';
    if (!localStorage.getItem(key)) {
      const at = '2026-11-28T10:00:00Z';
      const record = (id, title, body) => ({ id, title, body, createdAt: at, updatedAt: at, revision: 1,
        attachments: [], history: [], expansions: [] });
      localStorage.setItem(key, JSON.stringify({ schema: 1, decisions: [], notes: [
        record('schedule', '日程问题', [preceding, quote, following].join('\n\n')),
        { ...record('other', '采购备忘', privateMarker), attachments:[
          { id:'schedule-rules',name:'日程字段.txt',size:attachmentBytes,type:'text/plain' },
        ] },
      ] }));
    }
    async function setup() {
      const { LocalWorkdeckDataSource } = await import('/src/data/repository.ts');
      const repo = new LocalWorkdeckDataSource();
      if (!(await repo.listProjects()).length) {
        for (const [name, description, text] of [[projectName, goal, task], ['另一项目', privateMarker, privateMarker]]) {
          const project = await repo.createProject({ name, description });
          if (!project.ok) throw Error(project.message);
          const created = await repo.createTaskWithAttachments(text, [], project.projectId);
          if (!created.ok) throw Error(created.message);
        }
      }
      window.discussionRepo = repo;
      return repo;
    }
    let pending;
    const get = () => pending ??= setup();
    window.quandeckDesktop = {
      platform: 'darwin', bootstrap: async () => { await get(); return {}; },
      getConnection: async () => ({ baseUrl: 'http://127.0.0.1:9099', token: '' }),
      command: async (name, args) => (await get())[name](...args),
      onSnapshot: listener => window.discussionRepo.subscribe(listener),
      onNavigate: () => () => {}, onStorageError: () => () => {},
      savePreference: async (k, value) => localStorage.setItem(k, value),
      readKnowledge: async () => localStorage.getItem(key),
      compareKnowledge: async (old, next) => {
        if (localStorage.getItem(key) !== old) return false;
        localStorage.setItem(key, next);
        return true;
      },
      expandKnowledge: input => window.discussionAgent(input, JSON.parse(localStorage.getItem(key))),
    };
  }, { quote, preceding, following, projectName, goal, task, privateMarker, attachmentBytes:Buffer.byteLength(attachmentText) });

  await page.goto(origin);
  const notesTab = page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '帮你记', exact: true });
  const enterNotes = async () => {
    await notesTab.click();
    await page.getByRole('button', { name: '日程问题', exact: true }).click();
    await page.getByRole('textbox', { name: '笔记正文' }).getByText(quote, { exact: true }).first().waitFor();
  };
  await enterNotes();
  const countsBefore = await taskCounts();
  const form = await openSelection(quote);
  const projectButton = panel => panel.getByRole('button', { name: '选择项目背景' });
  async function pickProject(panel, name) {
    const button = projectButton(panel);
    await button.click();
    const options = panel.getByRole('region', { name: '项目背景' });
    await options.getByRole('button', { name, exact: true }).click();
    assert.equal(await button.innerText(), name);
    assert.equal(await button.getAttribute('aria-expanded'), 'false');
  }
  const project = projectButton(form);
  await project.waitFor();
  assert.equal(await project.evaluate(element => !!element.closest('details')), false);
  assert.equal(await project.innerText(), '不附带项目', 'Unlinked note does not borrow the active or similarly named project');
  const projectId = await page.evaluate(async name =>
    (await window.discussionRepo.listProjects()).find(s => s.project.name === name).project.id, projectName);
  await pickProject(form, projectName);
  assert.equal(await form.getByRole('textbox', { name: '补充问题' }).inputValue(), '');
  const send = form.getByRole('button', { name: '发送问题' });
  assert.equal(await send.isEnabled(), true, 'Selected imperative and project need no further typing');
  await mkdir(output, { recursive: true });
  await page.screenshot({ path: path.join(output, 'discussion-example.png') });
  await send.click();
  await page.getByText(firstAnswer, { exact: true }).first().waitFor();
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes[0].expansions);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes[0].expansions.length === 1);
  const [parent] = await saved();
  assert.equal(parent.discussionProjectId, projectId);
  assert.equal(parent.discussionProjectName, projectName);
  assert.equal(parent.evidenceReceipt.version, 2);
  assert.ok(parent.evidenceReceipt.promptVersion);
  assert.match(parent.evidenceReceipt.promptSha256, /^[0-9a-f]{64}$/);
  assert.equal(parent.evidenceReceipt.quoteChars, quote.length);
  assert.equal(parent.evidenceReceipt.project.name, projectName);
  assert.equal(parent.evidenceReceipt.attachments.length, 0);
  assert.equal(parent.evidenceReceipt.beforeChars, inputs[0].noteContext.before.length);
  assert.equal(parent.evidenceReceipt.afterChars, inputs[0].noteContext.after.length);
  assert.ok(!prompts[0].prompt.includes(attachmentText));
  assert.ok(parent.sourceIds.includes('project:' + projectId));
  assert.match(inputs[0].question, /方案/);
  assert.equal(inputs[0].selection.quote, quote);
  assert.equal(inputs[0].discussionProjectId, projectId);
  assert.equal(inputs[0].noteProjectChoice, projectId);
  assert.ok(inputs[0].noteContext.before.includes(preceding));
  assert.ok(inputs[0].noteContext.after.includes(following));
  assert.equal(inputs[0].workspaceEvidence, undefined);
  assert.equal(prompts[0].projectId, projectId);
  for (const value of [projectName, task, goal, preceding, following]) assert.ok(prompts[0].prompt.includes(value), 'Missing ' + value);
  assert.ok(!prompts[0].prompt.includes(privateMarker));

  await page.reload();
  await enterNotes();
  await page.getByRole('tab', { name: '批注与任务', exact: true }).click();
  await page.locator('.qn-work-row[data-comment-kind=question] .qn-work-open').first().click();
  const answerCard = page.locator('.qn-work-result').filter({has:page.locator('[data-work-turn="answer:'+parent.id+'"]')});
  await answerCard.getByText(firstAnswer, {exact:true}).waitFor();
  assert.equal(await answerCard.getByText('本轮依据', {exact:true}).count(), 0);
  assert.equal(await answerCard.getByRole('button', {name:'查看所选原文'}).count(), 0);
  assert.deepEqual((await saved())[0].evidenceReceipt, parent.evidenceReceipt);
  await answerCard.getByRole('button', { name: '回答详情' }).click();
  const panel = page.getByRole('dialog', { name: '选段回答' });
  await panel.getByRole('button', { name: '继续追问' }).click();
  const follow = page.getByRole('region', {name:'笔记回答'});
  await projectButton(follow).waitFor();
  assert.equal(await projectButton(follow).innerText(), projectName);
  await follow.getByRole('textbox', { name: '追问', exact: true }).fill('前面的方案要怎么验收？');
  await follow.getByRole('button', { name: '发送追问' }).click();
  await page.getByText(followAnswer, { exact: true }).first().waitFor();
  assert.equal(inputs[1].parentAnswerId, parent.id);
  assert.equal(inputs[1].workspaceEvidence, undefined);
  assert.equal(prompts[1].projectId, projectId);
  assert.equal(prompts[1].noteThread.selectionSession, true);
  for (const value of [firstAnswer, inputs[0].question, preceding]) assert.ok(prompts[1].prompt.includes(value));
  assert.ok(!JSON.stringify(prompts[1]).includes(privateMarker));
  assert.deepEqual(resolvedProjects, [projectId, projectId]);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes[0].expansions.length === 2);
  assert.ok((await saved()).some(item => item.parentAnswerId === parent.id && item.discussionProjectId === projectId));

  async function askAnother(text, includeProject) {
    const f = await openSelection(text);
    await pickProject(f, includeProject ? projectName : '不附带项目');
    await f.getByRole('textbox', { name: '补充问题' }).fill(includeProject ? question : '请解释这句话。');
    await f.getByRole('button', { name: '发送问题' }).click();
  }
  await askAnother(preceding, true);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes[0].expansions.length === 3);
  assert.equal(inputs[2].question, question);
  assert.equal(inputs[2].surrounding, undefined);
  assert.equal(prompts[2].projectId, projectId);
  assert.ok(inputs[2].noteContext.after.includes(following), 'The desktop composer supplies the current note automatically');
  assert.ok(!prompts[2].prompt.includes('用户选中的原文上下文：'), 'Legacy context is not appended a second time');
  await page.locator('.qn-work-row[data-work-current] .qn-work-open').click();
  await askAnother(following, false);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes[0].expansions.length === 4);
  assert.equal(inputs[3].discussionProjectId, undefined);
  assert.equal(inputs[3].noteProjectChoice, '');
  assert.equal(inputs[3].surrounding, undefined);
  assert.equal(prompts[3].projectId, 'personal-knowledge');
  assert.ok(!prompts[3].prompt.includes(goal));
  assert.deepEqual(resolvedProjects, [projectId, projectId, projectId]);
  assert.deepEqual(await taskCounts(), countsBefore, 'Discussion must not create a work task or execution session');
  // The desktop selection composer now attaches only the local excerpt and note context.
  // Check the separate attachment-capable relay explicitly, without injecting files into UI requests.
  const library = await page.evaluate(() => JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')));
  const attached = await relay({ ...inputs[0], noteContext: undefined, requestId: crypto.randomUUID(),
    attachmentRefs: [{ noteId: 'other', revision: 1, fileId: 'schedule-rules' }],
  }, library, false);
  assert.equal(attached.evidenceReceipt.beforeChars, 0);
  assert.equal(attached.evidenceReceipt.afterChars, 0);
  assert.equal(attached.evidenceReceipt.attachments.length, 1);
  assert.equal(attached.evidenceReceipt.attachments[0].name, '日程字段.txt');
  assert.equal(attached.evidenceReceipt.attachments[0].bytes, Buffer.byteLength(attachmentText));
  assert.ok(prompts.at(-1).prompt.includes(attachmentText));
  assert.ok(!prompts.at(-1).prompt.includes(privateMarker));
  assert.deepEqual(errors, []);
  console.log('PASS project selector, adjacent paragraphs, scoped project evidence, explicit cross-note attachment relay with context omitted, retained per-turn receipt behind a clean answer card, reopened follow-up, no-project mode, unchanged task/session records. External inference simulated.');
} finally {
  await browser.close();
}
