import test from 'node:test';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, symlink, rm, realpath, truncate } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { zipSync, strToU8 } from './app/node_modules/fflate/esm/index.mjs';
import { readDatasetWorkbook } from './app/office-preview.mjs';
import { createAttachmentPreview, decodeApplePhoto, parseAttachment, previewOutputAttachment, previewOwnedAttachment } from './app/attachment-preview.mjs';
const archive = files => Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([name, value]) => [name, strToU8(value)]))));
const docx = archive({ 'word/document.xml': '<w:document xmlns:w="w"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>旅行信息确认</w:t></w:r></w:p><w:p><w:r><w:t>预算 &amp; 行程 &lt;script&gt;</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>曼谷</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>2 天</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>' });
const xlsx = archive({
  'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="费用" r:id="rId1"/><sheet name="地点" r:id="rId2"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
  'xl/sharedStrings.xml': '<sst><si><t>机票</t></si></sst>',
  'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>5000</v></c><c r="D1"><f>SUM(C1:C2)</f><v>8000</v></c></row></sheetData></worksheet>',
  'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="2"><c r="A2" t="inlineStr"><is><t>芭提雅</t></is></c></row></sheetData></worksheet>',
});

test('dataset import retains cells outside preview limits, formulas and every sheet', () => {
  const records=Array.from({length:201}, (_,i)=>'<row r="'+(i+1)+'"><c r="AZ'+(i+1)+'" t="inlineStr"><is><t>记录 '+(i+1)+'</t></is></c></row>').join('');
  const bytes=archive({
    'xl/workbook.xml':'<workbook xmlns:r="r"><sheets><sheet name="第一页" r:id="r1"/><sheet name="第二页" r:id="r2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':'<worksheet><sheetData>'+records+'</sheetData></worksheet>',
    'xl/worksheets/sheet2.xml':'<worksheet><sheetData><row r="7"><c r="A7" t="s"><v>0</v></c><c r="C7"><f>10+3</f><v>13</v></c></row></sheetData></worksheet>',
    'xl/sharedStrings.xml':'<sst><si><r><t>奈良</t></r><r><t>井宿</t></r></si></sst>',
  });
  const result=readDatasetWorkbook(bytes);
  assert.deepEqual(result.map(s=>s.name),['第一页','第二页']);
  assert.equal(result[0].rows.length,201);
  assert.deepEqual(result[0].rows[200],{number:201,cells:[{ref:'AZ201',text:'记录 201'}]});
  assert.deepEqual(result[1].rows[0],{number:7,cells:[{ref:'A7',text:'奈良井宿'},{ref:'C7',text:'13',formula:'10+3'}]});
});

