import { randomUUID } from 'node:crypto';

function previewAddress(value) {
  try {
    const url=new URL(value);
    if (!['https:','http:'].includes(url.protocol) || url.username || url.password) return;
    return url;
  } catch { return; }
}

/** The webpage is loaded as an unprivileged top-level document so its framing policy is respected. */
export function createTaskWebPreview(BrowserWindow) {
  const previews=new WeakMap();
  return async (parent, value, modal=false)=>{
    const url=typeof value==='string' && previewAddress(value);
    if (!url || !parent || parent.isDestroyed()) throw Error('网页地址无效。');
    const previous=previews.get(parent);
    if (previous && !previous.win.isDestroyed()) {
      if (previous.url===url.href && previous.modal===modal) {previous.win.focus();return previous.ready;}
      previous.win.close();
    }
    const [width,height]=parent.getSize();
    const win=new BrowserWindow({parent,modal,show:false,width:Math.min(1100,width),height:Math.min(850,height),
      title:'网页预览 · '+url.host,autoHideMenuBar:true,backgroundColor:'#ffffff',
      webPreferences:{partition:'task-web-preview-'+randomUUID(),sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:false,disableDialogs:true},
    });
    // Show progress in the originating card until Chromium has a frame.
    // Do not inject a QuanDeck document into a third-party page.
    win.once('ready-to-show',()=>{if(!win.isDestroyed())win.show();});
    const wc=win.webContents, session=wc.session;
    let clipboardGestureAt = -Infinity;
    const allowClipboard = (contents,permission,origin,mainFrame) => {
      if (contents !== wc || permission !== 'clipboard-sanitized-write' || !mainFrame ||
          performance.now() - clipboardGestureAt > 4000) return false;
      const page=previewAddress(wc.getURL()), requesting=previewAddress(origin);
      return !!page && page.origin === requesting?.origin;
    };
    session.setPermissionRequestHandler((contents,permission,reply,details)=>
      reply(allowClipboard(contents,permission,details?.requestingUrl,details?.isMainFrame)));
    session.setPermissionCheckHandler((contents,permission,origin,details)=>
      allowClipboard(contents,permission,origin,details?.isMainFrame));
    wc.on('before-mouse-event',(_event,input)=>{
      if ((input.type==='mouseDown' || input.type==='mouseUp') && input.button==='left') clipboardGestureAt=performance.now();
    });
    win.on('blur',()=>{clipboardGestureAt=-Infinity;});
    session.setDevicePermissionHandler(()=>false);
    session.on('will-download',event=>event.preventDefault());
    wc.setWindowOpenHandler(()=>({action:'deny'}));
    const blockNonWeb=(event,target)=>{
      if (!previewAddress(event.url ?? target)) event.preventDefault();
    };
    wc.on('will-navigate',blockNonWeb);
    wc.on('will-redirect',blockNonWeb);
    let receivedPage=false;
    wc.on('did-navigate',(_event,target,status)=>{
      clipboardGestureAt=-Infinity;
      const next=previewAddress(target);
      receivedPage=!!next && status>=200 && status<400;
      if(next)win.setTitle('网页预览 · '+next.host);
    });
    win.on('page-title-updated',event=>event.preventDefault());
    wc.on('before-input-event',(event,input)=>{
      if (input.type==='keyDown' && !input.isAutoRepeat && (['Enter',' '].includes(input.key) || input.key.toLowerCase()==='c' && (input.control || input.meta)))
        clipboardGestureAt=performance.now();
      if (input.type==='keyDown' && input.key==='Escape') {event.preventDefault();win.close();}
    });
    // A page can already be readable while ads or images are still being fetched.
    const ready=new Promise((resolve,reject)=>{
      let settled=false;
      function finish(error) {
        if (settled) return;
        settled=true;
        clearTimeout(timeout);
        if (error) {
          reject(Error('网页未能载入，可在浏览器中打开。'));
          if (!win.isDestroyed())win.close();
        } else resolve();
      }
      const timeout=setTimeout(()=>finish(true),20000);
      // Chromium also fires dom-ready for its built-in network error document.
      wc.once('dom-ready',()=>{if(receivedPage)finish();});
      wc.on('did-fail-load',(_event,code,_reason,_url,isMainFrame)=>{
        if(isMainFrame && code!==-3)finish(true);
      });
      win.once('closed',()=>finish());
      void win.loadURL(url.href).then(()=>finish(),()=>finish(!win.isDestroyed()));
    });
    previews.set(parent,{win,url:url.href,ready,modal});
    win.once('closed',()=>{
      if (previews.get(parent)?.win===win)previews.delete(parent);
      void session.clearStorageData().catch(()=>{});
    });
    return ready;
  };
}
