import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { createTaskWebPreview } from './app/task-web-preview.mjs';

test('task page previews isolate each destination and surface load failures', async()=>{
  const windows=[];
  class Preview extends EventEmitter {
    constructor(options) {
      super(); this.options=options; windows.push(this);
      const session=Object.assign(new EventEmitter(),{
        setPermissionRequestHandler(fn){this.permission=fn;},
        setPermissionCheckHandler(fn){this.check=fn;},
        setDevicePermissionHandler(fn){this.device=fn;},
        async clearStorageData(){this.cleared=true;},
      });
      this.webContents=Object.assign(new EventEmitter(),{session,setWindowOpenHandler(fn){this.windows=fn;}});
    }
    isDestroyed(){return this.closed;}
    isFocused(){return this.focused ?? true;}
    getSize(){return [1100,800];}
    focus(){this.focused=true;}
    show(){this.visible=true;}
    setTitle(){}
    async loadURL(url){
      this.webContents.getURL=()=>url;
      if(url.endsWith('/offline')){
        this.webContents.emit('did-navigate',{},url,-1);
        this.webContents.emit('dom-ready');
        throw Error('unreachable');
      }
      if(url.endsWith('/slow')){
        queueMicrotask(()=>{this.webContents.emit('did-navigate',{},url,200);this.webContents.emit('dom-ready');});
        await new Promise(resolve=>this.once('closed',resolve));
      }
    }
    close(){this.closed=true;this.emit('closed');}
  }
  const parent={isDestroyed:()=>false,getSize:()=>[1100,800]}, open=createTaskWebPreview(Preview);
  for(const target of ['file:///private/file','https://person:password@example.org/','javascript:void(0)']){
    await assert.rejects(open(parent,target));assert.equal(windows.length,0);
  }
  await open(parent,'https://example.org/one');
  const first=windows[0], wc=first.webContents, policy=first.options.webPreferences;
  assert.equal(first.options.show,false);
  first.emit('ready-to-show');
  assert.ok(first.visible);
  assert.ok(policy.sandbox && policy.contextIsolation);assert.equal(policy.nodeIntegration,false);
  assert.equal(policy.preload,undefined);assert.ok(!policy.partition.startsWith('persist:'));
  assert.equal(wc.windows().action,'deny');assert.equal(wc.session.check(),false);assert.equal(wc.session.device(),false);
  let allowed;wc.session.permission(null,'media',value=>{allowed=value;});assert.equal(allowed,false);
  const details={isMainFrame:true,requestingUrl:'https://example.org/one'};
  const check=(permission='clipboard-sanitized-write',origin='https://example.org',isMainFrame=true)=>
    wc.session.check(wc,permission,origin,{isMainFrame});
  assert.equal(check(),false,'no clipboard permission without user input');
  wc.emit('before-mouse-event',{}, {type:'mouseUp',button:'left'});
  assert.equal(check(),true);
  assert.equal(check('clipboard-read'),false);
  assert.equal(check('clipboard-sanitized-write','https://another.example'),false);
  assert.equal(check('clipboard-sanitized-write','https://example.org',false),false);
  wc.session.permission(wc,'clipboard-sanitized-write',value=>{allowed=value;},details);
  assert.equal(allowed,true);
  first.emit('blur');
  assert.equal(check(),false);
  wc.emit('before-mouse-event',{}, {type:'mouseUp',button:'left'});
  wc.emit('did-navigate',{},'https://example.org/one',200);
  assert.equal(check(),false,'after navigation a new click is needed');
  for(const [event,url,expected] of [['will-redirect','file:///tmp/path',true],['will-navigate','quandeck://app/',true],['will-redirect','https://example.org/redirect',false]]){
    let blocked=false;wc.emit(event,{url,preventDefault:()=>{blocked=true;}});assert.equal(blocked,expected);
  }
  let prevented=false;wc.session.emit('will-download',{preventDefault:()=>{prevented=true;}});assert.ok(prevented);
  await open(parent,'https://example.org/one');assert.ok(first.focused);assert.equal(windows.length,1);
  await open(parent,'https://example.org/two');assert.ok(first.closed && wc.session.cleared);
  assert.notEqual(policy.partition,windows[1].options.webPreferences.partition);
  await open(parent,'https://example.org/slow');
  assert.ok(!windows.at(-1).isDestroyed(), 'the readable page stays open while remaining resources load');
  await assert.rejects(open(parent,'https://example.org/offline'),/网页未能载入/);assert.ok(windows.at(-1).closed);
});
