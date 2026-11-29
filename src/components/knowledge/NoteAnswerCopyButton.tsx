import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { answerEmphasis } from './NoteAnswerBody';
import { includeNoteLinkAddresses } from './noteClipboard';

// Use the rendered paragraphs for plain-text targets and keep real cells for rich paste.
function clipboardText(content: HTMLElement) {
  const copy = content.cloneNode(true) as HTMLElement;
  content.after(copy);
  try {
    includeNoteLinkAddresses(copy);
    for (const table of copy.querySelectorAll('table')) {
      const rows = Array.from(table.rows, row =>
        Array.from(row.cells, cell => cell.innerText.trim()).join(' | '));
      const block = document.createElement('p');
      block.style.whiteSpace = 'pre-wrap';
      block.textContent = rows.join('\n');
      table.replaceWith(block);
    }
    for (const list of copy.querySelectorAll('ol, ul')) {
      Array.from(list.children).forEach((item, i) => {
        const marker = list instanceof HTMLOListElement ? (list.start + i) + '. ' : '• ';
        const first = item.firstElementChild;
        (first?.tagName === 'P' ? first : item).prepend(marker);
      });
    }
    return copy.innerText.replace(/\n+$/, '');
  } finally {
    copy.remove();
  }
}

export function NoteAnswerCopyButton({ answer }: { answer: string }) {
  const [feedback, setFeedback] = useState('');
  const [preparing, setPreparing] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(''), 2400);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  async function copyAnswer() {
    try {
      // Render the full answer on demand, independently of the visible card's fold state.
      flushSync(() => setPreparing(true));
      const body = content.current!;
      const plain = clipboardText(body);
      const html = body.innerHTML;
      setPreparing(false);
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        try {
          await navigator.clipboard.write([new ClipboardItem({
            'text/plain': new Blob([plain], { type: 'text/plain' }),
            'text/html': new Blob([html], { type: 'text/html' }),
          })]);
          setFeedback('已复制');
          return;
        } catch {
          // Some hosts provide only plain-text clipboard permission.
        }
      }
      await navigator.clipboard.writeText(plain);
      setFeedback('已复制');
    } catch {
      setPreparing(false);
      setFeedback('复制失败，请选中文字复制');
    }
  }

  return <>
    <button type="button" className="qd-link qd-answer-copy" title="复制完整回答"
      disabled={!answer.trim()} onClick={copyAnswer}>
      <span aria-live="polite">{feedback || '复制回答'}</span>
    </button>
    {preparing && <div ref={content} className="qd-answer-clipboard" aria-hidden="true" inert>
      <ReactMarkdown skipHtml remarkPlugins={[remarkGfm, answerEmphasis]} components={{
        img: ({ alt }) => <span>{alt}</span>,
        input: ({ checked }) => <span>{checked ? '☑ ' : '☐ '}</span>,
      }}>{answer}</ReactMarkdown>
    </div>}
  </>;
}
