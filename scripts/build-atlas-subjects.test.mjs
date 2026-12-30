import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {checkSubjectIndex} from './build-atlas-subjects.mjs';

const root=new URL('../',import.meta.url);
const read=file=>readFileSync(new URL(file,root));
const json=file=>JSON.parse(read(file));

test('Windows checkouts may change newlines but cannot change or drop a photo subject',()=>{
  const lf=read('src/data/atlasSubjects.json').toString('utf8').replaceAll('\r\n','\n');
  const crlf=lf.replaceAll('\n','\r\n');
  checkSubjectIndex(lf);
  checkSubjectIndex(crlf);
  const rows=crlf.split('\r\n');
  assert.throws(()=>checkSubjectIndex(crlf.replace('["','["changed-')),/Refresh subject index/);
  assert.throws(()=>checkSubjectIndex(rows.toSpliced(1,1).join('\r\n')),/Refresh subject index/);
  assert.throws(()=>checkSubjectIndex(crlf.trimEnd()),/Refresh subject index/);
});

test('the offline subject index follows the shipped guides and credited landmark gallery',()=>{
  const stdout=execFileSync(process.execPath,['scripts/build-atlas-subjects.mjs','--check'],{cwd:fileURLToPath(root),encoding:'utf8'});
  const subjects=json('src/data/atlasSubjects.json');
  assert.equal(stdout.trim(),'Packaged photo subjects: '+subjects.length);
  const keys=new Set(subjects.map(([name,region])=>name+'|'+region));
  assert.equal(keys.size,subjects.length);
  const folder='ui/workbench/map/landmarks/';
  const catalog=json(folder+'catalog.json');
  assert.equal(subjects.filter(row=>!row[2]).length,catalog.length);
  for(const photo of catalog){
    assert.ok(photo.credit&&photo.license&&photo.licenseUrl&&photo.source,photo.label);
    assert.match(photo.source,/^https:\/\//u);
    assert.match(photo.licenseUrl,/^https:\/\//u);
    assert.match(photo.image,/^[a-z0-9-]+\.jpg$/u);
    assert.equal(read(folder+photo.image).readUInt16BE(),0xffd8,photo.label);
  }
});
