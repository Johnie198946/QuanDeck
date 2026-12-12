import { useEffect, useState } from 'react';
import { desktopHost } from '../../integration/desktop';
import type { MapBridge } from '../../integration/mapBridge';
import type { PhotoRouteOption } from './photoRouteFolio';
import { bundledReceiptScene } from './receiptSceneArt';

type SceneUrls = Record<string, string>;
const empty: SceneUrls = {};

// A stop may have a library entry for its activity as well as for the place.
async function lookupScene(route: PhotoRouteOption, place: string, host: MapBridge) {
  if (!host.atlasArtGuides || !host.atlasArtImage) return;
  const stops = route.stops.map(label => ({ label, address: place, activity: route.title }));
  const guides = await host.atlasArtGuides({ stops });
  for (const [index, guide] of guides.entries()) {
    if (!guide?.hasImage) continue;
    const result = await host.atlasArtImage({
      kind: 'landmark',
      identity: guide.id,
      travelGuide: { id: guide.id, revision: guide.revision },
      input: { label: stops[index].label },
      lookupOnly: true,
    });
    if (result.origin === 'curated' && result.image) return 'data:image/png;base64,' + result.image;
  }
}

export function useReceiptRouteScenes(routes: PhotoRouteOption[], place: string): SceneUrls {
  const [loaded, setLoaded] = useState<{ routes: PhotoRouteOption[]; place: string; urls: SceneUrls }>();
  useEffect(() => {
    const host = desktopHost();
    const missing = routes.filter(route => !bundledReceiptScene(route));
    if (!host || !missing.length) return;
    let current = true;
    void Promise.all(missing.map(async route => {
      const url = await lookupScene(route, place, host).catch(() => undefined);
      return url ? [route.key, url] as const : undefined;
    })).then(rows => {
      if (current) setLoaded({ routes, place, urls: Object.fromEntries(rows.filter(row => row !== undefined)) });
    });
    return () => { current = false; };
  }, [routes, place]);
  return loaded?.routes === routes && loaded.place === place ? loaded.urls : empty;
}
