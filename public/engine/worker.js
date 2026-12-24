import { startEngine } from './engine.js';

const VERSION = new URL(self.location.href).search;
async function read(name) {
  const packed = name === 'compiler.wasm';
  const res = await fetch(new URL(`${name}${packed ? '.gz' : ''}${VERSION}`, import.meta.url));
  if (!res.ok) throw new Error('The PDF engine could not be loaded. Check the internet and open the page again.');
  return new Uint8Array(await (packed ? await unpack(res) : res).arrayBuffer());
}
/** Some servers unpack the file on the way. The first two bytes show if it is still packed. */
async function unpack(res) {
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return new Response(bytes);
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')));
}

const engine = startEngine(read);
engine.then(() => postMessage({ ready: true }), (err) => postMessage({ failed: String(err?.message || err) }));
let line = Promise.resolve();
self.onmessage = ({ data: { id, job, data, files } }) => {
  line = line.then(async () => {
    try {
      const e = await engine;
      const result = job === 'pdf' ? e.pdf(data, files) : await e.preview(data, files);
      postMessage({ id, result }, job === 'pdf' ? [result.buffer] : []);
    } catch (err) {
      postMessage({ id, error: String(err?.message || err) });
    }
  });
};
