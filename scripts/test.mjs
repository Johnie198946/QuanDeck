import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const temporary = mkdtempSync(path.join(tmpdir(), 'quandeck-domain-tests-'));
const run = args => execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit' });

function testsIn(directory, extension) {
  return readdirSync(path.join(root, directory), {withFileTypes: true})
    .filter(entry => entry.isFile() && entry.name.endsWith('.test.' + extension))
    .map(entry => path.join(directory, entry.name))
    .sort();
}

try {
  run(['scripts/check-architecture.mjs']);
  const domainTests = testsIn('tests', 'ts');
  run([require.resolve('typescript/bin/tsc'), '--target', 'ES2022', '--module', 'commonjs', '--moduleResolution', 'node',
    '--esModuleInterop', '--resolveJsonModule', '--skipLibCheck', '--outDir', temporary, 'src/integration/scheduleCleanup.d.ts', ...domainTests]);
  // TypeScript does not copy the pure JS module shared with desktop recovery.
  mkdirSync(path.join(temporary, 'desktop/app'), { recursive:true });
  copyFileSync(path.join(root, 'desktop/app/schedule-cleanup.mjs'), path.join(temporary, 'desktop/app/schedule-cleanup.mjs'));
  for (const file of domainTests) run([path.join(temporary, file.replace(/\.ts$/, '.js'))]);
  run(['--experimental-strip-types', '--test', ...testsIn('tests', 'mjs')]);
  const nativeTests = ['scripts', 'scripts/runtime', 'desktop'].flatMap(directory => testsIn(directory, 'mjs'));
  run(['--test', ...nativeTests]);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
