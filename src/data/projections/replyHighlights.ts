/** Extract a few lines, keeping numbers, qualifiers and uncertainty together.
 * Do not promote a place, a tentative price, or an agent suggestion to a decision. */
export function replyHighlights(markdown:string){
  const clean=markdown.slice(0,28000)
    .replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)/gu,'')
    .replace(/!\[[^\]]*\]\([^)]+\)/gu,'')
    .replace(/\[([^\]]+)\]\([^)]+\)/gu,'$1')
    .replace(/https?:\/\/[^\s）]+/gu,'')
    .replace(/[*_\x60~]/gu,'');
  const lines=clean.split(/\n+|(?<=[。？！])(?=[^\s）」”])/u)
    .map(row=>row.replace(/^\s*(?:#{1,6}|[-+>•]|\d+[.、)])\s*/u,'').replace(/\s+/gu,' ').trim())
    .filter(line=>line.length>3&&!/^(?:[-:= |]+|[|{<].*|(?:结论|正文|参考资料|推荐理由|待核实|来源)[：:]?)$/u.test(line));
  const caution=lines.find(line=>/尚未|未确认|需[要先再]?确认|待核|未预订|不确定|暂[不无]|风险|请核|无法确认|是否|[?？]/u.test(line));
  const point=lines.find(line=>line!==caution&&/建议|优先|可以|合适|已完成|已确认|已更新|结果|选择|推荐|预计|完成了/u.test(line))
    ??lines.find(line=>line!==caution&&line.length>=8)??lines[0];
  const extra=lines.find(line=>line!==point&&/下一步|随后|再核对|取决于|需要|可选|先做/u.test(line));
  return Array.from(new Set([point,caution||extra].filter((v):v is string=>!!v)))
    .map(line=>line.length>100?line.slice(0,98).trimEnd()+'…':line);
}
