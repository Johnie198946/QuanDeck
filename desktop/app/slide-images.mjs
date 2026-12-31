import { unzipSync } from 'fflate';

const MB = 1024 * 1024;
const png = [137,80,78,71,13,10,26,10];

// Images are passed only to an <img> decoder. Do not return paths, HTML,
// embedded SVGs, scripts, or a way to read another file in an archive.
export function slideImage(bytes) {
  if (!bytes || bytes.length > 10 * MB || bytes.length < 24) return;
  if (png.every((value,i)=>bytes[i] === value)) {
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const width = view.getUint32(16), height = view.getUint32(20);
    if (width && height && width * height <= 32000000 && width <= 16000 && height <= 16000)
      return {mime:'image/png',bytes};
  }
  if (bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return {mime:'image/jpeg',bytes};
}

function gallery(pictures,note) {
  if (!pictures.length) throw Error('没有可读取的 PNG 或 JPEG 页面。请在文件夹中查看原件。');
  return {kind:'slides',slides:pictures.map(()=>[]),pictures,note};
}

export function imageArchive(bytes) {
  let expanded=0, count=0;
  const names=new Set();
  unzipSync(bytes,{filter:entry=>{
    expanded+=entry.originalSize;
    if (expanded>64*MB || entry.originalSize>10*MB || ++count>1000)
      throw Error('压缩包内容过大，请在文件夹中查看原件。');
    const name=entry.name;
    if (/(?:^|\/)(?:\.{1,2}|__proto__|constructor)(?:\/|$)|^\/|[\\:\x00-\x1f]/.test(name))
      throw Error('压缩包内的路径无效。');
    if (!/^(?:__MACOSX\/)|(?:^|\/)\./.test(name) && /\.(png|jpe?g)$/i.test(name)) {
      if (names.has(name)) throw Error('压缩包中存在同名页面。');
      names.add(name);
      if (names.size>80) throw Error('图片超过 80 页，请在文件夹中查看原件。');
    }
    return false;
  }});
  const entries=unzipSync(bytes,{filter:entry=>names.has(entry.name)});
  const pictures=[...names].sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true})).map(name=>{
    const image=slideImage(entries[name]);
    if (!image) throw Error('压缩包中的图片无法读取。');
    return {...image,name:name.split('/').at(-1)};
  });
  return gallery(pictures,'按文件名顺序预览包内 PNG 和 JPEG 图片，未解压到本机。');
}

export function offlineSlides(bytes) {
  // Large self-contained exports use data URLs. Never load the page or
  // evaluate its code. Do not raise the limit on regular HTML previews.
  const pictures=[],html=bytes.toString('latin1');
  for (const match of html.matchAll(/data:image\/(?:png|jpe?g);base64,([a-z0-9+/]+=*)/gi)) {
    if (pictures.length>=80 || match[1].length>14*MB) throw Error('内嵌图集过大，请查看原件。');
    const image=slideImage(new Uint8Array(Buffer.from(match[1],'base64')));
    if (!image) throw Error('文件过大或内嵌图片无法读取。');
    pictures.push(image);
  }
  if (pictures.length<2) throw Error('文件过大，无法在此预览');
  return gallery(pictures,'离线放映文件 · 仅按出现顺序显示内嵌静态图片。');
}
