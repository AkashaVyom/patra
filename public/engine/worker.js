import { startEngine } from './engine.js';

const VERSION = new URL(self.location.href).search;
async function read(name) {
  const packed = name === 'compiler.wasm';
  const res = await fetch(new URL(`${name}${packed ? '.gz' : ''}${VERSION}`, import.meta.url));
  if (!res.ok) throw new Error('The PDF engine could not be loaded. Check the internet and open the page again.');
  return new Uint8Array(await (packed ? await unpack(res) : res).arrayBuffer());
}
/** Some servers unpack the file on the way. Peek the first two bytes, then stream-unpack gzip while downloading. */
async function unpack(res) {
  if (!res.body) {
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return new Response(bytes);
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')));
  }
  const reader = res.body.getReader();
  const initial = [];
  let len = 0;
  while (len < 2) {
    const chunk = await reader.read();
    if (chunk.done) break;
    if (chunk.value?.length) { initial.push(chunk.value); len += chunk.value.length; }
  }
  if (!len) return new Response(new Uint8Array(0));
  const head = new Uint8Array(len);
  let off = 0;
  for (const c of initial) { head.set(c, off); off += c.length; }
  const stream = new ReadableStream({
    start(ctrl) { ctrl.enqueue(head); },
    async pull(ctrl) {
      const next = await reader.read();
      if (next.done) ctrl.close(); else ctrl.enqueue(next.value);
    },
    cancel(reason) { return reader.cancel(reason); },
  });
  const isGzip = head.length >= 2 && head[0] === 0x1f && head[1] === 0x8b;
  return new Response(isGzip ? stream.pipeThrough(new DecompressionStream('gzip')) : stream);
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
