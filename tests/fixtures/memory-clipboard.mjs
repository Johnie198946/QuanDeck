// Install inside a single test page. Rich copy, plain-text fallback and
// keyboard paste must not require permissions or touch the system clipboard.
export function installMemoryClipboard() {
  let text = '', html = '';
  function save(plain, markup = '') {
    text = plain;
    html = markup;
  }
  Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {
    async writeText(value) { save(String(value)); },
    async readText() { return text; },
    async write([item]) {
      const get = async type => item.types.includes(type) ? (await item.getType(type)).text() : '';
      save(await get('text/plain'), await get('text/html'));
    },
    async read() {
      const parts = {'text/plain': new Blob([text], {type: 'text/plain'})};
      if (html) parts['text/html'] = new Blob([html], {type: 'text/html'});
      return [new ClipboardItem(parts)];
    },
  }});
  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key !== 'c' && key !== 'v') return;
    event.preventDefault();
    const clipboardData = new DataTransfer();
    const send = type => event.target.dispatchEvent(new ClipboardEvent(type, {clipboardData, bubbles:true, cancelable:true}));
    if (key === 'v') {
      clipboardData.setData('text/plain', text);
      if (html) clipboardData.setData('text/html', html);
      if (send('paste')) document.execCommand('insertText', false, text);
      return;
    }
    if (!send('copy')) {
      save(clipboardData.getData('text/plain'), clipboardData.getData('text/html'));
      return;
    }
    const selection = getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;
    const container = document.createElement('div');
    container.append(selection.getRangeAt(0).cloneContents());
    save(selection.toString(), container.innerHTML);
  }, true);
}
