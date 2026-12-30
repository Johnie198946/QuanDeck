import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const root=new URL('../',import.meta.url);
const read=file=>readFileSync(new URL(file,root));
const json=file=>JSON.parse(read(file));

test('the offline subject index follows the shipped guides and credited landmark gallery',()=>{
  execFileSync(process.execPath,['scripts/build-atlas-subjects.mjs','--check'],{cwd:fileURLToPath(root)});
  const subjects=json('src/data/atlasSubjects.json');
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
