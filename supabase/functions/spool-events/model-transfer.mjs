// Apply only to bounded, compressible model files explicitly requested by the
// viewer. The stored data and ordinary downloads keep their original format.
export function eventModelTransfer(request, asset, file, headers) {
  const size = file.size ?? (file.body instanceof Blob ? file.body.size : undefined);
  const compression = request.method === 'GET' && /\.(glb|bin)$/i.test(asset || '') &&
    new URL(request.url).searchParams.get('transfer') === 'gzip' &&
    size >= 128 * 1024 && size <= 12 * 1024 * 1024 && typeof CompressionStream === 'function';
  if (!compression || !file.body) return file.body;
  const stream = file.body instanceof Blob ? file.body.stream() : file.body;
  headers.set('Content-Type', 'application/gzip');
  headers.delete('Content-Length');
  return stream.pipeThrough(new CompressionStream('gzip'));
}
