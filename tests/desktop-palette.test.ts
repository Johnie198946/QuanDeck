import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {nextCoverColor, projectFolderColor} from '../ui/workbench/projectCoverColors';
import type {Snapshot} from '../src/data/types';

const css = readFileSync('src/index.css', 'utf8');
function swatch(name: string) {
  const match = css.match(new RegExp('--qd-' + name + ':\\s*(#[a-f0-9]{6});', 'i'));
  assert.ok(match, 'Missing swatch ' + name);
  return match[1].toLowerCase();
}

function luminance(hex: string) {
  const [r,g,b] = [1,3,5].map(i => {
    const v = parseInt(hex.slice(i,i+2),16)/255;
    return v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4;
  });
  return .2126*r + .7152*g + .0722*b;
}

// Text appears on paper and on the corresponding status surface. Light
// animation stops and hairlines are intentionally not used as body text.
for (const name of ['blue','violet','success','danger']) {
  for (const surface of ['#ffffff',swatch(name+'-soft')]) {
    const contrast = (luminance(surface)+.05)/(luminance(swatch(name))+.05);
    assert.ok(contrast >= 4.5, name+' on '+surface+' has contrast '+contrast);
  }
}

// A suggested colour must not consume the old personal cover choices.
const automatic = new Set([swatch('blue'),swatch('violet'),'#5c7c9e','#8c7799']);
assert.equal(nextCoverColor([]),swatch('blue'));
const first = {project:{id:'first',color:nextCoverColor([])}} as Snapshot;
assert.equal(nextCoverColor([first]),swatch('violet'));
for (let i=0;i<48;++i) assert.ok(automatic.has(projectFolderColor('folder-'+i)));
for (const color of ['#ac4836','#5d8974','#b48d42']) {
  assert.equal(nextCoverColor([],color),color);
  assert.equal(projectFolderColor('folder',color.toUpperCase()),color);
}