test('DOCX preview preserves headings, readable entities and tables without injecting markup', () => {
  const result = parseAttachment(docx, '信息.docx');
  assert.equal(result.kind, 'document'); assert.equal(result.blocks[0].kind, 'heading');
  assert.equal(result.blocks[1].text, '预算 & 行程 <script>');
  assert.deepEqual(result.blocks[2].rows, [['曼谷', '2 天']]);
});
test('XLSX preview preserves sheet names, sparse cells, strings and cached results without evaluating formulas', () => {
  const result = parseAttachment(xlsx, '行程.xlsx');
  assert.deepEqual(result.sheets.map(sheet => sheet.name), ['费用', '地点']);
  assert.deepEqual(result.sheets[0].rows[0].cells.map(cell => cell.text), ['机票', '', '5000', '8000']);
  assert.equal(result.sheets[0].rows[0].cells[3].formula, 'SUM(C1:C2)');
  assert.equal(result.sheets[1].rows[0].number, 2); assert.equal(result.sheets[1].rows[0].cells[0].text, '芭提雅');
});
test('Office parsers reject entity definitions and expanded archive resource bombs before rendering', () => {
  assert.throws(() => parseAttachment(archive({ 'word/document.xml': '<!DOCTYPE x [<!ENTITY x SYSTEM "file:///private/key">]><document/>' }), 'bad.docx'), /外部实体/);
  assert.throws(() => parseAttachment(archive({ 'word/document.xml': 'a'.repeat(11 * 1024 * 1024) }), 'large.docx'), /文档过大/);
  assert.throws(() => parseAttachment(Buffer.from('not a document'), 'bad.pdf'), /内容无效/);
});
test('Preview limits table dimensions and does not follow external spreadsheet relationships', () => {
  const data = archive({ 'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="remote" r:id="external"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="external" Target="https://example.com/private.xml" TargetMode="External"/></Relationships>' });
  assert.throws(() => parseAttachment(data, 'external.xlsx'), /没有可预览/);
  const rows = Array.from({ length: 220 }, (_, i) => `<row r="${i+1}"><c r="A${i+1}"><v>3</v></c><c r="ZZ${i+1}"><v>secret</v></c></row>`).join('');
  const limited = parseAttachment(archive({ 'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="many" r:id="r"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r" Target="worksheets/a.xml"/></Relationships>', 'xl/worksheets/a.xml': `<worksheet><sheetData>${rows}</sheetData></worksheet>` }), 'rows.xlsx');
  assert.equal(limited.sheets[0].rows.length, 200); assert.equal(limited.sheets[0].rows[0].cells.length, 1); assert.equal(limited.truncated, true);
});
test('Source attachments stay inside the exact run project; user-selected files are copied before sharing', async t => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'quandeck-preview-')); t.after(() => rm(base, { recursive: true, force: true }));
  const root = path.join(base, 'project'); await mkdir(root);
  const other = path.join(base, 'outside.docx'); await writeFile(other, docx);
  const service = createAttachmentPreview({ readRun: id => { if (id !== 'run') throw new Error('unknown run'); return { projectPath: root }; } });
  await assert.rejects(service.preview('run', other), /当前项目/);
  await assert.rejects(service.preview('run', '../outside.docx'), /当前项目/);
  await symlink(other, path.join(root, 'linked.docx')); await assert.rejects(service.preview('run', 'linked.docx'), /当前项目/);
  const [file] = await service.importFiles('run', [other]); assert.equal(file.name, 'outside.docx'); assert.ok(file.path.startsWith(await realpath(root) + path.sep));
  assert.deepEqual(await readFile(file.path), docx); assert.equal((await service.preview('run', file.path)).kind, 'document');
  await assert.rejects(service.importFiles('unknown', [other]), /unknown/);
});
test('an isolated run can preview its pinned native inputs and its own results only', async t => {
  const {prepareTaskFiles}=await import('./app/task-attachments.mjs');
  const temp=await realpath(await mkdtemp(path.join(os.tmpdir(),'quandeck-isolated-attachment-')));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const source=path.join(temp,'source'), directory=path.join(temp,'task');
  await Promise.all([mkdir(source),mkdir(directory)]);
  const binding={connectionId:'c',projectPath:source};
  const input={projectId:'project',taskId:'task',connectionId:'c',ids:['file']};
  const bytes=Buffer.from('original');
  const project={project:{id:'project'},tasks:{task:{attachments:[{id:'file',name:'input.md',size:bytes.length}]}},runtimeConnections:{agent:binding}};
  const pins=await prepareTaskFiles({attachment:()=>bytes},project,binding,input);
  const service=createAttachmentPreview({readRun:()=>({projectId:'project',projectPath:directory,taskWorkspace:{source,directory}}),readPreparedInputs:run=>pins});
  await writeFile(path.join(directory,'out.md'),'result');
  assert.equal((await service.preview('run','out.md')).text,'result');
  assert.equal((await service.preview('run',pins[0].path)).text,'original');
  assert.equal((await service.resolve('run',pathToFileURL(pins[0].path).href)).size,bytes.length);
  const sibling=path.join(path.dirname(pins[0].path),'sibling.md');
  await writeFile(sibling,bytes);
  await assert.rejects(service.preview('run',sibling),/当前项目/);
  await writeFile(pins[0].path,'altered');
  await assert.rejects(service.preview('run',pins[0].path),/派发时/);
  await assert.rejects(service.resolve('run',pins[0].path),/派发时/);
});
test('Selected files cannot escape through a symlinked attachment directory', async t => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'quandeck-preview-')); t.after(() => rm(base, { recursive: true, force: true }));
  const root = path.join(base, 'project'), other = path.join(base, 'other'); await mkdir(root); await mkdir(other);
  const source = path.join(base, 'note.txt'); await writeFile(source, 'hello'); await symlink(other, path.join(root, '.quandeck'));
  const service = createAttachmentPreview({ readRun: () => ({ projectPath: root }) });
  await assert.rejects(service.importFiles('run', [source]), /目录无效/);
});

