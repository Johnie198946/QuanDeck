import './custom-dropdowns.css';
import { menuSpace, menuSide, menuOffset } from './menuPosition';

type Mode='native'|'controlled'|'details'|'suggest';
type MenuSpec={panel:string;anchor:string;scope?:string;mode:Mode;label?:string;plain?:boolean};
const menus:MenuSpec[]=[
  {panel:'.qn-insert-popup',anchor:'.qn-insert-button',mode:'native',plain:true},
  {panel:'.qd-todo-options',anchor:'.qd-note-time',mode:'native',plain:true},
  {panel:'.qd-board-menu > div',anchor:'.qd-board-menu > button',mode:'controlled',plain:true,label:'画布设置'},
  {panel:'.qp-project-menu',anchor:'[aria-label="更多项目操作"]',mode:'controlled',plain:true,label:'项目操作'},
  {panel:'.qp-task-options',scope:'.qp-task',anchor:'[aria-label="更多任务操作"]',mode:'controlled',plain:true,label:'任务操作'},
  {panel:'.qm-submit-options',anchor:'.qm-submit > button',mode:'controlled',plain:true},
  {panel:'.qd-intake-modes',anchor:'button[aria-expanded]',mode:'controlled'},
  {panel:'.qd-project-picker-menu',anchor:'.qd-project-trigger',mode:'controlled'},
  {panel:'.qi-menu-panel',anchor:'summary',mode:'details',label:'项目菜单'},
  {panel:'.qcl-menu-body',anchor:'summary',mode:'details',label:'资料类型与收藏设置'},
  {panel:'.qd-note-other-tasks > ul',anchor:'summary',mode:'details',label:'其他关联任务'},
  {panel:'.qr-focus-tools > div',anchor:'summary',mode:'details',plain:true,label:'成果操作'},
  {panel:'.qps-task-options-panel',anchor:'summary',mode:'details',label:'任务操作'},
  {panel:'.qd-runtime-menu > div',anchor:'summary',mode:'details',plain:true,label:'会话选项'},
  {panel:'.qd-monitor-reminder-options > div',anchor:'summary',mode:'details',plain:true,label:'提醒选项'},
  {panel:'.qr-workspace-menu-body',anchor:'summary',mode:'details',label:'项目更多操作'},
  {panel:'.qd-method-options[role=listbox]',anchor:'#qd-method-search',mode:'suggest'},
];
const panels=menus.map(s=>s.panel).join(',');
const anchorSelector=[...new Set(menus.map(s=>s.anchor))].join(',');
const controls='button:not(:disabled):not([aria-disabled=true]),summary,a[href],select:not(:disabled),input:not(:disabled),textarea:not(:disabled),[tabindex="0"]';
type Entry={panel:HTMLElement;anchor:HTMLElement;spec:MenuSpec;details:HTMLDetailsElement|null;resize:ResizeObserver;cleanup:()=>void};
let sequence=0, installed=false;

function triggerFor(panel:HTMLElement,spec:MenuSpec):HTMLElement|null {
  const scope=spec.scope?panel.closest(spec.scope):panel.parentElement;
  return scope?.querySelector<HTMLElement>(spec.anchor)??null;
}
function rows(panel:HTMLElement):HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(controls)).filter(el=>el.getClientRects().length>0 && !el.closest('[inert]'));
}

function place({panel,anchor,spec}:Entry) {
  const space=menuSpace(anchor), width=Math.max(1,space.right-space.left);
  panel.style.setProperty('--qr-open-width',width+'px');
  if(spec.mode==='suggest')panel.style.setProperty('--qr-field-width',Math.min(width,space.rect.width)+'px');
  const side=menuSide(space,Math.min(390,panel.scrollHeight+2));
  panel.style.setProperty('--qr-open-height',Math.max(1,Math.min(390,space[side]))+'px');
  const offset=menuOffset(space,panel.offsetWidth,panel.offsetHeight,side);
  panel.style.setProperty('--qr-open-x',offset.left+'px');panel.style.setProperty('--qr-open-y',offset.top+'px');
  panel.dataset.qrMenuSide=side;
}

