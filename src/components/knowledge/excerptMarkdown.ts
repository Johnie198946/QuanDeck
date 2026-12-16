// Read only the intersection. A cloned range alone loses the enclosing table
// when both endpoints belong to the same row or cell.
export function excerptMarkdown(range:Range) {
  const root=range.commonAncestorContainer;
  const parent=root instanceof Element?root:root.parentElement;
  const container=parent?.closest('table') ?? root;
  const markdown=(node:Node):string=>{
    if(!range.intersectsNode(node))return '';
    if(node.nodeType===Node.TEXT_NODE){
      const value=node.textContent??'';
      return value.slice(node===range.startContainer?range.startOffset:0,node===range.endContainer?range.endOffset:value.length);
    }
    if(node instanceof HTMLTableElement){
      const rows=Array.from(node.rows).filter(row=>range.intersectsNode(row));
      const cols=Array.from(node.rows[0]?.cells??[]).map((_,i)=>i)
        .filter(i=>rows.some(row=>row.cells[i] && range.intersectsNode(row.cells[i])));
      const line=(values:string[])=>'| '+values.map(value=>value.trim().replace(/\n/g,' ').replace(/\|/g,'\\|')).join(' | ')+' |';
      const data=rows.filter(row=>!row.closest('thead'));
      if(!data.length||!cols.length)return rows.map(row=>Array.from(row.cells).map(markdown).join(' ')).join('\n');
      return '\n\n'+[line(cols.map(i=>node.tHead?.rows[0]?.cells[i]?.textContent||'列 '+(i+1))),
        line(cols.map(()=>'---')),...data.map(row=>line(cols.map(i=>row.cells[i]?markdown(row.cells[i]):'')))].join('\n')+'\n\n';
    }
    const value=Array.from(node.childNodes).map(markdown).join('');
    if(!value.trim())return node.nodeName==='BR'?'\n':value;
    if(node instanceof HTMLAnchorElement && /^https?:\/\//i.test(node.href))return '['+value+']('+node.href.replace(/\)/g,'%29')+')';
    if(/^H[1-6]$/.test(node.nodeName))return '\n\n## '+value+'\n\n';
    if(node.nodeName==='LI')return '\n- '+value.trim();
    if(node.nodeName==='STRONG')return '**'+value+'**';
    return /^(P|UL|OL|DIV|BLOCKQUOTE)$/.test(node.nodeName)?'\n\n'+value+'\n\n':value;
  };
  return markdown(container).trim().replace(/\n{3,}/g,'\n\n');
}
