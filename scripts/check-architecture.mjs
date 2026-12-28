import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import {APP_FILES} from './clean-release.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const failures = [];
function files(directory, extensions, recursive = true) {
  return fs.readdirSync(path.join(root, directory), {withFileTypes: true}).flatMap(entry => {
    const name = path.posix.join(directory, entry.name);
    if (entry.isDirectory() && recursive && entry.name !== 'node_modules') return files(name, extensions);
    return entry.isFile() && extensions.includes(path.extname(name)) ? [name] : [];
  });
}
function syntax(file) {
  return ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, false,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS);
}
function visit(node, fn) {
  fn(node);
  ts.forEachChild(node, child => visit(child, fn));
}
function resolvedPath(file, spec) {
  if (spec.startsWith('@/')) return 'src/' + spec.slice(2);
  if (spec.startsWith('.')) return path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
}

const sources = [...files('src', ['.ts','.tsx']), ...files('ui', ['.ts','.tsx'])].filter(file => !file.endsWith('.d.ts'));
const graph = new Map(sources.map(file => [file, new Set()]));
for (const file of sources) {
  // Type-only dependencies also respect the direction of the domain boundary.
  for (const {fileName} of ts.preProcessFile(read(file), true, true).importedFiles) {
    const target = resolvedPath(file, fileName);
    if (!target) continue;
    if (file.startsWith('src/data/') && /^(ui\/|src\/components\/)/.test(target)) {
      failures.push(file + ' depends on renderer module ' + target);
    }
    if (/^src\/data\/(maps|projections)\//.test(file) && target === 'src/data/knowledgeStore') {
      failures.push(file + ' imports mutable note storage. Pass the saved library into the projection.');
    }
    const dependency = [target, target + '.ts', target + '.tsx', target + '/index.ts', target + '/index.tsx'].find(name => graph.has(name));
    if (dependency) graph.get(file).add(dependency);
  }
}

// Components may preview the same decision as submit. Do not independently
// infer a channel, a draft action, or a photo purpose from the surface's text.
const intakeInternals=new Set(['requestedChannel','requestedEdition','writingIntent','photoPurpose','routeRequest','selectMethod']);
for(const file of sources){
  if(!/^(ui\/|src\/components\/)/.test(file)||!read(file).match(/requestedChannel|requestedEdition|writingIntent|photoPurpose|routeRequest|selectMethod/))continue;
  for(const node of syntax(file).statements){
    if(!ts.isImportDeclaration(node))continue;
    const target=resolvedPath(file,node.moduleSpecifier.text);
    if(!target?.startsWith('src/data/'))continue;
    const names=node.importClause?.namedBindings;
    if(names&&ts.isNamedImports(names))for(const spec of names.elements){
      const name=spec.propertyName?.text??spec.name.text;
      if(intakeInternals.has(name))failures.push(file+' imports '+name+' directly. Use studioInput or projectRequest for the full decision.');
    }
  }
}

const invoked = new Set();
const registered = new Set();
const exposed = new Set();
const nativeFiles = files('desktop/app', ['.mjs', '.cjs'], false)
  .filter(file => !['agent-bridge.mjs', 'workdeck-core.mjs'].includes(path.basename(file))); // generated at package time
for (const file of nativeFiles) {
  if (!APP_FILES.has(path.basename(file))) failures.push('Native module missing from package manifest: ' + file);
}
function bridgeMembers(expression) {
  if (ts.isParenthesizedExpression(expression)) return bridgeMembers(expression.expression);
  if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
    return bridgeMembers(expression.right);
  if (!ts.isObjectLiteralExpression(expression)) {
    failures.push('Unresolved preload bridge member group: ' + ts.SyntaxKind[expression.kind]);
    return;
  }
  for (const member of expression.properties) {
    if (ts.isSpreadAssignment(member)) bridgeMembers(member.expression);
    else if (member.name?.text) exposed.add(member.name.text);
  }
}
for (const file of nativeFiles) {
  const tree = syntax(file);
  visit(tree, node => {
    if (!ts.isCallExpression(node)) return;
    const call = node.expression.getText(tree);
    const channel = node.arguments[0];
    if (call === 'contextBridge.exposeInMainWorld' && channel?.text === 'quandeckDesktop') bridgeMembers(node.arguments[1]);
    if (!channel || !ts.isStringLiteral(channel)) return;
    if (call === 'ipcRenderer.invoke' || call === 'ipcRenderer.sendSync') invoked.add(channel.text);
    if (call === 'handle' || call === 'ipcMain.handle' || call === 'ipcMain.on') {
      if (registered.has(channel.text)) failures.push('Duplicate IPC handler: ' + channel.text);
      registered.add(channel.text);
    }
  });
}
for (const channel of invoked) if (!registered.has(channel)) failures.push('IPC without a handler: ' + channel);
for (const channel of registered) if (!invoked.has(channel)) failures.push('IPC without a preload caller: ' + channel);

const hostFile = path.join(root, 'src/integration/desktop.ts');
const hostProgram = ts.createProgram([hostFile], {moduleResolution: ts.ModuleResolutionKind.Bundler, module: ts.ModuleKind.ESNext, skipLibCheck: true});
const hostDeclaration = hostProgram.getSourceFile(hostFile).statements.find(node => ts.isInterfaceDeclaration(node) && node.name.text === 'DesktopHost');
const declared = new Set(hostProgram.getTypeChecker().getTypeAtLocation(hostDeclaration).getProperties().map(symbol => symbol.name));
for (const name of exposed) if (!declared.has(name)) failures.push('Preload method missing from DesktopHost: ' + name);
for (const name of declared) if (!exposed.has(name)) failures.push('DesktopHost method missing from preload: ' + name);

if (process.argv.includes('--inventory')) {
  const seen = new Set();
  function walk(file) {
    if (seen.has(file)) return;
    seen.add(file);
    for (const dependency of graph.get(file) ?? []) walk(dependency);
  }
  walk('src/main.tsx');
  walk('src/data/desktopCore.ts');
  // A missing static path is a review candidate. Deletion requires checking build, dynamic and test entrypoints.
  const modulesIn = prefix => sources.filter(file => file.startsWith(prefix)).length;
  console.log(JSON.stringify({typedModules: sources.length, domainModules: modulesIn('src/data/'),
    projections: modulesIn('src/data/projections/'), mapModels: modulesIn('src/data/maps/'),
    nativeModules: nativeFiles.length, ipcChannels: registered.size,
    hostMethods: declared.size, outsideStaticEntryGraph: sources.filter(file => !seen.has(file)).sort()}, null, 2));
}
if (failures.length) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
} else if (!process.argv.includes('--inventory')) console.log('Architecture check passed · ' + sources.length + ' renderer/domain modules · ' + registered.size + ' IPC channels · ' + declared.size + ' host methods');
