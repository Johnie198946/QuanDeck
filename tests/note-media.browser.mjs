import assert from 'node:assert/strict';

const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({channel:'chrome',headless:true});
try {
  const page = await browser.newPage({viewport:{width:1200,height:850}});
  const errors = [];
  page.on('pageerror', error=>errors.push(error.message));
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4381');
  const nav = page.getByRole('navigation',{name:'主导航'});
  await nav.waitFor();
  await page.evaluate(async()=>{
    const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {saveOutputFile}=await import('/src/data/outputFiles.ts');
    const {noteTaskKey}=await import('/src/data/noteTaskSource.ts');
    if(window.quandeckDesktop)throw Error('Synthetic browser only.');
    const repo=new LocalWorkdeckDataSource();
    const noteId='test-media';
    const quote='列表中的普通正文';
    const project=(await repo.createProject({name:'媒体验证项目'})).projectId;
    const registered=await repo.createTaskWithAttachments(quote,[],project,{
      title:'媒体测试',key:noteTaskKey(noteId,2,quote),noteSource:{noteId,lineIndex:2}
    });
    const at=new Date().toISOString();
    repo.mutateRuntimeProject(project,snapshot=>{
      snapshot.noteWorkChanges=[{id:'synthetic-notice',title:'执行回执测试消息',detail:'验证独立标签',taskId:registered.taskId,relatedTaskIds:[],noteIds:[noteId],at}];
    });
    const canvas=document.createElement('canvas');
    canvas.width=40;canvas.height=30;
    canvas.getContext('2d').fillRect(0,0,40,30);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve));
    const files=[];
    for(let i=1;i<=20;i++)files.push(await saveOutputFile('personal-knowledge',new File([blob],'样例 '+i+'.png',{type:'image/png'})));
    const links=files.map(f=>'['+f.name+'](attachment:'+f.id+')');
    await mutateKnowledge(lib=>lib.notes.push({id:noteId,title:'媒体测试',revision:2,createdAt:at,updatedAt:at,
      body:['## 原情况梳理','- '+quote,links.slice(0,4).join(' '),'另一组图片',links.slice(4,6).join(' '),'第三组图片',links.slice(6).join(' ')].join('\n\n'),
      attachments:files,expansions:[],history:[],changes:[{field:'正文',before:'删除旧字',after:'列表中的普通正文',offset:14,at}]}));
  });
  await page.reload();
  await nav.getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:'媒体测试',exact:true}).click();
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  const select=async locator=>locator.evaluate(node=>{
    node.closest('[contenteditable=true]').focus();
    const range=document.createRange();range.selectNodeContents(node);
    getSelection().removeAllRanges();getSelection().addRange(range);
  });
  const style=page.getByRole('toolbar',{name:'笔记格式'}).getByRole('button',{name:'段落样式'});
  await select(editor.locator('h2'));
  await style.filter({hasText:'H2'}).waitFor();
  await select(editor.locator('li').first());
  await style.filter({hasText:'正文'}).waitFor();
  await editor.evaluate(node=>getSelection().collapse(node,0));
  await page.locator('.qds-header').getByRole('button',{name:'更多',exact:true}).click();
  const trigger=page.locator('.qr-reply-trigger');
  await trigger.click();
  const inbox=page.locator('.qr-reply-inbox');
  await inbox.getByRole('button',{name:/全部记录/}).click();
  const messages=page.locator('.qr-message-list');
  await messages.getByText('执行回执测试消息',{exact:true}).first().waitFor();
  assert.equal(await messages.getByText('删除旧字',{exact:true}).count(),0);
  await page.keyboard.press('Escape');
  await messages.waitFor({state:'hidden'});
  await page.getByRole('tab',{name:'批注与任务'}).click();
  const work=page.getByRole('tabpanel').filter({hasText:'列表中的普通正文'}).first();
  await work.getByText('列表中的普通正文',{exact:true}).first().waitFor();
  assert.equal(await work.getByText('执行回执测试消息',{exact:true}).count(),0);
  assert.equal(await editor.getByText('删除旧字',{exact:true}).count(),0);
  await editor.locator('[data-note-picture-grid="4"]').waitFor();
  await editor.locator('[data-note-picture-grid="2"]').waitFor();
  const sidebar=page.getByRole('dialog',{name:'图片',exact:true});
  await editor.getByRole('button',{name:'放大图片，样例 2.png',exact:true}).click();
  await sidebar.getByRole('button',{name:'收起图片，样例 2.png',exact:true}).waitFor();
  await sidebar.getByRole('button',{name:'收起图片，样例 2.png',exact:true}).press('ArrowRight');
  await sidebar.getByRole('button',{name:'收起图片，样例 3.png',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await sidebar.getByRole('button',{name:'放大图片，样例 3.png',exact:true}).waitFor();
  assert.equal(await sidebar.locator('.qr-picture-group [data-picture-id]').count(),20);
  await page.keyboard.press('Escape');
  await sidebar.waitFor({state:'hidden'});
  assert.deepEqual(await editor.locator('[data-note-picture-grid]').evaluateAll(nodes=>nodes.map(n=>n.dataset.notePictureGrid)),['4','2','14']);
  await editor.getByText('另一组图片',{exact:true}).evaluate(p=>{
    p.closest('[contenteditable=true]').focus();
    getSelection().collapse(p.firstChild,p.firstChild.textContent.length);
  });
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/Fo0AAAAASUVORK5CYII=','base64');
  await page.locator('input[aria-label="选择图片"]').setInputFiles(Array.from({length:3},(_,i)=>({
    name:'新插入 '+i+'.png',mimeType:'image/png',buffer:png,
  })));
  await editor.locator('[data-note-picture-grid="3"]').waitFor({timeout:3500}).catch(async error=>{
    console.error(await editor.evaluate(el=>Array.from(el.children).map(n=>[n.nodeName,n.getAttribute('data-note-picture-grid'),n.querySelectorAll('img').length,n.querySelectorAll('[data-note-file]').length])));
    throw error;
  });
  assert.equal(await editor.locator('[data-note-picture-grid="3"] img').count(),3);
  const firstGridReady = () => page.waitForFunction(() => Array.from(document.querySelectorAll('.qd-writer-content [data-note-picture-grid="4"] [data-note-file] img')).slice(0,4)
    .filter(image => image.complete && image.naturalWidth > 0).length === 4);
  await firstGridReady();
  await editor.getByText('另一组图片',{exact:true}).evaluate(p=>{
    p.closest('[contenteditable=true]').focus();
    getSelection().collapse(p.firstChild,p.firstChild.textContent.length);
  });
  await page.keyboard.type(' editor preview check');
  await firstGridReady();
  assert.ok(await editor.evaluate(node=>parseFloat(getComputedStyle(node).paddingBlockEnd) >= 1120));
  const drop = await page.evaluateHandle(image=>{
    const data = new DataTransfer();
    for (let i = 0; i < 4; i++) data.items.add(new File([Uint8Array.from(image)],'拖入 '+i+'.png',{type:'image/png'}));
    return data;
  },[...png]);
  const box = await editor.boundingBox();
  const sheet = page.locator('.qd-writer-sheet');
  await sheet.dispatchEvent('drop',{dataTransfer:drop,clientX:box.x+10, clientY:box.y+box.height+20});
  await editor.locator('[data-note-picture-grid="4"]').last().waitFor({timeout:4500});
  await page.getByText('已保存 4 个文件。',{exact:true}).waitFor();
  await editor.getByRole('button',{name:'放大图片，拖入 3.png',exact:true}).waitFor({timeout:5500}).catch(async error=>{
    console.error(await editor.evaluate(root=>Array.from(root.children).map(e=>[e.tagName,e.dataset.notePictureGrid,e.textContent.slice(0,50),Array.from(e.querySelectorAll('img')).map(i=>i.alt)])));
    throw error;
  });
  await editor.evaluate((node,bytes)=>{
    node.focus();
    getSelection().collapse(node.lastElementChild,0);
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(bytes)],'粘贴.png',{type:'image/png'}));
    node.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  },[...png]);
  await editor.getByRole('button',{name:'放大图片，粘贴.png',exact:true}).waitFor();
  await editor.evaluate(node=>{
    node.focus();
    getSelection().collapse(node.lastElementChild,0);
  });
  await page.keyboard.type('tail caret check');
  await editor.getByText('tail caret check').waitFor();
  assert.match(await editor.innerText(),/tail caret check\s*$/u);
  assert.deepEqual(errors,[]);
  console.log('PASS · Heading to body selection, task messages separated, grouped legacy pictures, zoom and keyboard navigation.');
}finally{await browser.close();}
