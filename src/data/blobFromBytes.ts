/** Blob snapshots its input. Pass a view of the exact byte range instead of
 * cloning it first. Shared buffers require a private copy for the Blob API. */
export function blobFromBytes(bytes: Uint8Array, type = ''): Blob {
  const part = bytes.buffer instanceof ArrayBuffer
    ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : new Uint8Array(bytes);
  return new Blob([part], {type});
}
