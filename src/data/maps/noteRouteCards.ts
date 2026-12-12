import { atlasNoteMap, type AtlasRouteInput } from './confirmedRoute';
import type { AtlasArtwork } from './routeAtlasTypes';

export interface NoteRouteVersion { route: AtlasRouteInput; artwork: AtlasArtwork; flight?:Record<string,string> }

// Each immutable revision is addressed by its Markdown block. Old revisions are available to undo and note history.
export function* noteBlockRoutes(body:string, versions?:Record<string, NoteRouteVersion>) {
  if (!versions) return;
  for (const match of body.matchAll(/^\x60{3}quandeck[ \t]*\r?\n([^\n]+)\r?\n\x60{3}[ \t]*$/gm)) {
    try {
      const block=JSON.parse(match[1]);
      if (block?.kind!=='route' || !Object.prototype.hasOwnProperty.call(versions, block.fields?.versionId)) continue;
      const {route}=versions[block.fields.versionId];
      yield {title:route.title,route:atlasNoteMap(route)};
    } catch { /* User-authored code fences can contain unrelated text. */ }
  }
}
