import { safeNoteUrl } from '../../data/noteUrl';
import { desktopHost } from '../../integration/desktop';

// A contenteditable surface owns normal pointer clicks. For an explicit
// open gesture, check the actual link in this editor before leaving the page.
export function openEditableLink(root: HTMLElement | null, node: Node | null, failed: () => void) {
  const link=(node instanceof Element ? node : node?.parentElement)?.closest('a[href]');
  if (!link || !root?.contains(link)) return false;
  const href=safeNoteUrl(link.getAttribute('href') || '');
  if (!href) return false;
  const open=desktopHost()?.openTaskWebPreview;
  if (open) void open(href,true).catch(failed);
  else window.open(href,'_blank','noopener,noreferrer');
  return true;
}
