import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,symlink,readdir,rm,stat,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {browserRuleTarget,configureBrowserRule,mergeBrowserRule} from './app/ego-browser-rules.mjs';

test('Ego Lite writes only the selected agent file and is reversible, idempotent and CRLF-safe',async t=>{
  const home=await mkdtemp(join(tmpdir(),'qd-rule-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const projectPath=join(home,'workspace');
  await mkdir(projectPath);
  const options={home,env:{}};
  for(const [tool,dir,file] of [['codex','.codex','AGENTS.md'],['claude','.claude','CLAUDE.md'],
    ['hermes','.hermes','AGENTS.md'],['antigravity','.gemini','GEMINI.md'],['dsh','workspace','AGENTS.md'],['workbuddy','workspace','AGENTS.md']]){
    const connection={tool,projectPath};
    const path=join(home,dir,file);
    assert.equal(browserRuleTarget(connection,options).path,path);
    await mkdir(join(home,dir),{recursive:true});
    const original='# My instructions\r\n\r\nKeep these.\r\n\r\n';
    await writeFile(path,original,{mode:0o640});
    assert.equal(await configureBrowserRule(connection,true,options),file);
    const after=await readFile(path,'utf8');
    assert.ok(after.startsWith(original));
    assert.match(after,/ego-browser skill/);
    assert.match(after,/--use-mock-keychain/);
    assert.doesNotMatch(after,/(?<!\r)\n/);
    const before=await stat(path);
    if(process.platform!=='win32')assert.equal(before.mode&0o777,0o640);
    await configureBrowserRule(connection,true,options);
    assert.equal((await stat(path)).ino,before.ino);
    await configureBrowserRule(connection,false,options);
    assert.equal(await readFile(path,'utf8'),original);
  }
  const config=join(home,'codex-custom');
  const target={tool:'codex'};
  const custom={home,env:{CODEX_HOME:config}};
  await configureBrowserRule(target,true,custom);
  const file=join(config,'AGENTS.md');
  const body=await readFile(file,'utf8');
  assert.match(body,/统一使用 Ego Lite/);
  await writeFile(file,body.replace('统一使用','测试'));
  await configureBrowserRule(target,true,custom);
  assert.equal(await readFile(file,'utf8'),body);
  await writeFile(file,'original\n');
  await assert.rejects(configureBrowserRule(target,true,{...custom,current:()=>false}));
  assert.equal(await readFile(file,'utf8'),'original\n');
  assert.deepEqual(await readdir(config),['AGENTS.md']);
  if(process.platform!=='win32'){
    const alternate=join(home,'link');
    await mkdir(alternate);await symlink(file,join(alternate,'AGENTS.md'));
    await assert.rejects(configureBrowserRule(target,true,{home,env:{CODEX_HOME:alternate}}));
    assert.equal(await readFile(file,'utf8'),'original\n');
  }
});
test('broken blocks and missing agent scopes do not overwrite instructions',()=>{
  const section=mergeBrowserRule('',true);
  assert.throws(()=>mergeBrowserRule(section+section,true));
  assert.throws(()=>mergeBrowserRule(section.slice(0,-24),false));
  assert.throws(()=>browserRuleTarget({tool:'dsh',projectPath:'..'}));
  assert.throws(()=>browserRuleTarget({tool:'unknown'}));
  assert.equal(mergeBrowserRule('untouched',false),'untouched');
  const pair=mergeBrowserRule(mergeBrowserRule('',true,'workbuddy'),true,'dsh');
  assert.match(mergeBrowserRule(pair,false,'dsh'),/WorkBuddy/);
});