test('Markdown attachment paths resolve encoded Unicode once while preserving literal percent filenames', async t => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'quandeck-preview-url-')); t.after(() => rm(base, { recursive: true, force: true }));
  const root = path.join(base, '示例项目'), directory = path.join(root, '图文资料'); await mkdir(directory, { recursive: true });
  const image = path.join(directory, '小窗 截图.png'), literal = path.join(directory, '进度%20完成.txt'), spaced = path.join(directory, '进度 完成.txt');
  await writeFile(image, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64'));
  await writeFile(literal, 'literal percent'); await writeFile(spaced, 'space');
  const service = createAttachmentPreview({ readRun: () => ({ projectPath: root }) });
  for (const value of [image, encodeURI(image), encodeURI(path.relative(root, image)), pathToFileURL(image).href]) {
    assert.equal((await service.preview('run', value)).kind, 'image');
    assert.equal((await service.resolve('run', value)).path, await realpath(image));
  }
  for (const value of [literal, encodeURI(literal), pathToFileURL(literal).href]) assert.equal((await service.preview('run', value)).text, 'literal percent');
  const percent = path.join(directory, '100%完成.txt'); await writeFile(percent, 'percent');
  assert.equal((await service.preview('run', percent)).text, 'percent');
  assert.equal((await service.preview('run', pathToFileURL(percent).href)).text, 'percent');
  const encodedOnce = path.join(root, '%E5%9B%BE.txt'); await writeFile(encodedOnce, 'not twice');
  assert.equal((await service.preview('run', pathToFileURL(encodedOnce).href)).text, 'not twice');
  await assert.rejects(service.preview('run', encodeURI(encodeURI(image))), { code: 'ENOENT' });
});

test('Encoded attachment URLs retain realpath boundaries and reject remote URLs and decoded escapes', async t => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'quandeck-preview-boundary-')); t.after(() => rm(base, { recursive: true, force: true }));
  const root = path.join(base, 'project'), other = path.join(base, '外部.txt'); await mkdir(root); await writeFile(other, 'outside');
  await symlink(other, path.join(root, '链接.txt'));
  const service = createAttachmentPreview({ readRun: () => ({ projectPath: root }) });
  for (const method of ['preview', 'resolve']) {
    for (const file of [encodeURI(other), pathToFileURL(other).href, '%2e%2e/%E5%A4%96%E9%83%A8.txt', encodeURI('链接.txt')]) await assert.rejects(service[method]('run', file), /当前项目/);
    for (const file of ['file://remote.invalid/project/file.txt', pathToFileURL(root).href + '/bad%2Ffile.txt', pathToFileURL(root).href + '/bad%00.txt', 'bad%00.txt', 'bad%20%broken.txt']) await assert.rejects(service[method]('run', file), /路径无效|链接无效/);
    await assert.rejects(service[method]('run', '%252e%252e/%E5%A4%96%E9%83%A8.txt'), { code: 'ENOENT' });
  }
});

test('Reveal works independently of preview format, decoding and size while retaining project boundaries', async t => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'quandeck-preview-reveal-')); t.after(() => rm(base, { recursive: true, force: true }));
  const root = path.join(base, 'project'); await mkdir(root);
  const legacy = path.join(root, 'old.doc'), large = path.join(root, 'large.pdf'), malformed = path.join(root, 'broken.docx');
  await writeFile(legacy, 'legacy Office'); await writeFile(large, '%PDF-1.4'); await truncate(large, 21 * 1024 * 1024); await writeFile(malformed, 'broken zip');
  const service = createAttachmentPreview({ readRun: () => ({ projectPath: root }) });
  for (const file of [legacy, large, malformed]) {
    assert.equal((await service.resolve('run', file)).path, await realpath(file));
    await assert.rejects(service.preview('run', file));
  }
  const outside = path.join(base, 'outside.doc'); await writeFile(outside, 'private');
  await assert.rejects(service.resolve('run', outside), /当前项目/);
  await symlink(outside, path.join(root, 'escape.doc')); await assert.rejects(service.resolve('run', 'escape.doc'), /当前项目/);
  await assert.rejects(service.resolve('run', root), /当前项目/);
  await mkdir(path.join(root, 'folder')); await assert.rejects(service.resolve('run', 'folder'), /普通文件/);
});

