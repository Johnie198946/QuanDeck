import {copyFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';

// TypeScript emits the domain code but does not copy pure JS shared with
// the desktop host. Use the same inputs in every isolated domain test.
export function copyDomainModules(root,build){
  const target=join(build,'desktop/app');
  mkdirSync(target,{recursive:true});
  for(const name of ['schedule-cleanup.mjs','rail-stop-name.mjs','travel-query.mjs','travel-place-names.mjs','travel-guide-links.json','travel-guide-photos.json','travel-sources.mjs','travel-timing.mjs','travel-route-policy.mjs','trip-map-link.mjs','travel-glyphs.mjs'])
    copyFileSync(join(root,'desktop/app',name),join(target,name));
  mkdirSync(join(build,'scripts/runtime'),{recursive:true});
  copyFileSync(join(root,'scripts/runtime/session-memory.mjs'),join(build,'scripts/runtime/session-memory.mjs'));
}
