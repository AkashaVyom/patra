// The PDF engine. Runs in a web worker in the browser, and in Node for the tests.
import initCompiler, { TypstCompilerBuilder } from './compiler.mjs';
import initRenderer, { TypstRendererBuilder } from './renderer.mjs';

export const FONTS = ['text-400', 'text-600', 'ext-400', 'ext-600', 'head-500', 'head-600', 'telugu-400', 'telugu-600', 'hindi-400', 'hindi-600', 'code-400'].map((f) => `fonts/patra-${f}.ttf`);
const utf8 = (s) => new TextEncoder().encode(s);

/** read(name) gives the bytes of a file of the engine folder. */
export async function startEngine(read) {
  const [compilerWasm, rendererWasm, template, ...fonts] = await Promise.all(['compiler.wasm', 'renderer.wasm', 'doc.typ', ...FONTS].map(read));
  await initCompiler({ module_or_path: compilerWasm });
  const cb = new TypstCompilerBuilder();
  cb.set_dummy_access_model();
  for (const f of fonts) await cb.add_raw_font(f);
  const compiler = await cb.build();
  compiler.add_source('/doc.typ', new TextDecoder().decode(template));
  let renderer = null;
  let session = null;
  let extra = [];

  function run(data, files, format) {
    extra.forEach((p) => compiler.unmap_shadow(p));
    extra = ['/data.json', ...Object.keys(files)];
    compiler.map_shadow('/data.json', utf8(JSON.stringify(data)));
    for (const [path, bytes] of Object.entries(files)) compiler.map_shadow(path, typeof bytes === 'string' ? utf8(bytes) : bytes);
    const res = compiler.compile('/doc.typ', null, format, 3);
    if (!res.result) throw new Error((res.diagnostics || []).map((x) => x.message).join('. ') || 'The document could not be made');
    return res.result;
  }

  return {
    pdf: (data, files = {}) => run(data, files, 'pdf'),
    async preview(data, files = {}) {
      const vector = run(data, files, 'vector');
      if (!renderer) {
        await initRenderer({ module_or_path: rendererWasm });
        renderer = await new TypstRendererBuilder().build();
        session = renderer.create_session();
      }
      renderer.manipulate_data(session, 'reset', vector);
      const info = session.pages_info;
      const pages = Array.from({ length: info.page_count }, (_, i) => { const p = info.page(i); return { top: 0, width: p.width_pt, height: p.height_pt }; });
      pages.forEach((p, i) => { p.top = i ? pages[i - 1].top + pages[i - 1].height : 0; });
      // Only the picture is needed: no script, and no hidden text for marking with the mouse
      const svg = renderer.svg_data(session).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<foreignObject[\s\S]*?<\/foreignObject>/g, '');
      return { svg, pages, width: session.doc_width, height: session.doc_height };
    },
  };
}
