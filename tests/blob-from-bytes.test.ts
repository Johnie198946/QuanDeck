import assert from 'node:assert/strict';
import {blobFromBytes} from '../src/data/blobFromBytes';

async function check(storage: Uint8Array) {
  storage.set([98, 99, 1, 2, 3, 100, 101]);
  const slice = storage.subarray(2, 5);
  const blob = blobFromBytes(slice, 'image/png');
  assert.equal(blob.type, 'image/png');
  assert.equal(blob.size, 3);
  assert.deepEqual([...storage], [98, 99, 1, 2, 3, 100, 101]);
  storage.fill(0);
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [1, 2, 3]);
  assert.equal(blobFromBytes(slice.subarray(0, 0)).size, 0);
  assert.equal(blobFromBytes(slice).type, '');
}

Promise.all([check(new Uint8Array(7)), check(new Uint8Array(new SharedArrayBuffer(7))), check(Buffer.from(new Uint8Array(7)))])
  .then(() => console.log('Preview bytes preserve the requested range, content snapshot and MIME type.'))
  .catch(error => { console.error(error); process.exitCode = 1; });
