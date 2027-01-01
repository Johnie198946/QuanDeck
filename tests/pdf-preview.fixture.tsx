import {createRoot} from 'react-dom/client';
import {PdfPreview, type PreviewPage} from '../src/components/runtime/DeferredPdfPreview';

export function mountPdfFixture() {
  const host = document.createElement('section');
  document.body.prepend(host);
  const root = createRoot(host);
  const events: Array<{page: number; text: string; label: string | null} | null> = [];
  const retired: HTMLCanvasElement[] = [];
  let last: PreviewPage | undefined;
  function onPage(current?: PreviewPage) {
    if (last && last.canvas !== current?.canvas) retired.push(last.canvas);
    last = current;
    events.push(current ? {
      page: current.page, text: current.text.trim(), label: current.canvas.getAttribute('aria-label'),
    } : null);
  }
  return {
    events,
    open(name: string, bytes: number[]) {
      root.render(<PdfPreview name={name} bytes={new Uint8Array(bytes)} onPage={onPage}/>);
    },
    close() { root.unmount(); host.remove(); },
    released() { return retired.length > 0 && retired.every(canvas => !canvas.width && !canvas.height); },
  };
}