export function installCustomDropdowns() {
  if(installed || document.documentElement.dataset.workbench !== 'desktop')return;
  installed=true;
  const nativeSelectOpen=(panel:HTMLElement)=>CSS.supports('selector(select:open)') && !!panel.querySelector('select:open');
  const entries=new Map<HTMLElement,Entry>();
  let placement=0, pendingKey:{trigger:HTMLElement;end:boolean}|undefined;
  const measurableSelect='select:not([multiple]):is(:not([size]),[size="1"])';
  const canMeasureSelect=CSS.supports('appearance','base-select') && CSS.supports('selector(select:open)');
  function fitNative(target:EventTarget|null){
    if(!canMeasureSelect || !(target instanceof Element))return;
    const select=target.closest<HTMLElement>(measurableSelect);
    if(!select)return;
    const space=menuSpace(select);
    select.style.setProperty('--qr-picker-room',Math.max(1,space.above,space.below)+'px');
    if(select.closest('.qd-task-agent')){
      // Only the entry motion needs a hinge. Actual placement stays native.
      const rows=select.querySelectorAll('option:not([hidden])').length;
      const height=rows*(matchMedia('(pointer:coarse)').matches?40:32)+12;
      select.style.setProperty('--qd-agent-edge',menuSide(space,Math.min(355,height))==='above'?'bottom':'top');
    }
  }
  function position(){
    if(!placement)placement=requestAnimationFrame(()=>{placement=0;for(const item of entries.values())place(item);if(canMeasureSelect)fitNative(document.querySelector('select:open'));});
  }
  function release(panel:HTMLElement) {
    const entry=entries.get(panel);if(!entry)return;
    entries.delete(panel);entry.resize.disconnect();entry.cleanup();
    if(entry.spec.mode!=='native' && panel.matches(':popover-open'))panel.hidePopover();
    delete panel.dataset.qrMenu;delete panel.dataset.qrMenuSide;
  }
  function sync(panel:HTMLElement) {
    const spec=menus.find(s=>panel.matches(s.panel));if(!spec)return;
    const anchor=triggerFor(panel,spec), details=spec.mode==='details'?panel.closest('details'):null;
    if(!anchor || !anchor.getClientRects().length || (spec.mode==='native' && !panel.matches(':popover-open')) || (spec.mode==='details' && !details?.open)){
      release(panel);return;
    }
    if(entries.has(panel)){position();return;}
    if(spec.mode!=='native') {
      panel.popover='manual';
      try{panel.showPopover();}catch{return;}
    }
    panel.dataset.qrMenu=spec.plain?'plain':'mixed';
    if(!panel.id)panel.id='qr-action-menu-'+(++sequence);
    const previous=anchor.getAttribute('aria-controls');
    anchor.setAttribute('aria-controls',panel.id);
    if(!panel.hasAttribute('role') && panel.tagName!=='UL')panel.setAttribute('role','group');
    if(spec.label && !panel.hasAttribute('aria-label'))panel.setAttribute('aria-label',spec.label);
    const resize=new ResizeObserver(position);
    const entry={spec,panel,anchor,details,resize,cleanup:()=>{
      if(anchor.getAttribute('aria-controls')===panel.id){if(previous)anchor.setAttribute('aria-controls',previous);else anchor.removeAttribute('aria-controls');}
    }};
    entries.set(panel,entry);resize.observe(panel);resize.observe(anchor);place(entry);
    if(pendingKey?.trigger===anchor) {
      const end=pendingKey.end;pendingKey=undefined;
      requestAnimationFrame(()=>{const items=rows(panel);(end?items.at(-1):items[0])?.focus({preventScroll:true});});
    }
  }
  function close(entry:Entry,restore:boolean) {
    const {spec,panel,anchor,details}=entry;
    if(spec.mode==='native'){if(panel.matches(':popover-open'))panel.hidePopover();}
    else if(details)details.open=false;
    else if(spec.mode==='suggest')anchor.dispatchEvent(new Event('qr-dismiss-suggestions'));
    else if(anchor.isConnected)anchor.click();
    if(restore && anchor.isConnected)anchor.focus({preventScroll:true});
  }
  function owned(target:Element,entry:Entry){
    return entry.panel.contains(target)||entry.anchor.contains(target)||
      !!(target.closest('dialog:modal') && target.closest('dialog:modal')!==entry.anchor.closest('dialog:modal'));
  }
  const outside=(event:Event)=>{
    const target=event.target;if(!(target instanceof Element))return;
    for(const entry of [...entries.values()]){
      if(owned(target,entry) || nativeSelectOpen(entry.panel))continue;
      // On Tab, a newly opened dialog or another active menu owns its own focus.
      if(event.type==='focusin' && (target===document.body || entry.spec.mode==='suggest'))continue;
      close(entry,false);
    }
  };
  const keydown=(event:KeyboardEvent)=>{
    const target=event.target;
    if(!(target instanceof HTMLElement) || event.isComposing || event.keyCode===229 || event.defaultPrevented)return;
    const entry=[...entries.values()].find(item=>item.panel.contains(target)||item.anchor.contains(target));
    if(target.closest('select')){
      if(entry && event.key==='Escape'){
        // Let the browser dismiss its own picker first, without also closing a parent details/dialog.
        event.stopPropagation();
        if(!nativeSelectOpen(entry.panel)){event.preventDefault();close(entry,true);}
      }
      return;
    }
    if(target.closest('input,textarea,[contenteditable=true],.qn-table-grid'))return;
    if(!entry) {
      if(!['ArrowDown','ArrowUp'].includes(event.key))return;
      const anchor=target.closest<HTMLElement>(anchorSelector);
      if(!anchor || !isClosedTrigger(anchor))return;
      event.preventDefault();pendingKey={trigger:anchor,end:event.key==='ArrowUp'};anchor.click();return;
    }
    if(entry.spec.mode==='suggest' || nativeSelectOpen(entry.panel))return;
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close(entry,true);return;}
    const items=rows(entry.panel);if(!items.length)return;
    const index=items.indexOf(target);
    const next=event.key==='Home'?0:event.key==='End'?items.length-1:event.key==='ArrowDown'?(index+1)%items.length:event.key==='ArrowUp'?(index<=0?items.length-1:index-1):-1;
    if(next>=0){event.preventDefault();event.stopPropagation();items[next].focus({preventScroll:true});items[next].scrollIntoView({block:'nearest'});}
  };
  function isClosedTrigger(el:HTMLElement) {
    return el.matches('.qn-insert-button,.qd-note-time,.qd-board-menu > button,[aria-label="更多项目操作"],[aria-label="更多任务操作"],.qm-submit > button,.qd-mode,.qd-project-trigger,.qd-note-other-tasks > summary,.qi-menu > summary,.qd-runtime-menu > summary,.qr-focus-tools > summary,.qd-project-options > summary') ||
      el.matches('.qd-monitor-reminder-options:has(>div) > summary,.qcl-menu > summary') ||
      el.matches('button[aria-expanded]') && ['选择委派目标','关联会话','合并到待办'].some(label=>(el.getAttribute('aria-label')||el.textContent||'').includes(label));
  }
  const check=(node:Node)=>{
    if(!(node instanceof Element))return;
    if(node.matches(panels))sync(node as HTMLElement);
    node.querySelectorAll<HTMLElement>(panels).forEach(sync);
  };
  const changes=new MutationObserver(records=>{
    for(const entry of entries.values())if(!entry.panel.isConnected || !entry.anchor.getClientRects().length)release(entry.panel);
    for(const record of records){if(record.type==='attributes')check(record.target);else record.addedNodes.forEach(check);}
  });
  changes.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});
  document.addEventListener('toggle',event=>{if(event.target instanceof HTMLElement && event.target.matches(panels))sync(event.target);},true);
  const sizeNative=(event:Event)=>fitNative(event.target);
  document.addEventListener('pointerdown',sizeNative,true);
  document.addEventListener('focusin',sizeNative,true);
  document.addEventListener('keydown',sizeNative,true);
  document.addEventListener('keydown',keydown,true);
  document.addEventListener('pointerdown',outside,true);document.addEventListener('focusin',outside,true);
  document.addEventListener('scroll',position,true);window.addEventListener('resize',position);
  window.visualViewport?.addEventListener('resize',position);window.visualViewport?.addEventListener('scroll',position);
  check(document.body);
}
