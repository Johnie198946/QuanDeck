// Older web clips stored only the host in title. Derive a label for display
// without rewriting the user's text, citation target or project context.
export function materialLabel(clip:{title:string;url:string;body:string}){
  const title=(clip.title||'').trim(), text=(clip.body||'').trim();
  let host='';
  if(clip.url)try{host=new URL(clip.url).hostname}catch{/* Unavailable links may still have a useful caption. */}
  const named=title&&title!==host&&title!==clip.url&&title!==text.slice(0,22);
  const words=text.replace(/https?:\/\/[^\s]+/gi,'').trim();
  const first=words.match(/^[^\n《。！？]{0,16}《[^》\n]{1,48}》/u)?.[0]||words.split(/\s+·\s+|[\n。？！]/u)[0].trim();
  const label=named?title:first||host||'未命名素材';
  const chars=Array.from(label);
  const prefix=chars.length>56?chars.slice(0,55).join(''):label;
  const heading=prefix===label?prefix:prefix+'…';
  const detail=text.startsWith(prefix)?text.slice(prefix.length).replace(/^[\s·。？！]+/u,''):text;
  return {heading,host,detail:detail===clip.url?'':detail};
}