test('HTML is transported as inert source, while the renderer owns sanitization and sandboxing', () => {
  const html = '<h1>图文旅行</h1><script>throw new Error("must not execute")</script>';
  const result = parseAttachment(Buffer.from(html), '旅行.HTML');
  assert.equal(result.kind, 'html'); assert.equal(result.html, html);
  assert.throws(() => parseAttachment(Buffer.alloc(21 * 1024 * 1024), 'large.html'), /文件过大/);
});

test('Stored output previews bind project/output/file identity and saved metadata', async () => {
  const { previewOutputAttachment } = await import('./app/attachment-preview.mjs');
  const html = Buffer.from('<h1>保存的成果</h1>');
  let reads = 0;
  const snapshot = { project: { id: 'p' }, outputs: { out: { attachments: [{ id: 'f', name: 'guide.html', size: html.length }] } } };
  const store = { snapshot: id => id === 'p' ? snapshot : null, attachment: async (project, file) => { reads++; assert.equal(project, 'p'); assert.equal(file, 'f'); return html; } };
  assert.equal((await previewOutputAttachment(store, 'p', 'out', 'f')).kind, 'html');
  await assert.rejects(previewOutputAttachment(store, 'other', 'out', 'f'), /不存在/);
  await assert.rejects(previewOutputAttachment(store, 'p', 'other', 'f'), /不存在/);
  await assert.rejects(previewOutputAttachment(store, 'p', 'out', '../secret'), /不存在/);
  assert.equal(reads, 1);
  snapshot.outputs.out.attachments[0].size++;
  await assert.rejects(previewOutputAttachment(store, 'p', 'out', 'f'), /不一致/);
});

function publishedPreviewFixture() {
  const bytes = Buffer.from('<h1>Original</h1>');
  const receipt = { slotId: 'slot', contractRevision: 1, kind: 'file', format: 'html', attachmentId: 'f',
    fileName: 'published.html', bytes: bytes.length, contentHash: createHash('sha256').update(bytes).digest('hex'), verifiedAt: '2026-11-17T00:00:00Z' };
  const artifact = { id: 'artifact-v1', outputId: 'out', key: 'task', hash: 'artifact-body-hash', deliveryReceipts: [structuredClone(receipt)] };
  const version = { id: 'published-v1', sourcePins: [{ artifactId: artifact.id, artifactHash: artifact.hash, taskKey: artifact.key }],
    deliveryPublication: { scopeKey: 'project:p', items: [{ slotId: 'slot', artifactId: artifact.id,
      contract: { revision: 1, kind: 'file', format: 'html' }, receipt: structuredClone(receipt) }] } };
  // Native storage reloads JSON. The preview must not depend on in-memory object identity.
  const snapshot = JSON.parse(JSON.stringify({ project: { id: 'p' }, outputs: { out: { attachments: [{ id: 'f', name: 'current.html', size: bytes.length }] } },
    collaboration: { artifacts: [artifact] }, integration: { versions: [version] } }));
  const reference = { versionId: version.id, artifactId: artifact.id, slotId: receipt.slotId };
  let reads = 0, storedBytes = bytes;
  const store = { snapshot: id => id === 'p' ? snapshot : null, attachment: async (project, file) => {
    reads++; assert.equal(project, 'p'); assert.equal(file, 'f'); return storedBytes;
  } };
  return { snapshot, reference, store, bytes, reads: () => reads, replaceBytes: value => { storedBytes = value; } };
}

