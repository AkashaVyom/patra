// Talks to the PDF engine, which works beside the page so that typing stays smooth.
const VERSION = '0.7.0';
let worker;
let jobs = new Map();
let count = 0;
export let loaded = false;

function start() {
  worker = new Worker(`/engine/worker.js?v=${VERSION}`, { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.ready) { loaded = true; return; }
    if (data.failed) { stop(new Error(data.failed)); return; }
    const job = jobs.get(data.id);
    jobs.delete(data.id);
    if (data.error) job?.no(new Error(data.error)); else job?.ok(data.result);
  };
  worker.onerror = () => stop(new Error('The PDF engine stopped. Please open the page again.'));
}
function stop(err) {
  worker?.terminate();
  worker = null;
  for (const j of jobs.values()) j.no(err);
  jobs = new Map();
}
export function engine(job, data, files) {
  if (!worker) start();
  return new Promise((ok, no) => { const id = ++count; jobs.set(id, { ok, no }); worker.postMessage({ id, job, data, files }); });
}
export const warmUp = () => { if (!worker) start(); };
