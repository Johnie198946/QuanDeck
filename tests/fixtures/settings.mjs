import assert from 'node:assert/strict';
import {join} from 'node:path';

export const sections = ['个人资料','Agent 管理','工具库','工具授权','本地知识库','地图服务','提醒','数据管理'];

export function settingsUI(page, output) {
  const button = (name, scope=page) => scope.getByRole('button',{name,exact:typeof name==='string'});
  const launch = button('设置').first();
  const dialog = page.getByRole('dialog',{name:'我的设置',exact:true});
  const panel = dialog.getByRole('tabpanel');
  const tab = name => dialog.getByRole('tab',{name,exact:true});
  const click = (name,scope=panel) => button(name,scope).click();
  const shown = (pattern,scope=panel) => scope.getByText(pattern).first().waitFor();
  const toggle = name => panel.getByRole('switch',{name,exact:true});
  const press = key => page.keyboard.press(key);
  const snapshot = name => dialog.screenshot({path:join(output,'settings-'+name+'.png'),animations:'disabled'});
  async function open(name) {
    await launch.click();
    await click(name,page.locator('#qd-account-menu'));
    await dialog.waitFor();
    assert.deepEqual(await dialog.getByRole('tab').allTextContents(),sections);
    assert.equal(await tab(name).getAttribute('aria-selected'),'true');
    assert.equal(await panel.count(),1);
  }
  async function switchTo(name) {
    await tab(name).click();
    await dialog.getByRole('tabpanel',{name,exact:true}).waitFor();
  }
  async function close() {
    await press('Escape');
    await dialog.waitFor({state:'hidden'});
    const entry=await launch.isVisible()?launch:button('展开导航');
    assert(await entry.evaluate(node=>node===document.activeElement),'return focus to a visible settings entry');
  }
  async function fits(label) {
    await panel.waitFor();
    // Chromium can update innerWidth before its top-layer dialog has been recentered.
    await dialog.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const defects = await dialog.evaluate(el=>[el,...el.querySelectorAll('[role=tablist],[role=tabpanel]:not([hidden]),.qd-setting-row,.qd-settings-body')].filter(node=>
      node.clientWidth && node.scrollWidth>node.clientWidth+1).map(node=>[node.className,node.scrollWidth,node.clientWidth]));
    assert.deepEqual(defects,[],label);
    const bounds=await dialog.evaluate(el=>{
      const {left,top,right,bottom}=el.getBoundingClientRect();
      return {left,top,right,bottom,width:innerWidth,height:innerHeight};
    });
    assert(bounds.left>=-1&&bounds.top>=-1&&bounds.right<=bounds.width+1&&bounds.bottom<=bounds.height+1,
      label+' '+JSON.stringify(bounds));
  }
  return {button,launch,dialog,panel,tab,click,shown,toggle,press,snapshot,open,switchTo,close,fits};
}
