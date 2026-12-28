import {blockedPage,clean} from './share-metadata.mjs';

// Only a single, public note document may load. Short links have already
// been resolved and checked by the shared preview reader.
export function redNoteId(url){
  if(url.protocol!=='https:'||url.port||url.username||url.password||url.href.length>4096||
    !['www.xiaohongshu.com','xiaohongshu.com'].includes(url.hostname))return;
  return /^\/(?:discovery\/item|explore)\/([a-f0-9]{24})\/?$/iu.exec(url.pathname)?.[1];
}

// Runs in an isolated world. The document cannot run scripts, submit forms,
// or request any of its subresources. Return a small whitelist of metadata.
function inspectPost(){
  const text=selector=>document.querySelector(selector)?.textContent?.trim().slice(0,180);
  const meta=key=>document.querySelector('meta[property="'+key+'"],meta[name="'+key+'"]')?.content?.slice(0,500);
  const covers=[];
  for(const el of document.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"],.note-slider-img,.cover img')){
    const source=el.content||el.getAttribute('data-src')||el.getAttribute('src');
    if(source&&source.length<=4096&&!covers.includes(source))covers.push(source);
    if(covers.length===16)break;
  }
  return {title:text('#detail-title')||meta('og:title')||document.title.slice(0,180),
    source:text('.author .name, .author-wrapper .name')||meta('author'),
    body:document.querySelector('#detail-desc, .note-content .desc')?.textContent?.trim().slice(0,50001),
    description:meta('og:description')||meta('description'),covers};
}

export function createRedNoteReader({BrowserWindow,session}){
  let sandbox;
  const targets=new Map();
  function init(){
    const browser=session.fromPartition('quandeck-share-rednote',{cache:false});
    browser.setPermissionRequestHandler((_wc,_permission,reply)=>reply(false));
    browser.setPermissionCheckHandler(()=>false);
    browser.setDevicePermissionHandler(()=>false);
    browser.on('will-download',event=>event.preventDefault());
    browser.webRequest.onBeforeRequest((request,reply)=>{
      const target=targets.get(request.webContentsId);
      const allow=target&&request.method==='GET'&&request.resourceType==='mainFrame'&&request.url===target;
      reply({cancel:!allow});
    });
    browser.webRequest.onBeforeSendHeaders(({requestHeaders},reply)=>{
      for(const key of Object.keys(requestHeaders))if(/^(cookie|referer|authorization)$/iu.test(key))delete requestHeaders[key];
      reply({requestHeaders});
    });
    browser.webRequest.onHeadersReceived(({responseHeaders,statusCode},reply)=>{
      for(const key of Object.keys(responseHeaders)){
        if(/^set-cookie$/iu.test(key))delete responseHeaders[key];
        if(/^content-length$/iu.test(key)&&Number(responseHeaders[key][0])>4*1024*1024)return reply({cancel:true});
        if(/^content-type$/iu.test(key)&&!/^text\/html(?:;|$)/iu.test(responseHeaders[key][0]))return reply({cancel:true});
      }
      if(statusCode!==200)return reply({cancel:true});
      responseHeaders['Content-Security-Policy']=["default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"];
      reply({responseHeaders});
    });
    return browser;
  }
  return async function readPost(url,signal){
    const id=redNoteId(url);
    if(!id||signal.aborted||targets.size>=3)return;
    sandbox??=init();
    const win=new BrowserWindow({show:false,skipTaskbar:true,focusable:false,webPreferences:{session:sandbox,
      sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:false,disableDialogs:true}});
    const wc=win.webContents,key=wc.id;
    const close=()=>{if(!win.isDestroyed())win.destroy()};
    targets.set(key,url.href);
    signal.addEventListener('abort',close,{once:true});
    try{
      // Handle navigation failures locally. Never log the full share URL.
      wc.on('did-fail-load',()=>{});
      wc.setWindowOpenHandler(()=>({action:'deny'}));
      wc.on('will-navigate',event=>event.preventDefault());
      wc.on('will-redirect',event=>event.preventDefault());
      await win.loadURL(url.href);
      signal.throwIfAborted();
      if(redNoteId(new URL(wc.getURL()))!==id)return;
      const info=await wc.executeJavaScriptInIsolatedWorld(1,[{code:'('+inspectPost.toString()+')()'}]);
      const title=clean(info.title);
      if(!title||blockedPage(title,'小红书')||!info.covers?.length)return;
      return {title:title.replace(/\s*[-–—]\s*小红书$/u,'').slice(0,180),
        description:clean(info.description).slice(0,480),source:clean(info.source).slice(0,80),covers:info.covers,...info.body&&{body:info.body}};
    }finally{
      targets.delete(key);signal.removeEventListener('abort',close);close();
    }
  };
}

// NativeImage accepts PNG and JPEG on all platforms. Let Chromium decode
// the first frame of WebP/GIF in an empty sandbox with no site privileges.
async function drawPoster(uri){
  const image=new Image();
  image.src=uri;
  await image.decode();
  const w=image.naturalWidth,h=image.naturalHeight;
  if(w<48||h<48||w*h>40000000)return;
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,640/Math.max(w,h));
  canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.imageSmoothingQuality='high';ctx.drawImage(image,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/jpeg',0.84);
}

export async function decodeShareImage(BrowserWindow,bytes,mime){
  if(!['image/webp','image/gif'].includes(mime)||bytes.length>5*1024*1024)return;
  const win=new BrowserWindow({show:false,skipTaskbar:true,focusable:false,webPreferences:{
    partition:'quandeck-share-bitmap',sandbox:true,contextIsolation:true,nodeIntegration:false,disableDialogs:true}});
  const close=()=>{if(!win.isDestroyed())win.destroy()};
  const timeout=setTimeout(close,4500);
  try{
    await win.loadURL('data:text/html,'+encodeURIComponent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:">'));
    const uri='data:'+mime+';base64,'+bytes.toString('base64');
    const jpeg=await win.webContents.executeJavaScriptInIsolatedWorld(1,[{code:'('+drawPoster.toString()+')('+JSON.stringify(uri)+')'}]);
    if(jpeg?.startsWith('data:image/jpeg;base64,'))return Buffer.from(jpeg.split(',')[1],'base64');
  }finally{clearTimeout(timeout);close()}
}
