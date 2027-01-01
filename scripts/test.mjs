import { execFileSync } from 'node:child_process';
import { copyDomainModules } from './copy-domain-modules.mjs';
import { failureLocation } from './test-locations.mjs';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const temporary = mkdtempSync(path.join(tmpdir(), 'quandeck-domain-tests-'));
const run = args => execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit',
  // Compiled domain tests run outside the worktree. Resolve the same packages
  // as the app when a real save command imports shared preferences.
  env:args[0]?.startsWith(temporary) ? {...process.env,NODE_PATH:path.join(root,'node_modules')} : process.env });
const memoryOnly = process.argv.includes('--memory');
const actions = process.env.GITHUB_ACTIONS === 'true';
const reporters = actions ? [
  '--test-reporter=tap', '--test-reporter-destination=stdout',
  '--test-reporter=' + new URL('./test-locations.mjs', import.meta.url).href, '--test-reporter-destination=stderr',
] : [];

function testsIn(directory, extension) {
  return readdirSync(path.join(root, directory), {withFileTypes: true})
    .filter(entry => entry.isFile() && entry.name.endsWith('.test.' + extension))
    .map(entry => path.join(directory, entry.name))
    .sort();
}

try {
  run(['scripts/check-architecture.mjs']);
  const domainTests = memoryOnly ? [
    'memory-architecture','conversation-memory','temporary-conversation','chat-agent-handoff','request-routing','workspace-chat','ledger-autofill',
    'requirement-consistency','conversation-constraints','project-brief-agent-input','project-choices','project-outcome-save',
    'memory-consumption','dispatch-history','memory-workflow-regression','project-memory-governance','progress-project-memory',
    'schedule-project-memory','note-pages','note-formatting','slide-draft',
    'task-handoff','task-handoff-transfer','task-reply-history','runtime-data','master-dispatch','master-lifecycle','master-native','master-recovery','master-takeover','connected-handoff','parallel-task','automatic-routing','note-dispatch-scope','agent-decisions','task-input-delivery','trip-continuity',
    'trip-planning-flow','trip-pace','trip-photo-delivery','trip-catalog','trip-writeback','trip-place-capture','trip-route-maps','project-route-receipt','studio-flights','flight-choices','trip-bookings','trip-operations',
  ].map(name=>'tests/'+name+'.test.ts') : testsIn('tests', 'ts');
  run([require.resolve('typescript/bin/tsc'), '--target', 'ES2022', '--module', 'commonjs', '--moduleResolution', 'node',
    '--esModuleInterop', '--resolveJsonModule', '--skipLibCheck', '--outDir', temporary, 'src/integration/sessionMemory.d.ts', 'src/integration/scheduleCleanup.d.ts', 'src/integration/railStopName.d.ts', 'src/integration/travelQuery.d.ts', 'src/integration/travelTiming.d.ts', 'src/integration/tripMapLink.d.ts', 'src/integration/travelGlyphs.d.ts', ...domainTests]);
  copyDomainModules(root, temporary);
  for (const file of domainTests) {
    try { run([path.join(temporary, file.replace(/\.ts$/, '.js'))]); }
    catch (error) {
      if (actions) process.stderr.write(failureLocation(file));
      throw error;
    }
  }
  if(!memoryOnly) run(['--experimental-strip-types', '--test', ...reporters, ...testsIn('tests', 'mjs')]);
  const nativeTests = memoryOnly ? [
    'scripts/runtime/codex-conversations.test.mjs','scripts/runtime/native-conversations.test.mjs',
    'scripts/runtime/system-assistance.test.mjs','desktop/note-project-research.test.mjs','desktop/travel-studio.test.mjs',
    'desktop/travel-draft.test.mjs','desktop/travel-route-policy.test.mjs','desktop/travel-draft-fit.test.mjs','desktop/travel-agent-first.test.mjs',
    'desktop/travel-fusion.test.mjs','desktop/travel-place-enrichment.test.mjs','desktop/travel-mcp.test.mjs','desktop/map-service.test.mjs',
    'desktop/trip-guide.test.mjs','desktop/place-photo-match.test.mjs',
  ] : ['scripts', 'scripts/runtime', 'desktop'].flatMap(directory => testsIn(directory, 'mjs'));
  run(['--test', ...reporters, ...nativeTests]);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
