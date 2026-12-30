import { strToU8, zipSync } from 'fflate';
import { Menu } from 'electron';
import { captureExternalSelection } from './external-collect.mjs';
import { macTrayMenu, windowsTrayMenu } from './tray-menu.mjs';

/** Uses only synthetic content and the desktop smoke profile. */
export async function checkKnowledge(store, webContents, toolbarHost) {
  // This window stays hidden during installation. Drive editor timers and paint
  // at foreground speed so line-end controls and their measured positions settle.
  webContents.setBackgroundThrottling(false);
  const legacyTitle = '安装验证 · 旧笔记';
  const newTitle = '安装验证 · 随手记';
  const noteText = '展览使用东门入场。';
  const longNote = Array.from({length:80}, (_,index) => '展览筹备记录 ' + (index + 1)).join('\n\n');
  const key = 'quandeck.personal-knowledge.v1';
  const read = () => store.read(key, { notes: [], decisions: [] });
  async function wait(predicate, label) {
    for (let attempt = 0; attempt < 120; attempt++) {
      const result = await predicate();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error('笔记安装验证未完成：' + label);
  }
  const clickNavigation = name => webContents.executeJavaScript(`(() => {
    const label = ${JSON.stringify(name)};
    const drawer = document.querySelector('dialog.qr-desk-drawer[open]');
    if (drawer?.dataset.closing) return false;
    const button = [...document.querySelectorAll(drawer ? 'dialog.qr-desk-drawer[open] button' : 'nav[aria-label="主导航"] button')]
      .find(item => item.getClientRects().length && (item.getAttribute('aria-label') || item.textContent.trim()) === label);
    if (!button) {
      if (!drawer && label === '帮你想') document.querySelector('.qd-product-brand')?.click();
      return false;
    }
    button.click();
    return true;
  })()`);
  async function navigate(name) {
    if (!await clickNavigation(name)) return false;
    // The drawer commits its destination after the closing animation. A fast
    // save can finish earlier, while the previous editor is still visible.
    if (name === '帮你想') {
      await wait(() => webContents.executeJavaScript(`
        !document.querySelector('dialog.qr-desk-drawer[open]') &&
        !!document.querySelector('.qi-flow-directory')?.getClientRects().length
      `), '切换到帮你想并显示画布目录');
    }
    return true;
  }
  const click = (name, scope = 'main') => webContents.executeJavaScript(`(() => {
    const buttons = document.querySelectorAll(${JSON.stringify(scope + ' button')});
    const target = [...buttons].find(item => item.getClientRects().length && (item.getAttribute('aria-label') || item.textContent.trim()) === ${JSON.stringify(name)});
    if (!target || target.disabled) return false;
    target.click();
    return true;
  })()`);
  async function openLibrary(reason = '新建笔记') {
    let lastRequest = 0;
    await wait(async () => {
      const ready = await webContents.executeJavaScript(`[...document.querySelectorAll('.qr-library-page .qr-new-note')]
        .some(button => button.getClientRects().length && !button.closest('[inert]'))`);
      if (ready) return true;
      if (Date.now() - lastRequest >= 500) {
        lastRequest = Date.now();
        if (!await click('笔记库') && !await click('返回笔记库', '.qd-knowledge-page')) await navigate('帮你记');
      }
      return false;
    }, '进入笔记库 · ' + reason);
  }
  async function openNote(name) {
    await openLibrary(name);
    await wait(() => click(name, '.qr-library-page'), '从 Library 打开 ' + name);
  }
  const openCanvas = () => wait(() => click('打开画布：我的画布', '.qi-flow-directory'), '从目录打开现有画布');
  await webContents.executeJavaScript(`(async () => {
    const host = window.quandeckDesktop;
    const draftKey = 'quandeck.pending-capture.v1.home';
    const draft = JSON.stringify({text:'展览记录',intent:-1,clips:[]});
    const envelope = await host.sealDraft(draftKey,draft);
    if (!envelope.startsWith('qdv1:') || host.protectDraft('open',draftKey,envelope)!==draft)
      throw new Error('首页异步草稿无法用原保存格式恢复');
    const previous = await host.readKnowledge();
    const library = previous ? JSON.parse(previous) : { schema:1, notes:[], decisions:[] };
    library.notes.push({
      id:'smoke-note-old', title:${JSON.stringify(legacyTitle)}, body:${JSON.stringify(longNote)},
      revision:1, createdAt:'2020-01-01T00:00:00.000Z', updatedAt:'2020-01-01T00:00:00.000Z',
      archivedAt:'2020-01-02T00:00:00.000Z', attachments:[], expansions:[], history:[]
    });
    if (!await host.compareKnowledge(previous, JSON.stringify(library))) throw new Error('无法写入隔离笔记样例');
    if (await host.shareKnowledgeNote({title:'安装验证', text:'只验证分享入口'})) throw new Error('隔离检查不能打开系统分享');
  })()`);
  // An unsaved selection reaches the Agent boundary without a note record.
  const directSelection = await webContents.executeJavaScript(`(async () => {
    try {
      await window.quandeckDesktop.expandKnowledge({ requestId: crypto.randomUUID(), noteId: 'smoke-unsaved',
        selection: { quote: 'East entrance', offset: 0 }, question: '请翻译' });
    } catch (error) {
      return String(error).includes('请先在设置中连接 Agent');
    }
    return false;
  })()`);
  if (!directSelection) throw new Error('草稿选区未送达 Agent 连接入口');
  await wait(() => navigate('帮你记'), '打开帮你记');
  await openNote(legacyTitle);
  // The first-launch guide can finish opening during scripted navigation.
  // Dismiss only that guide in the fresh test profile before checking real hits.
  await wait(async () => {
    const welcome = 'dialog.qd-agent-welcome[open]';
    if (!await webContents.executeJavaScript(`!!document.querySelector('${welcome}')`)) return true;
    await click('关闭快速开始', welcome);
    return false;
  }, '关闭首次启动的 Agent 快速开始');
  // A hidden installer window can still be painting the first scrolled frame
  // when the DOM hit test succeeds. Measure on consecutive polls before the
  // native click. Do not focus the input in script or retry a missed click.
  let previousPoints;
  const measureControls = async () => {
    const points = await webContents.executeJavaScript(`(() => {
    const body = document.querySelector('[aria-label="笔记正文"]');
    const pane = body?.closest('.qr-reading-main');
    const title = document.querySelector('input[aria-label="笔记标题"]');
    const share = document.querySelector('button[aria-label="分享笔记"]');
    if (!pane || pane.scrollHeight <= pane.clientHeight * 2 || title?.value !== ${JSON.stringify(legacyTitle)} ||
        !share || share.disabled || share.textContent.trim() || !share.querySelector('svg')) return false;
    pane.scrollTop = pane.clientHeight;
    if (pane.scrollTop < pane.clientHeight / 2 || body.getBoundingClientRect().top >= pane.getBoundingClientRect().top) return false;
    function center(element) {
      const rect = element.getBoundingClientRect();
      const x = Math.round(rect.left + rect.width / 2), y = Math.round(rect.top + rect.height / 2);
      return rect.top >= 0 && rect.bottom <= innerHeight && element.contains(document.elementFromPoint(x,y)) && {x,y};
    }
    const titlePoint = center(title), sharePoint = center(share);
    return titlePoint && sharePoint && { titlePoint, sharePoint };
  })()`);
    const stable = points && JSON.stringify(points) === JSON.stringify(previousPoints);
    previousPoints = points;
    return stable && points;
  };
  // Wait for Chromium to acknowledge the physical hit test in the isolated
  // window. Never click a DOM node in place of a real coordinate-based event.
  const pressAt = async point => {
    const input=webContents.debugger;
    input.attach('1.3');
    try {
      await input.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
      for (const type of ['mousePressed','mouseReleased']) {
        await input.sendCommand('Input.dispatchMouseEvent',{type,...point,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1});
      }
    } finally {
      if(input.isAttached())input.detach();
    }
  };
  const controls = await wait(measureControls, '滚动长笔记后标题和分享图标仍可用');
  await pressAt(controls.titlePoint);
  await wait(() => webContents.executeJavaScript(`document.activeElement?.getAttribute('aria-label') === '笔记标题'`), '滚动后可点击笔记标题');
  // The isolated native bridge declines sharing. Capture the Web Share fallback
  // so the real button can run without opening a system menu or writing the clipboard.
  await webContents.executeJavaScript(`(() => {
    Object.defineProperty(navigator, 'canShare', { configurable:true, value:() => true });
    Object.defineProperty(navigator, 'share', { configurable:true, value:async data => { window.smokeSharedNote = data; } });
  })()`);
  try {
    const focused = await wait(measureControls, '标题获得焦点后分享图标仍可点击');
    await pressAt(focused.sharePoint);
    await wait(() => webContents.executeJavaScript(`window.smokeSharedNote?.title === ${JSON.stringify(legacyTitle)} &&
      window.smokeSharedNote.text.includes('展览筹备记录 80')`), '滚动后可点击分享并取得完整笔记');
  } finally {
    await webContents.executeJavaScript(`delete navigator.canShare; delete navigator.share; delete window.smokeSharedNote;`);
  }
  await webContents.executeJavaScript(`document.querySelector('button[aria-label="全屏阅读"]').click()`, true);
  await wait(() => webContents.executeJavaScript(`(() => {
    const page = document.fullscreenElement;
    if (!page?.matches('.qn-reader-page') || !page.textContent.includes('展览筹备记录 80')) return false;
    page.scrollTop = page.scrollHeight;
    return page.scrollTop > 0;
  })()`), '在真正的全屏中滚动到笔记末尾');
  await webContents.executeJavaScript(`document.querySelector('button[aria-label="退出全屏阅读"]').click()`, true);
  await wait(() => webContents.executeJavaScript(`!document.fullscreenElement && !document.querySelector('dialog.qn-reader-dialog[open]')`), '返回普通笔记');
  await wait(() => navigate('帮你记'), '返回 Library 新建笔记');
  await openLibrary();
  await wait(() => webContents.executeJavaScript(`(() => {
    const button = [...document.querySelectorAll('main button')].find(item => item.textContent.trim() === '新建' || item.textContent.trim() === '新建笔记');
    if (!button) return false;
    button.click();
    return true;
  })()`), '新建笔记');
  await wait(() => webContents.executeJavaScript(`(() => {
    const title = document.querySelector('input[aria-label="笔记标题"]');
    const body = document.querySelector('[contenteditable="true"][aria-label="笔记正文"]');
    if (!title || !body) return false;
    title.focus();
    document.execCommand('selectAll');
    document.execCommand('insertText', false, ${JSON.stringify(newTitle)});
    body.focus();
    document.execCommand('insertText', false, ${JSON.stringify(noteText)});
    return true;
  })()`), '填写笔记');
  const canvasReachesBottom = () => webContents.executeJavaScript(`(() => {
    const editor = document.querySelector('[contenteditable="true"][aria-label="笔记正文"]');
    if (!editor) return false;
    const bounds = editor.getBoundingClientRect();
    const bottom = document.elementFromPoint(bounds.left + bounds.width / 2, innerHeight - 2);
    return bounds.bottom >= innerHeight - 1 && editor.contains(bottom) && parseFloat(getComputedStyle(editor).paddingBlockEnd) >= 1000;
  })()`);
  await wait(canvasReachesBottom, '短笔记正文可直接点到窗口底部');
  const splitEditor = () => webContents.executeJavaScript(`(() => {
    const body = document.querySelector('.qds-format-pane [aria-label="笔记正文"]');
    const chat = document.querySelector('.qds-chat [aria-label="继续梳理"]');
    const bar = document.querySelector('.qds-format-pane .qd-writer-bar');
    const tools = document.querySelector('.qds-format-pane [aria-label="查看批注与任务"]');
    return !!body && !!chat?.getClientRects().length && !!tools && !bar?.inert &&
      !document.querySelector('.qds-format-pane .qr-note-when') &&
      chat.getBoundingClientRect().right < body.getBoundingClientRect().left && !chat.closest('[inert]') &&
      ['段落样式','一句话成卡','添加组件'].every(name=>
        document.querySelectorAll('.qds-format-pane button[aria-label="' + name + '"]').length===1) &&
      ['加粗','格式刷','项目符号','编号列表'].every(name =>
        bar?.querySelector('button[aria-label="' + name + '"]')?.getClientRects().length);
  })()`);
  await wait(splitEditor, '左侧可直接输入对话，右侧正文和格式工具可用');
  await wait(() => webContents.executeJavaScript(`(() => {
    const body=document.querySelector('[aria-label="笔记正文"]');
    body.focus();
    body.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',altKey:true,bubbles:true,cancelable:true}));
    if(!document.activeElement?.closest('.qd-writer-bar'))return false;
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    return document.activeElement===body && getComputedStyle(body).outlineStyle==='none';
  })()`), '键盘进入工具栏并返回正文，无黑色输入框');
  const workSelected = () => webContents.executeJavaScript(`(() => {
    const tabs = [...document.querySelectorAll('.qds-side-tabs [role="tab"]')];
    return tabs.map(tab => tab.textContent.trim()).join('|') === '批注与任务|对话' &&
      tabs[0].getAttribute('aria-selected') === 'true' && !!document.querySelector('.qds-inspector .qn-work')?.getClientRects().length &&
      !document.querySelector('.qds-chat :is(.qr-context-switch,.qn-work-tools,.qr-context-map)') &&
      !document.querySelector('.qds-thread')?.getClientRects().length;
  })()`);
  await wait(() => webContents.executeJavaScript(`(() => {
    const active = document.querySelector('.qds-side-tabs [role="tab"][aria-selected="true"]');
    return active?.textContent.trim()==='对话' && !!document.querySelector('.qds-thread')?.getClientRects().length &&
      !!document.querySelector('.qds-quick-tools [aria-label="本轮频道"]')?.getClientRects().length &&
      !document.querySelector('[aria-label^="写作工具"]');
  })()`), '新笔记默认显示对话和频道选择，不显示写作工具');
  await wait(() => click('批注与任务', '.qds-side-tabs'), '从对话切换到工作栏');
  await wait(workSelected, '批注与任务独立显示，移除地图和快捷栏');
  await wait(canvasReachesBottom, '短笔记正文可直接点到窗口底部');
  await wait(() => click('添加批注'), '从工作栏添加批注');
  await wait(() => webContents.executeJavaScript(`document.activeElement?.matches('.qn-work [aria-label="批注内容"]')`), '工作栏内直接写批注');
  await wait(workSelected, '批注仍在工作栏');
  await wait(canvasReachesBottom, '写批注时正文仍能点到底部');
  await webContents.executeJavaScript("document.execCommand('insertText',false,'核对入口')");
  await wait(() => click('对话', '.qds-side-tabs'), '保留未提交的批注');
  await wait(splitEditor, '对话和工具栏恢复');
  await wait(() => click('查看批注与任务'), '从正文页眉重新展开批注');
  await wait(() => webContents.executeJavaScript(`document.querySelector('.qds-inspector:not([hidden]) [aria-label="批注内容"]')?.value==='核对入口'`), '未提交的批注没有丢失');
  await wait(() => click('取消', '.qn-work-annotation'), '取消批注并保留原文');
  await wait(() => click('对话', '.qds-side-tabs'), '从批注回到原对话');
  await wait(splitEditor, '关闭工具后右侧正文和对话保持可用');
  const openNoteOptions = () => wait(() => click('更多', '.qds-header'), '打开笔记的更多菜单');
  await openNoteOptions();
  await wait(() => click('查看日历', '.qr-note-options'), '从更多菜单打开日历');
  await wait(() => webContents.executeJavaScript(`!!document.querySelector('dialog.is-calendar:modal .qn-note-days') &&
    !document.querySelector('.qr-reading-aside')`), '日历独立显示，侧栏抽屉已移除');
  await wait(() => click('关闭笔记日历', 'dialog.is-calendar'), '关闭日历');
  await wait(canvasReachesBottom, '关闭日历后正文仍可直接点到窗口底部');
  await webContents.executeJavaScript(`(() => {
    const editor = document.querySelector('[aria-label="笔记正文"]');
    editor.focus({preventScroll:true});
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    const text = walker.nextNode();
    const start = text.data.indexOf('东门');
    const range = document.createRange();
    range.setStart(text, start);
    range.setEnd(text, start + 2);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  })()`);
  await wait(() => webContents.executeJavaScript(`(() => {
    const ask = [...document.querySelectorAll('button')].find(button =>
      button.getAttribute('aria-label') === '就这段提问' || button.textContent.trim() === '就这段提问');
    if (!ask || !ask.getClientRects().length) return false;
    const line = window.getSelection().getRangeAt(0).getBoundingClientRect();
    const action = ask.getBoundingClientRect();
    if (Math.abs(action.top - line.bottom) > 72) return false;
    ask.click();
    return true;
  })()`), '提问按钮跟随所选文字');
  await wait(() => webContents.executeJavaScript(`document.activeElement?.matches('.qn-work [aria-label="就这段提问"] [aria-label="补充问题"]')`), '工作栏内追问选段');
  await wait(workSelected, '选段提问仍在工作栏');
  webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  await wait(() => webContents.executeJavaScript(`!document.querySelector('[aria-label="补充问题"]')`), '退出提问');
  const pasteScreenshot = (target='[contenteditable="true"][aria-label="笔记正文"]') => webContents.executeJavaScript(`(async () => {
    const editor = document.querySelector(${JSON.stringify(target)});
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    const context = canvas.getContext('2d');
    context.fillStyle = '#2260a0';
    context.fillRect(0, 0, 4, 4);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([blob], 'example.png', {type:'image/png'}));
    editor.dispatchEvent(new ClipboardEvent('paste', {clipboardData, bubbles:true, cancelable:true}));
  })()`);
  // Exercise both draft previews offline, without reading the system clipboard.
  const chatTarget='.qds-chat [aria-label="继续梳理"]';
  await pasteScreenshot(chatTarget);
  await webContents.executeJavaScript(`(() => {
    const data=new DataTransfer();
    const canvas=document.createElement('canvas');canvas.width=96;canvas.height=128;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#2260a0';ctx.fillRect(0,0,96,128);
    data.setData('text/plain','http://example.org/article');
    data.setData('text/html','<a href="http://example.org/article" title="离线资料"><img src="'+canvas.toDataURL()+'"></a>');
    document.querySelector(${JSON.stringify(chatTarget)}).dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  })()`);
  await wait(()=>webContents.executeJavaScript(`!!document.querySelector('.qds-chat .qn-paste-thumb img')?.naturalWidth &&
    document.querySelector('.qds-chat .qn-share[data-compact] img')?.naturalWidth===96`),'对话同时预览粘贴图片和链接，未发送');
  await webContents.executeJavaScript(`document.querySelectorAll('.qds-chat .qn-paste-remove').forEach(button=>button.click())`);
  await wait(()=>webContents.executeJavaScript(`!document.querySelector('.qds-chat .qn-paste-tray')`),'清除粘贴草稿');
  await webContents.executeJavaScript(`(() => {
    const editor = document.querySelector('[aria-label="笔记正文"]');
    editor.focus();
    window.getSelection().selectAllChildren(editor);
    window.getSelection().collapseToEnd();
  })()`);
  await pasteScreenshot();
  await wait(() => webContents.executeJavaScript(`!!document.querySelector('[contenteditable="true"][aria-label="笔记正文"] img')`), '正文显示截图');
  await wait(() => navigate('帮你想'), '切换到帮你想');
  const note = await wait(() => read().notes.find(row => row.title === newTitle && row.body.includes(noteText) && row.attachments.length === 1), '离开编辑器时保存');
  const [picture] = note.attachments;
  if (!note.body.includes(picture.id)) throw new Error('已保存的正文明细缺少图片引用');
  const bytes = await store.attachment('personal-knowledge', picture.id);
  if (bytes.length !== picture.size || bytes[0] !== 137) throw new Error('已保存截图内容与引用不一致');
  await wait(() => navigate('帮你记'), '回到笔记库验证保存后的界面');
  await openNote(newTitle);
  await wait(() => webContents.executeJavaScript(`(() => {
    const thumbnail = document.querySelector('button.qr-header-cover');
    return document.querySelector('[aria-label="笔记正文"] img') && thumbnail &&
      !document.querySelector('.qr-update-count, [data-reading-pin]') &&
      thumbnail.querySelector('img')?.src !== document.querySelector('[aria-label="笔记正文"] img').src;
  })()`), '首写和截图无更新标记，正文图片不会变成笔记图标');

  await wait(() => click('更换「' + newTitle + '」的封面'), '从标题图标打开封面选择');
  await wait(() => click('封面照片 1', 'dialog.qr-cover-dialog'), '选择第一张封面');
  await wait(() => click('保存', 'dialog.qr-cover-dialog'), '保存显式选择的封面');
  await wait(() => webContents.executeJavaScript(`(() => {
    const thumbnail = document.querySelector('.qr-header-cover img');
    return thumbnail?.naturalWidth > 0 && thumbnail.src === document.querySelector('.qr-cover-picture img')?.src;
  })()`), '标题图标与已选择的封面一致');
  const chosenCover = await webContents.executeJavaScript(`document.querySelector('.qr-header-cover img').src`);
  await webContents.executeJavaScript(`(() => {
    const editor = document.querySelector('[aria-label="笔记正文"]');
    editor.focus();
    getSelection().selectAllChildren(editor); getSelection().collapseToEnd();
  })()`);
  await pasteScreenshot();
  await wait(() => webContents.executeJavaScript(`document.querySelectorAll('[aria-label="笔记正文"] img[data-note-image]').length === 2 &&
    document.querySelector('.qr-header-cover img')?.src === ${JSON.stringify(chosenCover)}`), '选择封面后再次粘贴截图，标题图标仍是所选封面');

  await openNoteOptions();
  await wait(() => click('配置地点 · 未记录地点', '.qr-note-options'), '从更多菜单配置地点');
  await wait(() => webContents.executeJavaScript(`(() => {
    const input = document.querySelector('dialog[open] input[aria-label="搜索地点或地址"]');
    if (document.activeElement !== input || !input) return false;
    return document.execCommand('insertText', false, 'https://www.google.com/maps/search/?api=1&query=上海书城');
  })()`), '粘贴 Google Maps 地点链接');
  await wait(() => webContents.executeJavaScript(`(() => {
    const choice = [...document.querySelectorAll('[role="option"]')].find(row => row.querySelector('strong')?.textContent === '上海书城');
    if (!choice) return false;
    choice.click();
    return true;
  })()`), '选中 Google Maps 链接对应的地点');
  await wait(() => click('保存', 'dialog.qr-place-picker'), '保存地点');
  await wait(() => webContents.executeJavaScript(`(() => {
    const editor = document.querySelector('[aria-label="笔记正文"]');
    if (document.querySelector('dialog[open],.qds-chat .qr-context-map,.qr-note-options') || !editor?.querySelector('[data-itinerary-id]')) return false;
    editor.focus();
    const first = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT).nextNode();
    getSelection().collapse(first, first.length);
    return document.execCommand('insertText', false, '已准备入场。') && editor.textContent.includes('已准备入场。');
  })()`), '地点写入正文，菜单已收起，继续输入文字');
  await wait(() => click('查看批注与任务'), '切换到工作栏添加一条已保存的批注');
  await wait(() => click('添加批注'), '为带地点的笔记添加批注');
  await wait(() => webContents.executeJavaScript(`document.activeElement?.matches('.qn-work [aria-label="批注内容"]')`), '聚焦新增批注');
  await webContents.executeJavaScript("document.execCommand('insertText',false,'核对场馆开放时间')");
  await wait(() => click('保存批注', '.qn-work-annotation'), '将批注保存到当前笔记');
  await wait(() => webContents.executeJavaScript(`document.querySelector('.qn-work')?.textContent.includes('核对场馆开放时间') &&
    !document.querySelector('.qn-work-annotation')`), '工作栏显示新增批注');
  await wait(() => navigate('帮你记'), '离开已配置地点的笔记');
  await openNote(newTitle);
  await openNoteOptions();
  await wait(() => webContents.executeJavaScript(`(() => {
    const thumbnail = document.querySelector('.qr-header-cover img');
    return thumbnail?.naturalWidth > 0 && thumbnail.src === document.querySelector('.qr-cover-picture img')?.src &&
      document.querySelector('.qr-note-options .qr-note-place')?.textContent.includes('上海书城') &&
      document.querySelector('[aria-label="笔记正文"]')?.textContent.includes('已准备入场。') &&
      !document.querySelector('.qr-update-count');
  })()`), '重开后封面、地点和续写均保留，新增内容不计文案修改');
  await wait(workSelected, '重开有批注的笔记仍默认显示批注与任务');
  await wait(() => click('查看地点或路线 · 上海书城'), '主动打开地点详情');
  await wait(() => webContents.executeJavaScript(`!!document.querySelector('dialog[open] .qds-place-detail .qr-context-map') &&
    !document.querySelector('.qds-chat .qr-context-map')`), '地点详情单独展示，侧栏没有底图');
  await wait(() => click('关闭地点详情','dialog.qn-tool-modal'), '从地点详情返回笔记');
  await wait(workSelected, '查看地点不改变侧栏');

  await webContents.executeJavaScript(`(() => {
    const editor = document.querySelector('[aria-label="笔记正文"]');
    editor.focus();
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let text;
    while ((text = walker.nextNode()) && !text.data.includes('东门')) {}
    if (!text) throw Error('旧正文缺失');
    const range = document.createRange(), offset = text.data.indexOf('东门');
    range.setStart(text, offset); range.setEnd(text, offset + 1);
    const selection = getSelection();
    selection.removeAllRanges(); selection.addRange(range);
    document.execCommand('insertText', false, '西');
  })()`);
  await wait(() => navigate('帮你记'), '保存对旧文的修改');
  await openNote(newTitle);
  await wait(() => webContents.executeJavaScript(`(() => {
    const pin = document.querySelector('button[data-reading-pin]');
    if (!pin) return false;
    pin.click();
    return true;
  })()`), '由行内标记打开修改详情');
  await wait(() => webContents.executeJavaScript(`(() => {
    const row = document.querySelector('dialog:modal .qr-reading-updates');
    return row?.querySelector('.qr-update-before')?.textContent.includes('东') &&
      row?.querySelector('.qr-update-new')?.textContent.includes('西') &&
      !!document.querySelector('[data-reading-pin][aria-expanded="true"]');
  })()`), '重开修改旧字后，前后文与行内标记对应');
  await wait(() => click('关闭更新','dialog.qn-tool-modal'), '返回编辑页');
  await wait(() => navigate('帮你想'), '返回方法画布');
  const directCanvas = () => webContents.executeJavaScript(`(() => {
    const canvas = [...document.querySelectorAll('[aria-label="灵感逻辑"]')].find(element => element.getClientRects().length);
    const graph = document.querySelector('[aria-label="帮你想视图"]');
    return !!canvas && !graph;
  })()`);
  await openCanvas();
  await wait(directCanvas, '打开灵感逻辑');
  if (!read().notes.some(row => row.title === legacyTitle)) throw new Error('既有笔记未保留');
  for (const title of [legacyTitle,newTitle]) {
    await wait(() => click('新建灵感'), '新建灵感');
    await wait(() => webContents.executeJavaScript(`(() => {
      const input = document.querySelector('dialog input');
      if (!input) return false;
      input.focus(); document.execCommand('insertText',false,${JSON.stringify(title)}); return true;
    })()`),'输入灵感');
    await wait(() => click('加入画布','dialog'),'保存灵感');
    await wait(() => click('画布灵感「'+title+'」'),'显示灵感');
  }
  const cards = read().inspirationCanvas.nodes;
  const startId = cards.find(c => c.idea?.title === legacyTitle).noteId;
  const endId = cards.find(c => c.idea?.title === newTitle).noteId;
  await wait(() => click('从「' + legacyTitle + '」连出'), '选择起点');
  await wait(() => click('连入「' + newTitle + '」'), '连接到终点');
  await wait(() => read().inspirationCanvas?.links.some(link => link.from === startId && link.to === endId), '保存有向连线');
  await wait(() => click('反转方向'), '反转画布连线');
  await wait(() => read().inspirationCanvas?.links.some(link => link.from === endId && link.to === startId), '保存反向关系');
  await wait(() => navigate('帮你记'), '离开画布');
  await wait(() => navigate('帮你想'), '重新打开帮你想');
  await openCanvas();
  await wait(directCanvas, '重新打开方法画布');
  await wait(() => click(newTitle + ' → 接着 → ' + legacyTitle), '重新读取已保存的反向连线');
  await wait(() => click('存为模板'), '从当前画布新建模板');
  await wait(() => click('保存','dialog'), '保存方法模板');
  const savedMethod = await wait(() => read().methodTemplates?.find(t=>t.board.links.some(e=>e.from===endId && e.to===startId)), '模板保留有向连线');
  await wait(() => click('方法模板库'), '打开方法模板库');
  await wait(() => click('用模板新建', 'dialog'), '套用模板');
  await wait(() => {
    const lib=read();
    return lib.inspirationBoards?.active?.id!=='default' && lib.inspirationBoards?.others.some(b=>b.id==='default') &&
      lib.inspirationCanvas.links.some(e=>e.from===endId && e.to===startId) && lib.methodTemplates?.some(t=>t.id===savedMethod.id);
  }, '套用模板后两张独立画布同时保存在 SQLite');
  // Exercise the installed renderer, native clock parser and SQLite together.
  const todoText = '今天下午四点前核对场地';
  await wait(() => navigate('帮你记'), '打开笔记创建日程');
  await openLibrary();
  await wait(() => click('新建笔记', '.qr-library-page'), '创建日程测试笔记');
  await wait(() => webContents.executeJavaScript(`(() => {
    const body = document.querySelector('[aria-label="笔记正文"]');
    const title = document.querySelector('[aria-label="笔记标题"]');
    if (!body || !title || body.textContent.trim() || title.value) return false;
    title.focus();
    document.execCommand('insertText', false, '日程测试');
    body.focus();
    document.execCommand('insertText', false, ${JSON.stringify(todoText)});
    return true;
  })()`), '输入带时间的一行');
  await webContents.executeJavaScript(`(() => {
    const editor = document.querySelector('[aria-label="笔记正文"]');
    const text = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT).nextNode();
    if (text?.textContent !== ${JSON.stringify(todoText)}) throw Error('测试输入未到达编辑器');
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(text);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  })()`);
  await wait(() => click('to do · 设为待办 · 第 1 行'), '选中行并加入待办');
  const savedTodo = await wait(() => read().notes.find(row => row.title === '日程测试')?.todos?.find(todo => todo.text === todoText), '本地保存待办');
  const nativeTime = await webContents.executeJavaScript(`window.quandeckDesktop.resolveNoteTodoDue(${JSON.stringify(todoText)})`);
  if (savedTodo.dueAt !== nativeTime || new Date(nativeTime).getHours() !== 16) throw Error('本机解析的截止时间与笔记不一致');
  await wait(() => navigate('首页'), '打开今天的日程');
  await wait(() => click('展开任务管理'), '展开包含个人待办的完整看板');
  await wait(() => webContents.executeJavaScript(`(() => {
    const board = document.querySelector('[aria-label="任务管理"]');
    const card = [...(board?.querySelectorAll('button') ?? [])].find(b => b.getAttribute('aria-label') === '查看任务 ' + ${JSON.stringify(todoText)});
    if (!card) return false;
    card.click(); return true;
  })()`), '从首页看板打开这条待办的详情');
  await wait(() => webContents.executeJavaScript(`(() => {
    const detail = document.querySelector('dialog.qhb-dialog[open]');
    const source = [...(detail?.querySelectorAll('blockquote') ?? [])].find(row => row.textContent.includes(${JSON.stringify(todoText)}));
    if (!source?.querySelector('button') || !detail.querySelector('#home-board-detail-title')?.textContent.includes(${JSON.stringify(todoText)})) return false;
    document.querySelector('dialog[open] [aria-label="关闭任务详情"]').click(); return true;
  })()`), '任务详情显示真实来源并提供打开原笔记入口');
  const sourceId = read().notes.find(row => row.todos?.some(todo => todo.id === savedTodo.id)).id;
  const cardKey = JSON.stringify([sourceId, savedTodo.id]);
  const {savedTaskBriefInput} = await import('./workdeck-core.mjs');
  const evidence = savedTaskBriefInput(cardKey, undefined, read().notes);
  const unavailableBrief = await webContents.executeJavaScript(`window.quandeckDesktop.distillTaskBrief(${JSON.stringify(cardKey)}, undefined, ${JSON.stringify(evidence.revision)})
    .then(() => false, error => String(error).includes('连接 Agent 后可生成简报'))`);
  if (!unavailableBrief) throw Error('离线任务简报未报告真实的 Agent 配置状态');
  await wait(() => click('收起任务管理'), '回到首页的日程列表');
  const editedScheduleTitle = '核对展览集合时间';
  await wait(() => click('查看日程 ' + todoText, '.qh-schedule'), '点击整行打开日程详情');
  await wait(() => click('编辑日程「' + todoText + '」', 'dialog.qh-agenda-dialog[open]'), '从详情编辑日程');
  await wait(() => webContents.executeJavaScript(`(() => {
    const dialog = document.querySelector('dialog[aria-label="编辑日程"]');
    const input = dialog?.querySelector('input:not([type]), input[type="text"]');
    if (!input || input.value !== ${JSON.stringify(todoText)}) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(editedScheduleTitle)});
    input.dispatchEvent(new Event('input', {bubbles:true}));
    return true;
  })()`), '编辑已有日程标题');
  await wait(() => click('保存', 'dialog[aria-label="编辑日程"]'), '保存日程编辑');
  await wait(() => {
    const note = read().notes.find(row => row.id === sourceId);
    const todo = note?.todos?.find(row => row.id === savedTodo.id);
    return note?.body.includes(todoText) && todo && JSON.stringify(todo).includes(editedScheduleTitle);
  }, '保留原笔记文字及待办身份，持久化新的日程标题');
  await wait(() => webContents.executeJavaScript(`(() => {
    const panel = document.querySelector('dialog.qh-agenda-dialog[open]');
    if (!panel?.textContent.includes(${JSON.stringify(editedScheduleTitle)}) || !panel.textContent.includes('16:00')) return false;
    const box = panel.querySelector('input[type="checkbox"],[role="checkbox"]');
    if (!box) return false;
    box.click();
    return true;
  })()`), '在详情中勾选已更名的笔记日程');
  await wait(() => webContents.executeJavaScript(`(() => {
    const text = document.querySelector('dialog.qh-outcome-dialog[open] textarea');
    if (!text) return false;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(text, '原文中的展览资料已核对');
    text.dispatchEvent(new Event('input', {bubbles:true}));
    return true;
  })()`), '勾选后填写结果');
  if (read().notes.some(row => row.todos?.some(todo => todo.id === savedTodo.id && todo.completedAt)))
    throw Error('结果提交前，日程应仍待完成');
  await wait(() => click('保存并完成日程'), '保存日程结果');
  await wait(() => read().notes.some(row => row.todos?.some(todo =>
    todo.id === savedTodo.id && todo.completedAt && todo.outcome?.text === '原文中的展览资料已核对')), '结果与完成状态同步到笔记');
  await wait(() => click('关闭详情', 'dialog.qh-agenda-dialog[open]'), '关闭已完成的日程详情');
  await wait(() => navigate('帮你记'), '打开已完成待办所在笔记');
  await openNote('日程测试');
  await wait(() => webContents.executeJavaScript(`(() => {
    const time = document.querySelector('button.qd-note-time');
    if (!time) return false;
    time.click();
    return true;
  })()`), '显示待办操作');
  await wait(() => click('取消待办'), '还原成普通文字');
  await wait(() => read().notes.some(row => row.title === '日程测试' && row.body.includes(todoText) &&
    !row.todos?.some(todo => todo.id === savedTodo.id)), '取消后保留原文');
  const docName = '展览说明.docx';
  const excerpt = '原件中的集合地点';
  const pdf = await webContents.printToPDF({ pageRanges: '1' });
  const documentBytes = zipSync({ 'word/document.xml': strToU8(
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>' +
    excerpt + '</w:t></w:r></w:p></w:body></w:document>') });
  await wait(() => navigate('帮你记'), '打开笔记验证附件');
  await openLibrary('附件预览验证');
  await wait(() => click('新建笔记', '.qr-library-page'), '新建附件笔记');
  await wait(() => webContents.executeJavaScript(`(() => {
    const body = document.querySelector('[aria-label="笔记正文"]');
    const title = document.querySelector('[aria-label="笔记标题"]');
    if (!body || !title || title.value || body.textContent.trim()) return false;
    title.focus();
    document.execCommand('insertText', false, '附件预览验证');
    body.focus();
    document.execCommand('insertText', false, '场地资料');
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(${JSON.stringify(Array.from(documentBytes))})],
      ${JSON.stringify(docName)}, {type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}));
    const pdfBytes = Uint8Array.from(atob(${JSON.stringify(pdf.toString('base64'))}), char => char.charCodeAt(0));
    transfer.items.add(new File([pdfBytes], '场地图.pdf', {type:'application/pdf'}));
    const rect = body.getBoundingClientRect();
    body.dispatchEvent(new DragEvent('drop', {dataTransfer:transfer, bubbles:true,
      cancelable:true, clientX:rect.left+30, clientY:rect.top+12}));
    return true;
  })()`), '拖入 Word 文件');
  const hasInlinePreview = () => webContents.executeJavaScript(`[...document.querySelectorAll('[aria-label="笔记正文"] [data-note-file]')]
    .some(card => card.textContent.includes(${JSON.stringify(docName)}) && card.textContent.includes(${JSON.stringify(excerpt)}))`);
  await wait(hasInlinePreview, '从本机原件读取 Word 正文');
  const hasPdfPage = () => webContents.executeJavaScript(`(() => {
    const canvas = document.querySelector('[aria-label="笔记正文"] [data-note-file] canvas[aria-busy="false"]');
    return !!canvas && canvas.width > 0 && canvas.height > 0;
  })()`);
  await wait(hasPdfPage, '在桌面笔记中绘制 PDF 首页');
  await wait(() => navigate('首页'), '保存含附件的笔记');
  const attached = await wait(() => read().notes.find(row => row.title === '附件预览验证' &&
    row.attachments.some(file => file.name === docName && row.body.includes(file.id))), '保存正文中的附件位置');
  if (attached.body.includes(excerpt)) throw Error('预览文字混入了笔记正文');
  // Reopen from a fresh renderer to test that both previews are rebuilt
  // from persisted attachments rather than retained editor or PDF state.
  webContents.reload();
  await wait(() => webContents.executeJavaScript(`!!document.querySelector('[aria-label="日程"]')`),
    '附件保存后重新加载首页');
  await wait(() => navigate('帮你记'), '重新打开附件笔记');
  await openNote('附件预览验证');
  await wait(hasInlinePreview, '重开后仍可在正文中读取附件');
  await wait(hasPdfPage, '重开后恢复 PDF 预览');
  const workbookPath = process.env.QUANDECK_SMOKE_WORKBOOK;
  let transferredWorkbook;
  if (workbookPath) {
    const { basename } = await import('node:path');
    const { fingerprintFile } = await import('./storage-maintenance.mjs');
    const expected = fingerprintFile(workbookPath);
    if (expected.size < 100 * 1024 * 1024) throw Error('测试工作簿须超过 100 MB');
    const name = basename(workbookPath);
    await wait(() => navigate('帮你记'), '进入笔记列表');
    await openLibrary('大型工作簿验证');
    await wait(() => click('新建笔记', '.qr-library-page'), '新建大型 Excel 附件笔记');
    await wait(() => webContents.executeJavaScript(`(() => {
      const title = document.querySelector('[aria-label="笔记标题"]');
      if (!title || title.value) return false;
      title.focus();
      document.execCommand('insertText', false, '大型工作簿验证');
      const input = document.createElement('input');
      input.id = 'smoke-native-file'; input.type = 'file'; input.hidden = true;
      document.body.appendChild(input);
      return true;
    })()`), '新建工作簿测试草稿');
    // A browser-created File has a real file handle, exactly as a Finder drop does.
    const debug = webContents.debugger;
    const wasAttached = debug.isAttached();
    if (!wasAttached) debug.attach('1.3');
    try {
      const { root } = await debug.sendCommand('DOM.getDocument');
      const { nodeId } = await debug.sendCommand('DOM.querySelector', { nodeId:root.nodeId, selector:'#smoke-native-file' });
      await debug.sendCommand('DOM.setFileInputFiles', { nodeId, files:[workbookPath] });
      await webContents.executeJavaScript(`(() => {
        const input = document.querySelector('#smoke-native-file');
        const editor = document.querySelector('[aria-label="笔记正文"]');
        const data = new DataTransfer(); data.items.add(input.files[0]);
        editor.focus();
        const box = editor.getBoundingClientRect();
        editor.dispatchEvent(new DragEvent('drop', {dataTransfer:data, bubbles:true, cancelable:true,
          clientX:box.left+10, clientY:box.top+10}));
        input.remove();
      })()`);
    } finally {
      if (!wasAttached) debug.detach();
    }
    const hasWorkbookCard = () => webContents.executeJavaScript(`[...document.querySelectorAll('[aria-label="笔记正文"] [data-note-file]')].some(card =>
      card.textContent.includes(${JSON.stringify(name)}) && card.textContent.includes('用 Excel 打开') &&
      card.querySelector('button[aria-label^="下载 "]'))`);
    await wait(hasWorkbookCard, '大型 Excel 已写入，正文显示可下载的卡片');
    await wait(() => navigate('首页'), '保存工作簿笔记');
    const savedNote = await wait(() => read().notes.find(row => row.title === '大型工作簿验证' && row.attachments.some(file => file.name === name)),
      '工作簿附件元数据已保存到新笔记');
    const workbook = savedNote.attachments.find(file => file.name === name);
    if (workbook.size !== expected.size || workbook.sha256 !== expected.sha256) throw Error('工作簿原件校验不一致');
    const project = store.projectIds().find(id => store.hasLiveProject(id));
    if (!project) throw Error('未找到隔离测试项目');
    const copied = await webContents.executeJavaScript(`window.quandeckDesktop.copyCanvasFile(...${JSON.stringify([savedNote.id, workbook.id, project])})`);
    const fromDisk = await store.inspectAttachment(project,copied);
    if (copied.name !== name || copied.size !== expected.size || copied.sha256 !== expected.sha256 ||
      fromDisk.size !== expected.size || fromDisk.sha256 !== expected.sha256) throw Error('笔记到项目的工作簿副本与原件不一致');
    transferredWorkbook = { size:copied.size, sha256:fromDisk.sha256 };
    await wait(() => navigate('帮你记'), '重开工作簿笔记列表');
    await openNote('大型工作簿验证');
    await wait(hasWorkbookCard, '重新打开后显示原工作簿卡片');
  }
  // Keep the toolbar hidden. No live selection observer, system clipboard,
  // global shortcut or app permissions are involved in this installation test.
  await openLibrary('端外收藏');
  const externalTitle = '安装验证 · 端外摘录';
  const externalText = externalTitle+'\n\n区域\t名额\t备注\n一楼\t12\t';
  const chooser = 'dialog.qd-note-picker[open]';
  const toolbar = toolbarHost.create();
  const stop = toolbarHost.listen(()=>toolbar,async()=>{
    const selection = await captureExternalSelection(process.platform,
      async()=>({stdout:JSON.stringify(externalText)}),undefined,{helper:'synthetic-selection'});
    await toolbarHost.send(selection);
  });
  try {
    await toolbar.loadURL(toolbarHost.address);
    await wait(()=>toolbar.webContents.executeJavaScript(`(() => {
      const button=document.querySelector('.qd-external-selection-toolbar button');
      if (button?.textContent.trim()!=='收藏到笔记') return false;
      button.click();
      return true;
    })()`),'从独立浮窗触发收藏');
    await wait(()=>webContents.executeJavaScript(`document.querySelector('${chooser} .qd-note-picker-preview p')?.textContent===${JSON.stringify(externalText)}`),'选段经主进程送达');
  } finally {
    stop();
    if (!toolbar.isDestroyed()) toolbar.destroy();
  }
  const menu = process.platform==='darwin' ? macTrayMenu : windowsTrayMenu;
  const tray = Menu.buildFromTemplate(menu([],{
    collectClipboard:()=>toolbarHost.fromClipboard({
      readText:async()=>'',
      read:async()=>[{types:['image/png'],getType:async()=>new Blob([bytes],{type:'image/png'})}],
    }),
  }).items);
  await tray.items.find(item=>item.label==='收藏剪贴板').click();
  await wait(()=>webContents.executeJavaScript(`document.querySelector('${chooser}')?.textContent.includes('还有 1 条待确认')`),'托盘图片排在选段后');
  await wait(()=>click('新建笔记',chooser),'从选段新建笔记');
  await wait(()=>webContents.executeJavaScript(`!!document.querySelector('dialog.qd-note-picker[open] img')?.naturalWidth`),'下一份图片预览');
  await wait(()=>click(externalTitle,chooser),'将图片追加到同一篇笔记');
  const collected = await wait(()=>read().notes.find(n=>n.title===externalTitle&&n.attachments.length===1),'收藏图片写入附件');
  const image = collected.attachments[0];
  if (!image.inline || !collected.body.includes('(attachment:'+image.id+')') ||
      !Buffer.from(await store.attachment('personal-knowledge',image.id)).equals(Buffer.from(bytes)) ||
      !collected.deferStoryAnalysis || collected.studio?.work?.bodyRevision!==collected.revision ||
      collected.expansions.length || collected.studio.turns.length || collected.todos?.length)
    throw Error('端外摘录、图片、正文版本或对话状态异常');
  await wait(()=>webContents.executeJavaScript(`!document.querySelector('dialog.qd-note-picker[open]') &&
    !!document.querySelector('.qd-writer-content img')?.naturalWidth`),'正文读取已收藏的图片');
  await openNote(externalTitle);
  await wait(()=>webContents.executeJavaScript(`[...document.querySelectorAll('.qdw-root tr')].some(row=>
    [...row.cells].map(cell=>cell.textContent.trim()).join('|')==='一楼|12|') &&
    [...document.querySelectorAll('.qdw-root img')].some(img=>img.naturalWidth===4)`),'重开工作笔记核对表格及图片原件');
  return { ok:true, externalCollection:true, ...(workbookPath && {nativeLargeWorkbookDrop:true, noteToProjectWorkbook:transferredWorkbook}),
    noteCalendarModal:true, unifiedNoteWork:true, canvasFillsEditor:true, editExistingTextOnly:true, headerPlaceSaved:true, headerCoverSaved:true, screenshotKeepsCover:true,
    directSelection, fullscreenReading:true, removeTodo:true, noteInlineDocument:true, noteInlinePdf:true, noteTodoSchedule:true, scheduleTitleEdit:true, taskSourceFromBoard:true, offlineTaskBrief:true, inspirationCanvas:true, methodTemplateReuse:true, opensCanvasFromDirectory:true, inlineImage:true, flushOnNavigate:true, wholeLibrary:true, selectionQuestionAtText:true, stickyNoteHeader:true, iconOnlyShare:true };
}
