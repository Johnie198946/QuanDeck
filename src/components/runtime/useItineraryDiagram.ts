import { useEffect, useState } from 'react';
import type { PhotoRouteFolio, PhotoRouteOption } from './photoRouteFolio';
import { matchesPalmMarinaItinerary, renderItineraryDiagram } from './itineraryDiagram';
import { bundledReceiptScene } from './receiptSceneArt';
import { useReceiptRouteScenes } from './useReceiptRouteScenes';
import coast from '../../assets/receipt-scenes/palm-marina-coast.webp';

// Only bundled, app-owned assets reach this cache. Personal library images stay with the receipt.
const embedded = new Map<string, Promise<string>>();
function embedBundledImage(source: string): Promise<string> {
  const cached = embedded.get(source);
  if (cached) return cached;
  const pending = fetch(source).then(async response => {
    if (!response.ok) throw Error('路线底图暂时无法载入');
    const blob = await response.blob();
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    });
  }).catch(error => { embedded.delete(source); throw error; });
  embedded.set(source, pending);
  return pending;
}

const none: PhotoRouteOption[] = [];
export function useItineraryDiagram(folio: PhotoRouteFolio | undefined, original: string) {
  const generated = folio?.illustrated ? undefined : folio;
  const library = useReceiptRouteScenes(generated?.routes ?? none, generated?.title ?? '');
  const [prepared, setPrepared] = useState<{folio: PhotoRouteFolio; url: string}>();
  useEffect(() => {
    if (!generated) return;
    let active = true;
    let url: string | undefined;
    const artwork = matchesPalmMarinaItinerary(generated)
      ? [['coast', coast]]
      : generated.routes.flatMap(route => {
          const asset = bundledReceiptScene(route);
          return asset ? [[route.key, asset]] : [];
        });
    void Promise.all(artwork.map(async ([key, source]) => {
      const data = await embedBundledImage(source).catch(() => undefined);
      return data ? [key, data] : [];
    })).then(results => {
      if (!active) return;
      const scenes = { ...library, ...Object.fromEntries(results.filter(pair => pair.length === 2)) };
      const svg = renderItineraryDiagram(generated, scenes);
      url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      setPrepared({ folio: generated, url });
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [generated, library]);
  if (folio?.illustrated) return original;
  return prepared && prepared.folio === folio ? prepared.url : '';
}
