// Repeating CSS backdrops can extend beyond both viewport captures. Resolve
// only small, static, solid images already loaded by this page. Never make a
// network request, follow a redirect or send a request to a service worker.
globalThis.pageContrast ??= {};
globalThis.pageContrast.solidImages = async function (targets) {
  const tiles = new Map();
  if (!globalThis.ImageDecoder || navigator.serviceWorker?.controller) return tiles;
  const urls = new Set(performance.getEntriesByType('resource').map(r => r.name));
  if (!urls.size) return tiles;
  const candidates = new Map();
  for (const el of targets.backdropOwners()) {
    const style = getComputedStyle(el);
    if (!['repeat-y', 'repeat-x', 'repeat'].includes(style.backgroundRepeat)) continue;
    const image = style.backgroundImage;
    const url = /^url\("([^"]+)"\)$/.exec(image)?.[1];
    if (url && urls.has(url) && url.startsWith(location.origin + '/')) candidates.set(image, url);
    if (candidates.size >= 12) break;
  }
  async function read(image, url) {
    let decoder, frame;
    try {
      const response = await fetch(url, {
        cache: 'only-if-cached',
        mode: 'same-origin',
        redirect: 'error',
        signal: AbortSignal.timeout(500)
      });
      const type = response.headers.get('Content-Type')?.split(';')[0];
      const length = Number(response.headers.get('Content-Length'));
      if (
        !response.ok ||
        !['image/gif', 'image/png'].includes(type) ||
        !length ||
        length > 262144 ||
        response.headers.has('Content-Encoding') ||
        (response.headers.has('Vary') &&
          response.headers.get('Vary').toLowerCase() !== 'accept-encoding') ||
        response.headers.has('Content-DPR')
      )
        return;
      const data = await response.arrayBuffer();
      if (data.byteLength !== length) return;
      const view = new DataView(data);
      const gif = type === 'image/gif';
      const width = gif ? view.getUint16(6, true) : view.getUint32(16);
      const height = gif ? view.getUint16(8, true) : view.getUint32(20);
      if (!width || !height || width * height > 262144) return;
      decoder = new ImageDecoder({ type, data });
      await decoder.tracks.ready;
      if (decoder.tracks.selectedTrack.frameCount !== 1) return;
      frame = (await decoder.decode()).image;
      if (frame.displayWidth !== width || frame.displayHeight !== height) return;
      const ctx = new OffscreenCanvas(width, height).getContext('2d');
      ctx.drawImage(frame, 0, 0);
      const pixels = ctx.getImageData(0, 0, width, height).data;
      const words = new Uint32Array(pixels.buffer);
      if (pixels[3] !== 255 || !words.every(v => v === words[0])) return;
      tiles.set(image, { width, height, color: [pixels[0], pixels[1], pixels[2], 1] });
    } catch {
      // Cache misses, policy blocks and unsupported formats retain manual review.
    } finally {
      frame?.close();
      decoder?.close();
    }
  }
  await Promise.all(Array.from(candidates, ([image, url]) => read(image, url)));
  return tiles;
};