test('Published attachment preview survives current output edits and deletion using the frozen receipt', async () => {
  const { previewOutputAttachment } = await import('./app/attachment-preview.mjs');
  const f = publishedPreviewFixture();
  f.snapshot.outputs.out = { attachments: [{ id: 'replacement', name: 'changed.pdf', size: 999 }] };
  const edited = await previewOutputAttachment(f.store, 'p', 'out', 'f', f.reference);
  assert.equal(edited.name, 'published.html'); assert.equal(edited.html, f.bytes.toString());
  delete f.snapshot.outputs.out;
  // A later artifact for the same output cannot replace the exact published artifact.
  f.snapshot.collaboration.artifacts.push({ ...f.snapshot.collaboration.artifacts[0], id: 'artifact-v2', hash: 'new-body-hash', deliveryReceipts: [] });
  const deleted = await previewOutputAttachment(f.store, 'p', 'out', 'f', f.reference);
  assert.equal(deleted.html, f.bytes.toString()); assert.equal(f.reads(), 2);
  await assert.rejects(previewOutputAttachment(f.store, 'p', 'out', 'f'), /不存在/, 'ordinary previews still require a current output');
});

test('Published attachment identity is checked before reading any bytes and never falls back to current output', async () => {
  const { previewOutputAttachment } = await import('./app/attachment-preview.mjs');
  const f = publishedPreviewFixture();
  for (const reference of [null, {}, { ...f.reference, versionId: 'unknown' }, { ...f.reference, artifactId: 'other' },
    { ...f.reference, slotId: 'other' }, { ...f.reference, path: '/private/file' }]) {
    await assert.rejects(previewOutputAttachment(f.store, 'p', 'out', 'f', reference), /引用无效|不匹配/);
  }
  for (const args of [['other', 'out', 'f'], ['p', 'other', 'f'], ['p', 'out', 'other']]) {
    await assert.rejects(previewOutputAttachment(f.store, ...args, f.reference), /不存在|不匹配/);
  }
  const v = f.snapshot.integration.versions[0], artifact = f.snapshot.collaboration.artifacts[0];
  v.sourcePins[0].artifactHash = 'not-the-published-artifact';
  await assert.rejects(previewOutputAttachment(f.store, 'p', 'out', 'f', f.reference), /不匹配/);
  v.sourcePins[0].artifactHash = artifact.hash;
  artifact.deliveryReceipts[0].contentHash = '0'.repeat(64);
  await assert.rejects(previewOutputAttachment(f.store, 'p', 'out', 'f', f.reference), /不匹配/);
  f.snapshot.project.deletedAt = '2026-11-17T00:01:00Z';
  await assert.rejects(previewOutputAttachment(f.store, 'p', 'out', 'f', f.reference), /不存在/);
  assert.equal(f.reads(), 0);
});

test('Published attachment bytes must match both frozen length and SHA256, including same-length corruption', async () => {
  const { previewOutputAttachment } = await import('./app/attachment-preview.mjs');
  const f = publishedPreviewFixture();
  f.replaceBytes(Buffer.from('<h1>Modified</h1>'));
  assert.equal(Buffer.byteLength('<h1>Modified</h1>'), f.bytes.length);
  await assert.rejects(previewOutputAttachment(f.store, 'p', 'out', 'f', f.reference), /校验失败/);
  f.replaceBytes(Buffer.from('short'));
  await assert.rejects(previewOutputAttachment(f.store, 'p', 'out', 'f', f.reference), /不一致/);
  f.replaceBytes(f.bytes);
  assert.equal((await previewOutputAttachment(f.store, 'p', 'out', 'f', f.reference)).kind, 'html');
});

test('discussion picture preview resolves exact persisted card and task attachment', async () => {
  const { previewDiscussionAttachment } = await import('./app/attachment-preview.mjs');
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
  const project = {project:{id:'p'},tasks:{t:{attachments:[{id:'photo',name:'photo.png',type:'image/png',size:bytes.length}]}},ideaPlans:{plan:{taskId:'t',discussion:{conclusions:[{id:'c',visualBlocks:[{id:'b',image:{attachmentId:'photo'}}]}]}}}};
  let reads=0; const service={snapshot:async id=>id==='p'?project:null,attachment:async()=>{reads++;return bytes;}};
  assert.equal((await previewDiscussionAttachment(service,'p','plan','c','b')).kind,'image');
  for (const args of [['other','plan','c','b'],['p','plan','other','b'],['p','plan','c','other']]) await assert.rejects(previewDiscussionAttachment(service,...args));
  assert.equal(reads,1,'invalid bindings cannot read stored bytes');
});

