import {conversation} from './fixtures/existing-conversation.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const {_electron:electron}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const profile=await mkdtemp(join(await realpath(tmpdir()),'quandeck-chat-test-'));
const executablePath=process.env.QUANDECK_TEST_APP;
const launch=async()=>{
  const app=await electron.launch({executablePath,env:{...process.env,QUANDECK_TEST_DATA:profile},timeout:22000});
  try{
    assert.equal(await app.evaluate(({app})=>app.getPath('userData')),profile);
    const page=await app.firstWindow({timeout:20000});
    await page.waitForURL('quandeck://app/**',{timeout:10000});
    console.log('Isolated profile, version',await app.evaluate(({app})=>app.getVersion()));
    page.setDefaultTimeout(9000);
    return {app,page};
  }catch(e){await app.close();throw e}
};
async function exercise(again){
  const {app,page}=await launch();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const {chat,field:composer,open}=conversation(page);
  const last=chat.locator('article.answer').last();
  const other=page.locator('dialog[open]').last();
  const click=(name,root=page)=>root.getByRole('button',{name,exact:true}).first().click();
  const say=async(text,expected)=>{
    const count=await chat.locator('article.answer').count();
    await composer.fill(text);
    await composer.press('Enter');
    const row=chat.locator('article.answer').nth(count);
    // React can mount the tools for one frame before the original typewriter starts.
    await row.filter({hasText:expected}).locator('.workActions').waitFor();
    assert.match(await row.innerText(),expected,text+' / '+await row.innerText());
  };
  try{
    await page.locator('.qds-start.compact textarea').first().waitFor();
    assert.equal(await page.locator('.qds-start .qchat-inline,.qd-chat-open').count(),0);
    assert.equal(await page.getByRole('button',{name:'Chat',exact:true}).count(),0);
    const ready=await page.evaluate(async()=>{
      const h=window.quandeckDesktop;
      return [typeof h.askWorkspaceChat,typeof h.readWorkspaceFile,typeof h.comparePreference,
        JSON.parse((await h.readKnowledge())||'{"notes":[]}').notes.length];
    });
    assert.deepEqual(ready,['function','function','function',again?2:0]);
    await open(!again);
    if(!again){
      await say('上周的工作总结',/没有可用于工作总结/);
      await say('把显示名称改为野花，同时关闭桌面提醒',/确认后/);
      await click('确认修改',other);
      await other.waitFor({state:'hidden'});
      await say('新建笔记《样品记录》，内容是铝合金样品已交付。',/新建笔记/);
      await click('确认保存',other);
      await other.waitFor({state:'hidden'});
      const file=await page.evaluate(async()=>{
        const h=window.quandeckDesktop,raw=await h.readKnowledge(),library=JSON.parse(raw),note=library.notes.find(n=>n.title==='样品记录');
        const file=await h.saveAttachment('personal-knowledge',{name:'样品验收.md',type:'text/markdown',
          bytes:new TextEncoder().encode('门把手样品验收编号是 WX-681。').buffer});
        let blocked=false;
        try{await h.readWorkspaceFile({noteId:note.id,fileId:file.id,term:''})}catch{blocked=true}
        note.attachments.push(file);
        if(!await h.compareKnowledge(raw,JSON.stringify(library)))throw Error('concurrent write');
        const text=(await h.readWorkspaceFile({noteId:note.id,fileId:file.id,term:'样品'})).text;
        return {blocked,text};
      });
      assert.equal(file.blocked,true);
      assert.match(file.text,/WX-681/);
      await say('帮我根据过往的铝合金资料做新工作参考',/未连接默认 Agent/);
      await say('仅本机，根据过往的铝合金资料做新工作参考',/铝合金/);
      assert.doesNotMatch(await last.innerText(),/未连接默认 Agent/);
    }
    await say('查看我的个人资料和桌面提醒',/野花/);
    assert.match(await last.innerText(),/桌面提醒 关闭/);
    await say('搜索「铝合金」',/样品已交付/);
    await say('查看我的附件',/WX-681/);
    await say('请在附件里查找「WX-681」',/门把手样品验收编号/);
    await say('请在附件里查找「ZX-099」',/没有找到匹配的附件/);
    await say('查看地图密钥是否配置',/Google 地图/);
    await say('地图密钥是TEST_ONLY_NOT_A_REAL_KEY',/凭据/);
    assert.doesNotMatch(await chat.innerText(),/TEST_ONLY_NOT_A_REAL_KEY/);
    assert.deepEqual(errors,[]);
    console.log(again?'PASS restart and receipt source re-read':'PASS empty, native CAS, file ownership, real extraction, disconnected Agent, local-only mode, redaction');
  }catch(error){
    console.error('Renderer errors',errors);
    if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:join(process.env.QUANDECK_UI_OUTPUT,'desktop-failure.png')});
    throw error;
  }finally{await app.close()}
}
await exercise(false);
await exercise(true);
