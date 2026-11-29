import test from 'node:test';
import assert from 'node:assert/strict';
import { projectResearchPrompt, projectEvidenceReceipt } from './app/note-project-research.mjs';

test('note relay sends the complete recorded memory once and never inserts source excerpts', () => {
  const ledger = {project:{name:'Demo'}, tasks: Array.from({length:27}, (_,i) => ({key: 't'+i, title: 'requirement-'+i}))};
  const blackboard = {tasks:[{taskKey:'t26',next:'review'}]};
  const discussion = {name:'Demo', ledger, blackboard, code:{snippets:[{text:'AUTO_SOURCE_FORBIDDEN'}]}};
  const prompt = projectResearchPrompt(discussion);
  assert.deepEqual(JSON.parse(prompt.slice(prompt.indexOf('\n') + 1)), {ledger, blackboard});
  assert.doesNotMatch(prompt, /AUTO_SOURCE_FORBIDDEN/);
  const files = [{path:'doc.md',startLine:2,endLine:3,sha256:'abcd'}];
  const receipt = projectEvidenceReceipt({input:{selection:{quote:'word'}},request:{prompt},discussion,memories:[],attachments:[],
    result:{sentPromptSha256:'transport-digest',projectFileAccess:{available:true,files,listCalls:1},output:{answer:'also-looked-at-fictional.txt'}}});
  assert.equal(receipt.project.ledgerCount,27);
  assert.equal(receipt.project.blackboardCount,1);
  assert.match(receipt.project.memorySha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(receipt.projectFileAccess.files,files);
  assert.equal(receipt.promptSha256,'transport-digest');
  assert.throws(() => projectResearchPrompt({name:'Missing'}),/项目记忆/);
});

import { githubRepository, projectMemoryLocations, readSelectedGitOrigin, syncNotebookMemory } from './app/project-memory-sync.mjs';
test('managed repository addresses exclude transport credentials and share links only to the repository', async () => {
  assert.equal(githubRepository('https://alice:example@github.com/org/repo.git?token=example#readme'),'https://github.com/org/repo');
  assert.equal(githubRepository('git@github.com:org/repo.git'),'https://github.com/org/repo');
  assert.equal(githubRepository('ssh://git@github.com/org/repo'),'https://github.com/org/repo');
  assert.equal(githubRepository('https://github.com.another-domain.test/org/repo'),undefined);
  assert.equal(githubRepository('file:///private/work/repo'),undefined);
  assert.equal(await readSelectedGitOrigin(undefined),undefined);
});
test('removing the last linked discussion removes it from future task memory', () => {
  const snapshot = {project:{id:'p'}};
  const records={quotes:[],discussions:[{id:'answer',agentAnswer:'a proposal'}]};
  let writes=0;
  const mutate=(id,apply)=>{assert.equal(id,'p');writes++;apply(snapshot);};
  const projectRecords=(id,notes)=>notes.length ? records : {quotes:[],discussions:[]};
  syncNotebookMemory(snapshot,[{}],projectRecords,mutate);
  syncNotebookMemory(snapshot,[{}],projectRecords,mutate);
  assert.equal(writes,1);
  syncNotebookMemory(snapshot,[],projectRecords,mutate);
  assert.equal(writes,2);
  assert.equal(snapshot.project.notebookMemory,undefined);
});

test('explicit user repository declarations have traceable provenance and do not require a local directory', () => {
  const url='https://github.com/org/repo', review={id:'r',reviewer:'用户回复成果',note:'更新本地的端，同步上传github：'+url+'/'};
  const s={project:{id:'p'},collaboration:{reviews:[review]}};
  assert.deepEqual(projectMemoryLocations(s),{repositoryUrl:url,repositorySource:{kind:'human-review',recordId:'r'}});
  assert.equal(projectMemoryLocations(s,'/new','https://github.com/org/stale').repositoryUrl,url);
  s.collaboration.reviews=[];
  s.project.description='本项目 GitHub 仓库地址：'+url;
  assert.equal(projectMemoryLocations(s).repositorySource.kind,'project-description');
  delete s.project.description;
  s.tasks={t:{id:'t',originalTitle:'请推送到 '+url,inputs:[]}};
  assert.equal(projectMemoryLocations(s).repositorySource.kind,'task');
  s.tasks.t.originalTitle='更新';
  s.tasks.t.inputs.push({id:'input',text:'push to '+url});
  assert.deepEqual(projectMemoryLocations(s).repositorySource,{kind:'task-input',recordId:'input'});
});

test('references, second-hand responses, negative instructions and ambiguous destinations do not claim a repository', () => {
  const url='https://github.com/org/repo', other='https://github.com/org/other';
  const s={project:{id:'p'},collaboration:{artifacts:[{id:'artifact',body:'推送到 '+url}],reviews:[{id:'r',reviewer:'Codex',note:'推送到 '+url}]}};
  for (const description of [url,'参考项目仓库地址：'+url,'不要推送到 '+url,'推送到 '+url+' 吗？','项目地址：'+url+'/tree/main','推送到 '+url+' 或 '+other,'项目地址：'+url+'。项目地址：'+other]) {
    s.project.description=description; assert.equal(projectMemoryLocations(s),undefined,description);
  }
  s.project.description='项目地址：'+url;
  s.tasks={t:{id:'t',title:'推送到 '+other}};
  assert.equal(projectMemoryLocations(s),undefined);
});

test('only same-directory Git metadata is retained on a refresh; switching or clearing the binding drops it', () => {
  const url='https://github.com/org/repo';
  const s={project:{id:'p',memoryLocations:{sourceDirectory:'/old',repositoryUrl:url}}};
  assert.deepEqual(projectMemoryLocations(s,'/old'),{sourceDirectory:'/old',repositoryUrl:url,repositorySource:{kind:'git-origin',recordId:'p'}});
  assert.deepEqual(projectMemoryLocations(s,'/new'),{sourceDirectory:'/new'});
  assert.equal(projectMemoryLocations(s),undefined);
});
