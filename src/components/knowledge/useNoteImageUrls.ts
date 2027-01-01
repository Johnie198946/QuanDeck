import { useEffect, useMemo, useState, type RefObject } from 'react';
import type { OutputAttachment } from '../../data/types';
import { acquireNotePicture, isPreviewableNotePicture } from './NoteThumbnail';

const selector = 'img[data-note-image],img[data-block-image]';
type Picture = { file: OutputAttachment; handle: ReturnType<typeof acquireNotePicture> };

export function useNoteImageUrls(noteId: string, files: OutputAttachment[], sheet: RefObject<HTMLElement | null>,
  previews: ReadonlyMap<string, string>) {
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(() => new Map());
  // A new attachment list must not cancel reads or revoke images still in the editor.
  const active = useMemo(() => new Map<string, Picture>(), [noteId]);
  useEffect(() => () => {
    for (const {handle} of active.values()) handle.release();
    active.clear();
  }, [active]);

  useEffect(() => {
    const pictures = new Map(files.filter(isPreviewableNotePicture).map(file => [file.id, file]));
    const removed = new Set<string>();
    for (const [id, {file, handle}] of active) {
      const next = pictures.get(id);
      if (next && file.type === next.type && file.size === next.size && file.sha256 === next.sha256) continue;
      removed.add(id);
      active.delete(id);
      handle.release();
    }
    if (removed.size) setUrls(old => new Map([...old].filter(([id]) => !removed.has(id))));
    const root = sheet.current?.querySelector<HTMLElement>('.qd-writer-content');
    if (!root || !pictures.size) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        const {noteImage, blockImage} = (entry.target as HTMLImageElement).dataset;
        const id = noteImage || blockImage;
        const file = id && pictures.get(id);
        if (!file || active.has(file.id)) continue;
        // Large JPEGs use a bounded preview. Downloads and clipboard still use the original.
        const size = file.size > 2 * 1024 * 1024 && file.type === 'image/jpeg' ? 'enlarged' : undefined;
        // A small inserted image already has the original bytes in this draft.
        if (!size && previews.has(file.id)) continue;
        const handle = acquireNotePicture(noteId, file, size);
        active.set(file.id, {file, handle});
        void handle.url.then(url => {
          if (active.get(file.id)?.handle === handle) setUrls(old => new Map(old).set(file.id, url));
        }).catch(() => {
          if (active.get(file.id)?.handle !== handle) return;
          active.delete(file.id);
          handle.release();
        });
      }
    }, {rootMargin: '250px'});
    function observe(node: Element) {
      if (node.matches(selector) && !node.closest('[data-note-file]')) observer.observe(node);
      for (const img of node.querySelectorAll(selector)) if (!img.closest('[data-note-file]')) observer.observe(img);
    }
    observe(root);
    const mutations = new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'attributes') observe(record.target as Element);
        else for (const node of record.addedNodes) if (node instanceof Element) observe(node);
      }
    });
    mutations.observe(root, {subtree: true, childList: true, attributeFilter: ['data-note-image', 'data-block-image']});
    return () => {
      mutations.disconnect();
      observer.disconnect();
      observer.takeRecords();
    };
  }, [noteId, files, sheet, active, previews]);
  return urls;
}
