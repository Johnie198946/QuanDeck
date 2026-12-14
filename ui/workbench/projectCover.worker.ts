self.onmessage = async ({data: file}: MessageEvent<File>) => {
  try {
    const bitmap = await createImageBitmap(file);
    let canvas: OffscreenCanvas;
    try {
      const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
      canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw Error('Unable to prepare cover');
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    } finally {
      bitmap.close();
    }
    self.postMessage(await canvas.convertToBlob({type:'image/webp',quality:.81}));
  } catch {
    self.postMessage(null);
  }
};