test('Office previews keep embedded covers and show PowerPoint pages in declared order', () => {
  const picture = Uint8Array.from([137,80,78,71,13,10,26,10,0,1,2,3]);
  const pages = '<p:presentation xmlns:p="urn:ppt" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId r:id="two" id="257"/><p:sldId id="256" r:id="one"/></p:sldIdLst></p:presentation>';
  const slide = text => strToU8('<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>'+text+'</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>');
  const pptx = Buffer.from(zipSync({'ppt/presentation.xml':strToU8(pages), 'ppt/_rels/presentation.xml.rels':strToU8('<Relationships><Relationship Id="one" Target="slides/slide1.xml"/><Relationship Id="two" Target="slides/slide2.xml"/></Relationships>'), 'ppt/slides/slide1.xml':slide('结束'), 'ppt/slides/slide2.xml':slide('开场'), 'docProps/thumbnail.png':picture}));
  const result = parseAttachment(pptx, '图文手册.pptx');
  assert.equal(result.kind,'slides');
  assert.deepEqual(result.slides,[['开场'],['结束']]);
  assert.deepEqual(result.cover.bytes,picture);
});

test('笔记预览按原笔记查找文件，读取已保存内容', async () => {
  const { previewKnowledgeAttachment } = await import('./app/attachment-preview.mjs');
  const file = { id: 'brief', name: '小组行程.docx', size: docx.length };
  const readLibrary = () => ({ notes: [{ id: 'trip', attachments: [file] }, { id: 'other', attachments: [] }] });
  const deps = {readLibrary, readBytes: async id => { assert.equal(id, 'brief'); return docx; }};
  const preview = await previewKnowledgeAttachment(deps, 'trip', 'brief');
  assert.equal(preview.kind, 'document');
  assert.equal(preview.blocks[0].text, '旅行信息确认');
  await assert.rejects(previewKnowledgeAttachment({...deps, readBytes: assert.fail}, 'other', 'brief'), /这篇笔记/);
  await assert.rejects(previewKnowledgeAttachment({...deps, readBytes: async () => Buffer.alloc(0)}, 'trip', 'brief'), /记录不一致/);
});

test('旧 Office 缩略图通过临时副本读取，成功或失败后均清除', async () => {
  const { previewKnowledgeAttachment } = await import('./app/attachment-preview.mjs');
  const readLibrary = () => ({notes:[{id:'one',attachments:[{id:'sheet',name:'行程.xls',size:4}]}]});
  const readBytes = async () => Buffer.from('data');
  for (const fail of [false,true]) {
    let temporary;
    const thumbnail = async file => {
      temporary = file;
      assert.equal(path.extname(file), '.xls');
      assert.equal((await readFile(file)).toString(), 'data');
      if (fail) throw Error('无法读取缩略图');
      return Uint8Array.of(1);
    };
    const operation = previewKnowledgeAttachment({readLibrary,readBytes,thumbnail}, 'one', 'sheet');
    if (fail) await assert.rejects(operation, /无法读取/);
    else assert.equal((await operation).kind, 'image');
    await assert.rejects(readFile(temporary), {code:'ENOENT'});
  }
});

test('An outcome file is readable from its original note and cannot be opened through another note', async () => {
  const {previewKnowledgeAttachment}=await import('./app/attachment-preview.mjs');
  const bytes=Buffer.from('已确认的两组数据');
  const file={id:'received',name:'钉选材料.txt',type:'text/plain',size:bytes.length};
  const library={notes:[{id:'original',attachments:[],todos:[{outcome:{files:[file]}}]}, {id:'other',attachments:[]}]};
  const service={readLibrary:()=>library,readBytes:id=>{assert.equal(id,file.id);return bytes;}};
  assert.equal((await previewKnowledgeAttachment(service,'original',file.id)).text,bytes.toString());
  await assert.rejects(previewKnowledgeAttachment(service,'other',file.id),/未找到/);
});

test('dataset attachments are scoped to a node, including saved template copies', async () => {
  const {previewKnowledgeAttachment}=await import('./app/attachment-preview.mjs');
  const bytes=Buffer.from('大阪,京都');
  const file={id:'file-data',name:'table.csv',type:'text/csv',size:bytes.length};
  const board={nodes:[{noteId:'data',dataset:{sources:[{id:'source',kind:'file',file}]}}],links:[]};
  const service={readLibrary:()=>({notes:[],methodTemplates:[{id:'template',board}]}),readBytes:async()=>bytes};
  assert.equal((await previewKnowledgeAttachment(service,'data',file.id)).text,'大阪,京都');
  await assert.rejects(previewKnowledgeAttachment({...service,readBytes:assert.fail},'other',file.id),/未找到/);
});

