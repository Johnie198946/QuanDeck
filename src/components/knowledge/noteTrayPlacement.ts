// Keep projected cards outside the serializable text. For a soft break, both source
// lines live in one Text node. Split at that boundary without changing its contents.
export function placeTrayAfterLine(range:Range, editor:HTMLElement, host:HTMLElement) {
  const node=range.endContainer;
  const element=node instanceof HTMLElement ? node : node.parentElement;
  if (!element || !editor.contains(element)) return;
  const cell=element.closest('td,th');
  const row=cell?.parentElement;
  const previousRow=host.closest<HTMLTableRowElement>('tr[data-note-result-tray]');
  if (row?.tagName==='TR') {
    let wrapper=previousRow;
    if (!wrapper) {
      wrapper=document.createElement('tr');
      wrapper.setAttribute('data-note-result-tray','');
      wrapper.setAttribute('contenteditable','false');
      const cell=document.createElement('td');
      cell.append(host);
      wrapper.append(cell);
    }
    wrapper.cells[0].colSpan=row.children.length;
    if(row.nextElementSibling!==wrapper)row.after(wrapper);
    return;
  }
  let after:Node;
  if(node instanceof Text) {
    if(range.endOffset<node.length)node.splitText(range.endOffset);
    after=node;
  } else {
    const child=node.childNodes[range.endOffset-1];
    if(!child)return;
    after=child;
  }
  // Leave inline emphasis and hyperlinks before mounting a card at their end.
  while(after.parentElement && after.parentElement!==editor && after.parentElement.tagName!=='LI' &&
    (!after.nextSibling || after.nextSibling===host && !host.nextSibling))after=after.parentElement;
  if(after.nextSibling!==host)after.parentNode?.insertBefore(host,after.nextSibling);
  previousRow?.remove();
}

export function removeTrayHost(host:HTMLElement) {
  (host.closest('tr[data-note-result-tray]') ?? host).remove();
}
