import { useEffect, useState } from 'react';
import { desktopHost } from '../../src/integration/desktop';
import { subscribeKnowledge } from '../../src/components/knowledge/useKnowledgeLibrary';

export interface CoverChoice { id: string; url: string }
const builtins = Object.entries(import.meta.glob<string>('./covers/*.webp', {eager:true, import:'default', query:'?url'}))
  .sort(([a],[b]) => a.localeCompare(b))
  .map(([path,url]) => ({id:path.split('/').pop()!.replace('.webp',''),url}));
let album: Promise<CoverChoice[]> | undefined;

export function useCoverAlbum(enabled = true) {
  const [choices, setChoices] = useState(builtins);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const host = desktopHost();
    if (host?.readCoverAlbum) {
      album ??= host.readCoverAlbum().then(local => local.length ? [...local, ...builtins] : builtins)
        .catch(() => { album = undefined; return builtins; });
      void album.then(items => { if (active) setChoices(items); });
    }
    return () => { active = false; };
  }, [enabled]);
  return choices;
}

export function useNoteCover(id?: string) {
  const choices = useCoverAlbum(!!id);
  const current = choices.find(choice => choice.id === id)?.url;
  const [restored, setRestored] = useState<CoverChoice>();
  useEffect(() => {
    if (!id || current) return;
    return subscribeKnowledge(({library}) => {
      const url = library.coverImages?.[id];
      setRestored(previous => !url?.startsWith('data:image/webp;base64,') ? undefined :
        previous?.id === id && previous.url === url ? previous : {id,url});
    });
  }, [id, current]);
  return current ?? (id && restored?.id === id ? restored.url : undefined);
}

/** A project keeps one built-in cover across entry points until the user chooses a photo. */
export function projectCoverId(id:string) {
  let index=0;
  for(const ch of id)index=(index*31+ch.charCodeAt(0))>>>0;
  return builtins[index%builtins.length]?.id;
}