test('monitor source preview reads only the pinned artifact and verifies its file hash',async()=>{
  const file={id:'source',name:'excerpt.ts',type:'text/plain',size:3,sha256:createHash('sha256').update('abc').digest('hex')};
  const artifact={id:'art',key:'task',hash:'v-hash',attachments:[file]};
  const reference={kind:'review',artifactId:'art',scope:'task',hash:'v-hash'};
  let bytes=Buffer.from('abc'),reads=0;
  const reader={snapshot:async()=>({project:{id:'p'},collaboration:{artifacts:[artifact]}}),attachment:async()=>{reads++;return bytes;}};
  await assert.rejects(previewOutputAttachment(reader,'p','','source',{...reference,hash:'old'}));
  assert.equal(reads,0);
  assert.equal((await previewOutputAttachment(reader,'p','','source',reference)).text,'abc');
  bytes=Buffer.from('xyz');
  await assert.rejects(previewOutputAttachment(reader,'p','','source',reference),/校验/);
});

test('macOS decodes HEIC originals into thumbnail PNGs and verifies file ownership metadata', {skip:process.platform!=='darwin'}, async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'quandeck-heic-test-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const bmp=path.join(directory,'fixture.bmp'),heic=path.join(directory,'fixture.heic');
  const width=800,height=450,bitmap=Buffer.alloc(54+width*height*3,0);
  bitmap.write('BM');bitmap.writeUInt32LE(bitmap.length,2);bitmap.writeUInt32LE(54,10);
  bitmap.writeUInt32LE(40,14);bitmap.writeUInt32LE(width,18);bitmap.writeUInt32LE(height,22);
  bitmap.writeUInt16LE(1,26);bitmap.writeUInt16LE(24,28);
  bitmap.fill(127,54);
  await writeFile(bmp,bitmap);
  execFileSync('/usr/bin/sips',['-s','format','heic',bmp,'--out',heic]);
  const bytes=await readFile(heic),sha256=createHash('sha256').update(bytes).digest('hex');
  const file={name:'fixture.HEIC',type:'image/heic',size:bytes.length,sha256};
  const preview=await previewOwnedAttachment(file,bytes,source=>decodeApplePhoto(source,source+'.png',420,'png'),{imageThumbnail:true});
  assert.equal(preview.mime,'image/png');
  assert.equal(Buffer.from(preview.bytes).readUInt32BE(16),420);
  await assert.rejects(previewOwnedAttachment({...file,sha256:'0'.repeat(64)},bytes,()=>assert.fail('corrupt data must not reach the decoder')),/校验失败/);
});

test('confirmed trip art belongs to its analysis note across day items and saved ideas', async () => {
  const {previewKnowledgeAttachment,knowledgeAttachment}=await import('./app/attachment-preview.mjs');
  const bytes=Buffer.from('89504e470d0a1a0a','hex');
  const file={id:'delivery-abc',type:'image/png',name:'route-atlas-example.png',size:bytes.length};
  const item={routeAtlas:{artwork:{version:1,noteId:'analysis',file}}};
  const other={id:'other',projectTripPlan:{ideas:[item]}};
  for (const plan of [{ideas:[item]}, {days:[{items:[item]}]}]) {
    const library={notes:[other,{id:'analysis',projectTripPlan:plan}]};
    const deps={readLibrary:()=>library,readBytes:async()=>bytes};
    const preview=await previewKnowledgeAttachment(deps,'analysis',file.id);
    assert.equal(preview.kind,'image');
    assert.deepEqual(Buffer.from(preview.bytes),bytes);
    await assert.rejects(previewKnowledgeAttachment({...deps,readBytes:assert.fail},'other',file.id),/未找到/);
    assert.equal(knowledgeAttachment(library,undefined,file.id),file);
  }
});

