import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, lstat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const POLICY_VERSION = 1;
export const APP_FILES = new Set([
  'place-photo-match.mjs',
  'temporary-conversation.mjs',
  'travel-glyphs.mjs', 'trip-map-link.mjs', 'trip-map-browser.mjs', 'trip-map-import.mjs', 'trip-map-results.mjs', 'trip-amap.mjs', 'trip-map-rail.mjs', 'trip-map-merchant.mjs',
  'trip-map-venue.mjs', 'trip-map-sync.mjs', 'trip-amap-web.mjs',
  'agent-tool-library.mjs', 'agent-toolkit.mjs', 'ego-browser-rules.mjs', 'trip-mcp.mjs', 'travel-mcp.mjs',
  'online-client.mjs', 'online-place-reads.mjs', 'online-materials.mjs', 'material-index.mjs', 'travel-catalog.mjs', 'travel-timing.mjs','travel-route-policy.mjs', 'travel-topics.mjs', 'travel-query.mjs',
  'travel-outline.mjs', 'travel-agent-first.mjs', 'travel-place-command.mjs', 'travel-place-groups.mjs', 'travel-open-mcp.mjs', 'travel-open-config.mjs', 'travel-fusion.mjs', 'travel-place-names.mjs', 'travel-name-lookup.mjs', 'travel-place-photos.mjs', 'travel-street-photos.mjs', 'travel-sources.mjs', 'travel-open-places.mjs', 'travel-google.mjs', 'travel-place-keys.mjs', 'travel-search.mjs', 'travel-search-allow.json',
  'travel-visit.mjs', 'travel-place-links.json', 'travel-guide-links.json', 'travel-guide-photos.json', 'travel-guide-routing.mjs',
  'device-keys.mjs', 'secure-envelope.mjs', 'protected-attachments.mjs', 'protected-backup.mjs',
  'workspace-protection.mjs', 'workspace-database.mjs', 'folder-identity.mjs',
  'chat-channels.mjs', 'travel-dialogue.mjs', 'travel-recommendations.mjs', 'travel-publications.json', 'window-updates.mjs',
  'package.json', 'package-lock.json', 'main.mjs', 'preload.cjs', 'agent-bridge.mjs', 'workdeck-core.mjs',
  'sentence-agent.mjs', 'card-pictures.mjs', 'worknote-agent.mjs', 'note-follow.mjs', 'travel-contract.mjs', 'travel-itinerary.mjs', 'travel-draft.mjs', 'travel-draft-fit.mjs', 'travel-plan-checks.mjs', 'travel-plan-sources.mjs', 'travel-flights.mjs', 'ego-flights.mjs', 'google-flights.mjs', 'flight-schedules.mjs', 'travel-ideas.mjs', 'travel-idea-photos.mjs', 'travel-cover-browser.mjs', 'travel-track.mjs', 'rail-stop-name.mjs', 'travel-albums.mjs', 'travel-admission.mjs', 'travel-connections.mjs', 'travel-departures.mjs', 'travel-budget.mjs', 'travel-room-rates.mjs', 'travel-evidence.mjs', 'travel-review.mjs', 'travel-review-sources.mjs', 'travel-season.mjs', 'travel-shuttle.mjs', 'travel-sight.mjs', 'travel-window.mjs', 'travel-studio.mjs', 'travel-locations.mjs', 'travel-directory.mjs', 'travel-gallery.mjs', 'travel-receipt.mjs',
  'agenda-notifier.mjs', 'schedule-cleanup.mjs', 'activity-review.mjs', 'daily-brief.mjs', 'task-priority.mjs', 'attachment-stream.mjs', 'note-place-search.mjs', 'note-place-guide.mjs', 'map-service.mjs', 'public-transit-shape.mjs', 'route-art-prompts.mjs', 'route-art-service.mjs', 'travel-landmark-library.mjs', 'map-key-file.mjs', 'mac-map-key.mjs', 'flight-booking.mjs', 'google-maps-pilot.mjs', 'google-transit-planner.mjs', 'task-web-preview.mjs', 'shared-preview.mjs', 'trip-guide.mjs', 'share-metadata.mjs', 'share-browser.mjs', 'note-google-map.mjs', 'note-map-directions.mjs', 'd4-rail-reference.mjs', 'kyoto-rail-reference.mjs', 'attachment-preview.mjs', 'client-install-evidence.mjs', 'criterion-visual-review.mjs', 'office-preview.mjs', 'office-slides.mjs', 'slide-images.mjs', 'knowledge-source.mjs', 'assistant-protocol.mjs', 'question-limits.json', 'travel-symbols.json', 'workspace-evidence.mjs', 'note-question-images.mjs', 'photo-brief.mjs', 'photo-archive.mjs', 'note-picture-analysis.mjs', 'note-result-cover.mjs', 'note-project-source.mjs', 'note-project-research.mjs', 'note-task-intake.mjs', 'markdown-vault.mjs', 'project-memory-sync.mjs', 'knowledge-sharing.mjs', 'inspiration-extractor.mjs', 'method-import.mjs', 'canvas-method.mjs', 'canvas-workflow.mjs', 'canvas-filters.mjs', 'canvas-hotel-check.mjs', 'canvas-recognition.mjs', 'knowledge-attachment-text.mjs', 'knowledge-graph-agent.mjs', 'knowledge-reasoning.mjs', 'knowledge-candidates-worker.mjs', 'delivery-file-verifier.mjs', 'local-store.mjs', 'project-connection.mjs',
  'projection-worker.mjs', 'project-partitions.mjs', 'project-deletion.mjs', 'project-connection-cleanup.mjs', 'project-workspace.mjs', 'project-folders.mjs', 'run-workflow.mjs', 'spec-attachment-import.mjs', 'result-continuation-files.mjs',
  'storage-maintenance.mjs', 'storage-footprint.mjs', 'tray-menu.mjs', 'external-collect.mjs', 'selection-toolbar.mjs', 'selection-toolbar.ps1', 'mac-cover-panel.mjs', 'task-attachments.mjs', 'project-brief-agent.mjs', 'project-material-insight.mjs', 'project-understanding.mjs', 'project-outcome.mjs', 'outcome-materials.mjs', 'guide-photos.mjs', 'task-brief-agent.mjs', 'task-compare.mjs', 'smoke-collaboration.mjs', 'smoke-goal-delivery.mjs',
  'smoke-integration.mjs', 'smoke-intelligence.mjs', 'smoke-knowledge.mjs', 'smoke-maintenance.mjs', 'smoke-task-attachments.mjs',
]);
const APP_DIRS = new Set(['dist', 'runtime', 'node_modules']);
const MEDIA = /\.(png|jpe?g|webp|gif|ico|icns|mp4|mov|mp3|wav|pdf|zip)$/i;
const TEXT = /\.(?:[cm]?[jt]sx?|json|md|html|css|svg|ya?ml|toml|txt|py|ps1|sh|cjs|lock)$/i;
const privatePath = /(?:^|\/)(?:ops\/change-manifests|docs\/validation|output|private-artifacts|userData|workspace-state|\.codex|\.claude|\.ssh|\.aws)(?:\/|$)|\.(?:sqlite(?:3)?|db)(?:$|[.-])|\.(?:har|log)$/i;
const credentialPath = /(?:^|\/)(?:\.env(?!\.example$)(?:\.|$)|credentials(?:\.json)?$|auth\.json$|runtime\.connections(?:\.json)?$|id_(?:rsa|ed25519)$)|\.(?:pem|p12|pfx|key|qdkey|wrapped)$/i;
const placeholderUser = /^(?:你的用户名|用户名|username|user|test|tester|demo|example|fixture|runner|runneradmin|alice|bob|\$\{?[^}]*\}?)$/i;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export function isApplicationPathAllowed(relative) {
  const normalized = relative.replaceAll('\\', '/').replace(/^\/+/, '');
  if (!normalized) return true;
  return APP_FILES.has(normalized) || APP_DIRS.has(normalized.split('/')[0]);
}
export function contentViolations(text) {
  const reasons = [];
  if (/"format"\s*:\s*"quandeck\.recovery\.v1"/.test(text) && /"value"\s*:\s*"[A-Za-z0-9+/]{43}="/.test(text)) reasons.push('recovery-key');
  const home = /(?:\/Users\/|\/home\/|[A-Z]:[\\/]+Users[\\/]+)([^\s/\\<>`"']+)/g;
  if ([...text.matchAll(home)].some(match => !placeholderUser.test(match[1]))) reasons.push('personal-home-path');
  if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{50,}|\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}|\bAKIA[A-Z0-9]{16}\b/.test(text)) reasons.push('credential-material');
  return reasons;
}
/** Identify exported runtime data by structure, even when the file was renamed.
 * Synthetic protocol/domain fixtures are only permitted in explicit test paths. */
export function containsProjectData(value) {
  const pending = [value];
  while (pending.length) {
    const item = pending.pop();
    if (!item || typeof item !== 'object') continue;
    if (!Array.isArray(item)) {
      if (typeof item.schema === 'string' && /^quandeck\.(?:collaboration\.export|project|workspace)\./.test(item.schema)) return true;
      if (Object.hasOwn(item, 'quandeck.projects.v1') || Object.hasOwn(item, 'runtime.runs') || Object.hasOwn(item, 'runtime.connections')) return true;
      if (item.schema === 1 && item.projects && typeof item.projects === 'object' && Array.isArray(item.agents)) return true;
      if (item.storage === 'project-partitions-v1' && Array.isArray(item.projectIds)) return true;
      if (item.project && typeof item.project.id === 'string' && (item.collaboration || item.tasks && item.sessions)) return true;
      if (typeof item.projectId === 'string' && typeof item.runId === 'string' && (typeof item.prompt === 'string' || Array.isArray(item.events))) return true;
    }
    pending.push(...Object.values(item).filter(child => child && typeof child === 'object'));
  }
  return false;
}
const isSyntheticFixture = file => /^(?:tests\/|scripts\/runtime\/fixtures\/)/.test(file);
async function pathsUnder(directory, prefix = '', skipVendor = false) {
  const result = [];
  for (const entry of await readdir(path.join(directory, prefix), { withFileTypes: true })) {
    const relative = path.posix.join(prefix, entry.name);
    if (skipVendor && relative === 'node_modules') continue;
    if (entry.isDirectory()) result.push(...await pathsUnder(directory, relative, skipVendor));
    else result.push(relative);
  }
  return result;
}
export async function scanFiles(directory, files, assets, { application = false } = {}) {
  const approved = new Map(assets.map(asset => [asset.path, asset.sha256]));
  const approvedHashes = new Set(approved.values());
  const violations = [];
  let checked = 0;
  for (const file of files) {
    if (application && !isApplicationPathAllowed(file)) violations.push({ path: file, reason: 'unexpected-application-file' });
    if (privatePath.test(file)) violations.push({ path: file, reason: 'private-runtime-or-evidence-file' });
    if (credentialPath.test(file)) violations.push({ path: file, reason: 'credential-file' });
    const location = path.resolve(directory, file);
    if (!location.startsWith(path.resolve(directory) + path.sep)) { violations.push({ path: file, reason: 'path-escape' }); continue; }
    const stat = await lstat(location);
    if (stat.isSymbolicLink()) { violations.push({ path: file, reason: 'unreviewed-symlink' }); continue; }
    checked++;
    const bytes = await readFile(location);
    if (MEDIA.test(file) && !(application ? approvedHashes.has(sha256(bytes)) : approved.get(file) === sha256(bytes))) violations.push({ path: file, reason: 'unreviewed-binary-asset' });
    if (TEXT.test(file) || path.basename(file) === '.env.example') {
      const text = bytes.toString('utf8');
      for (const reason of contentViolations(text)) violations.push({ path: file, reason });
      if ((application || !isSyntheticFixture(file)) && /^[\s\uFEFF]*[\[{]/.test(text)) {
        try { if (containsProjectData(JSON.parse(text.replace(/^\uFEFF/, '')))) violations.push({ path: file, reason: 'project-or-runtime-export' }); }
        catch { /* Source text is not necessarily a JSON document. */ }
      }
    }
  }
  return { ok: violations.length === 0, checkedFiles: checked, violations };
}
export async function auditRepository(root) {
  const listed = (...flags) => execFileSync('git', ['ls-files', '-z', ...flags], {cwd:root, encoding:'utf8'}).split('\0').filter(Boolean);
  // Local packages are built from the working tree. Check newly authored sources and omit files removed by a move.
  const removed = new Set(listed('--deleted'));
  const files = listed('--cached', '--others', '--exclude-standard').filter(file => !removed.has(file));
  const { assets } = JSON.parse(await readFile(path.join(root, 'scripts/release-assets.json'), 'utf8'));
  return scanFiles(root, files, assets);
}
export async function auditApplication(root, appDirectory) {
  const { assets } = JSON.parse(await readFile(path.join(root, 'scripts/release-assets.json'), 'utf8'));
  const entries = await readdir(appDirectory);
  const unexpected = entries.filter(entry => !APP_FILES.has(entry) && !APP_DIRS.has(entry));
  // Vendor SDK trees are managed by npm ci/prune, not by the first-party asset allowlist.
  // Preserve them intact; private state and credentials are still banned by path below.
  const files = await pathsUnder(appDirectory, '', true);
  const vendorFiles = (await pathsUnder(path.join(appDirectory, 'node_modules'))).map(file => `node_modules/${file}`);
  const result = await scanFiles(appDirectory, files, assets, { application: true });
  result.violations.push(...unexpected.map(file => ({ path: file, reason: 'unexpected-application-entry' })));
  result.violations.push(...vendorFiles.filter(file => privatePath.test(file) || credentialPath.test(file)).map(file => ({ path: file, reason: 'private-vendor-file' })));
  const required = ['main.mjs', 'preload.cjs', 'workdeck-core.mjs', 'agent-bridge.mjs', 'dist/index.html', 'runtime/driver.mjs'];
  for (const file of required) if (!files.includes(file)) result.violations.push({ path: file, reason: 'missing-runtime-file' });
  result.ok = result.violations.length === 0;
  result.vendorFiles = vendorFiles.length;
  return result;
}
export function requireClean(result, scope) {
  if (!result.ok) throw new Error(`Clean release rejected (${scope}): ${JSON.stringify(result.violations)}`);
  return { ok: true, checkedFiles: result.checkedFiles, ...(result.vendorFiles === undefined ? {} : { vendorFiles: result.vendorFiles }) };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  try {
    const repository = requireClean(await auditRepository(root), 'repository');
    console.log(JSON.stringify({ schema: 1, policyVersion: POLICY_VERSION, ok: true, repository }));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
