import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import test from 'node:test';

const directory = new URL('../src/assets/journey-ink/', import.meta.url);

test('guide title font keeps the supplied repertoire in disjoint, small downloads', () => {
  const css = readFileSync(new URL('journey-ink.css', directory), 'utf8');
  const remaining = new Set(readdirSync(directory).filter(name => name.endsWith('.ttf')));
  const supported = new Set();
  let bytes = 0;
  for (const [face] of css.matchAll(/@font-face\s*\{[^}]+\}/g)) {
    const name = /url\(["']?([\w.-]+\.ttf)/.exec(face)?.[1];
    assert.ok(remaining.delete(name), 'unknown or repeated file ' + name);
    const size = statSync(new URL(name, directory)).size;
    assert.ok(size > 0 && size <= 2 * 1024 ** 2, name);
    bytes += size;
    const ranges = /unicode-range:\s*([^;]+)/.exec(face)[1];
    for (const range of ranges.split(',')) {
      const [, start, end = start] = /^U\+([A-F\d]+)(?:-([A-F\d]+))?$/i.exec(range.trim());
      for (let code = parseInt(start,16); code <= parseInt(end,16); code++) {
        assert.ok(!supported.has(code), 'overlapping range ' + range);
        supported.add(code);
      }
    }
  }
  assert.deepEqual([...remaining], []);
  assert.ok(bytes <= 150 * 1024 ** 2);
  // Compare the sorted characters of the original 26 fonts, independently
  // of how they are partitioned. Includes the nine private-use ligatures.
  const characters = String.fromCodePoint(...[...supported].sort((a,b) => a-b));
  assert.equal(supported.size, 9378);
  assert.equal(createHash('sha256').update(characters).digest('hex'),
    '1af655b2c4f03c8adcaf2267252a5a7b41bd1101cd17476c6a8ae2c1a88c6bef');
});
