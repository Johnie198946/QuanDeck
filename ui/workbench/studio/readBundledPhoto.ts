// Only called for an indexed, static card asset. Use the same origin as
// the application and fail closed on a redirect, bad MIME or failed decode.
export async function readBundledPhoto(asset:string,signal:AbortSignal){
  const url=new URL(asset,location.href);
  if(url.protocol!==location.protocol||url.host!==location.host||url.username||url.password)return '';
  const stop=AbortSignal.any([signal,AbortSignal.timeout(4500)]);
  const response=await fetch(url,{signal:stop,credentials:'omit',mode:'same-origin',referrerPolicy:'no-referrer',redirect:'error'});
  if(!response.ok||Number(response.headers.get('Content-Length'))>1048576)return '';
  const blob=await response.blob();
  if(blob.size>1048576||!/^image\/(jpeg|webp)$/.test(blob.type))return '';
  const bitmap=await createImageBitmap(blob);
  bitmap.close();
  stop.throwIfAborted();
  const reader=new FileReader();
  return new Promise<string>((resolve,reject)=>{
    reader.onload=()=>resolve(!stop.aborted&&typeof reader.result==='string'?reader.result:'');
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
