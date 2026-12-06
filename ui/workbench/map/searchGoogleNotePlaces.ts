import type {DesktopHost, GoogleNotePoint} from '../../../src/integration/desktop';

// Use the same local browser origin registered for the Maps JS and Routes browser key.
export async function searchGoogleNotePlaces(createFrame:NonNullable<DesktopHost['googleNoteMapFrame']>,query:string,signal:AbortSignal) {
  signal.throwIfAborted();
  const url = await new Promise<string>((resolve,reject)=>{
    const abort=()=>reject(new DOMException('查询已取消','AbortError'));
    signal.addEventListener('abort',abort,{once:true});
    createFrame({from:{label:query},mode:'walking',lookup:true}).then(resolve,reject)
      .finally(()=>signal.removeEventListener('abort',abort));
  });
  signal.throwIfAborted();
  return new Promise<(GoogleNotePoint & {url:string})[]>((resolve,reject)=>{
    const frame=document.createElement('iframe');
    frame.hidden=true; frame.title='Google 地点查找';
    frame.setAttribute('sandbox','allow-scripts allow-same-origin');
    const origin=new URL(url).origin;
    const timeout=window.setTimeout(()=>{close();reject(Error('Google 地点查询超时，请检查网络后重试。'));},16500);
    frame.onerror=()=>{close();reject(Error('Google 地点搜索页未能载入，请重试。'));};
    function close(){
      clearTimeout(timeout);
      frame.onerror=null;
      window.removeEventListener('message',receive);
      signal.removeEventListener('abort',abort);
      frame.remove();
    }
    function abort(){close();reject(new DOMException('查询已取消','AbortError'));}
    function receive(e:MessageEvent){
      if(e.source!==frame.contentWindow || e.origin!==origin)return;
      if(Array.isArray(e.data?.results)){close();resolve(e.data.results);}
      else if(typeof e.data?.error==='string'){close();reject(Error(e.data.error));}
    }
    signal.addEventListener('abort',abort,{once:true});
    window.addEventListener('message',receive);
    frame.src=url;
    document.body.append(frame);
  });
}