test('local route illustrations are decoded as passive SVG images', () => {
  const svg = Buffer.from('<?xml version="1.0"?>\n<!-- route -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 30"><path d="M0 10h80"/></svg>');
  const result = parseAttachment(svg, '路线示意图.svg');
  assert.equal(result.kind, 'image');
  assert.equal(result.mime, 'image/svg+xml');
  assert.deepEqual(Buffer.from(result.bytes),svg);
  assert.throws(()=>parseAttachment(Buffer.from('<html>unrelated</html>'),'路线示意图.svg'), /内容无效/);
});

test('a production archive can be read only through its owning note and verified file',async()=>{
  const {knowledgeAttachment,previewKnowledgeAttachment}=await import('./app/attachment-preview.mjs');
  const {createHash}=await import('node:crypto');
  for(const format of ['md','html']){
    const bytes=Buffer.from(format==='md'?'# 确认过的文案':'<h1>确认过的文案</h1>');
    const file={id:'written',name:'材料-v1.'+format,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
    const saved={id:'owned',studio:{work:{production:{editions:[{id:file.id,format,file}]}}}};
    const library={notes:[{id:'other'},saved]};
    const deps={readLibrary:()=>library,readBytes:async()=>bytes};
    assert.equal(knowledgeAttachment(library,undefined,file.id),file);
    const preview=await previewKnowledgeAttachment(deps,'owned',file.id);
    assert.equal(preview.html??preview.text,bytes.toString());
    await assert.rejects(previewKnowledgeAttachment(deps,'other',file.id),/未找到/);
    await assert.rejects(previewKnowledgeAttachment({...deps,readBytes:async()=>Buffer.alloc(bytes.length)},'owned',file.id),/校验失败/);
    saved.studio.work.production.editions.length=0;
    assert.equal(knowledgeAttachment(library,undefined,file.id)==null,true);
  }
});

import {pixel,slidesFixture} from '../tests/fixtures/slide-deck.mjs';
test('slides keep reading order and inherited positions without external or active content',()=>{
  const value=parseAttachment(slidesFixture(),'春季提案.pptx');
  assert.deepEqual(value.slides,[['一把椅子的诞生','用一块旧木料，做一件带得走的作品。'],['讲师安排','讲师先演示，随后分组练习。']]);
  assert.equal(value.pictures.length,1);
  assert.equal(value.frames.length,2);
  const first=value.frames[0];
  assert.equal(first.background,'#F2F5FB');
  assert.equal(first.layers.filter(l=>l.kind==='picture').length,1);
  assert.equal(first.layers[1].text,value.slides[0][0]);
  assert.equal(first.layers[1].x,68/960);
  assert.equal(first.layers[1].color,'#17294A');
  assert.ok(!JSON.stringify(value).includes('example.invalid'));
});
test('image archives only expose bounded static pages in natural order',()=>{
  const parse=entries=>parseAttachment(Buffer.from(zipSync(entries)),'页面.zip');
  const deck=parse({'展览/第10页.png':pixel,'展览/第2页.png':pixel,'__MACOSX/._bad.png':pixel,'preview.html':strToU8('<script>fake</script>')});
  assert.deepEqual(deck.pictures.map(p=>p.name),['第2页.png','第10页.png']);
  assert.equal(deck.kind,'slides');
  assert.deepEqual(deck.slides,[[],[]]);
  assert.throws(()=>parse({'../outside.png':pixel}),/路径无效/);
  assert.throws(()=>parse({'fake.png':strToU8('<script>throw Error()</script>')}),/图片无法读取/);
  assert.throws(()=>parse({'alone.pdf':pixel}),/没有可读取/);
  assert.throws(()=>parse(Object.fromEntries(Array.from({length:81},(_,i)=>[i+'.png',pixel]))),/80 页/);
});
test('oversized offline slides return only embedded static images, ordinary HTML keeps its original limit',()=>{
  const src='data:image/png;base64,'+pixel.toString('base64');
  const parse=html=>parseAttachment(Buffer.concat([Buffer.from(html),Buffer.alloc(20*1024*1024,32)]),'离线放映.html');
  const value=parse('<img src="'+src+'"/><script>throw Error()</script><img src="'+src+'"/>');
  assert.equal(value.kind,'slides');
  assert.equal(value.pictures.length,2);
  assert.equal(value.html,undefined);
  assert.throws(()=>parse('<img src="'+src+'"/>'),/文件过大/);
});
