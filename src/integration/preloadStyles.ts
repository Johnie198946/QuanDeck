type Preload = <T>(load: () => Promise<T>, files?: string[], importer?: string) => Promise<T>;
type Style = { link: HTMLLinkElement; request?: Promise<void> };

// Multiple entries can need the same stylesheet while one is still opening.
// Cache readiness, not just the fact that someone requested this URL.
function stylesheet(styles: Map<string, Style>, href: string) {
  const prior = styles.get(href);
  if (prior?.request) return prior.request;
  if (!prior && document.querySelector('link[rel="stylesheet"][href="' + CSS.escape(href) + '"]')) return;

  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.crossOrigin = '';
  const nonce = document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]');
  const value = nonce?.nonce || nonce?.getAttribute('nonce');
  if (value) link.nonce = value;
  const style: Style = {link};
  styles.set(href, style);
  style.request = new Promise<void>((resolve, reject) => {
    link.onload = () => resolve();
    link.onerror = () => reject(new Error('样式加载失败'));
  }).catch(error => {
    style.request = undefined;
    throw error;
  }).finally(() => { link.onload = link.onerror = null; });

  // Assigning the same URL to a failed link need not start a new request.
  // Replace it in place, keeping this stylesheet's original cascade position.
  link.href = href;
  if (prior?.link.isConnected) prior.link.replaceWith(link);
  else document.head.appendChild(link);
  return style.request;
}

export function withStylesheets(preload: Preload): Preload {
  const styles = new Map<string, Style>();
  return (load, files, importer) => {
    if (!files?.length) return preload(load, files, importer);
    const scripts: string[] = [];
    const waiting: Promise<void>[] = [];
    for (const file of files) {
      if (!file.endsWith('.css')) {
        scripts.push(file);
        continue;
      }
      const href = importer ? new URL(file, importer).href : import.meta.env.BASE_URL + file;
      const ready = stylesheet(styles, href);
      if (ready) waiting.push(ready);
    }
    return preload(waiting.length ? () => Promise.all(waiting).then(() => load()) : load, scripts, importer);
  };
}
