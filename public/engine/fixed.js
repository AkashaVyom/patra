// The engine asks for a few small functions as text. A page with strict safety rules may not turn text into code,
// so the only ones it needs are written here. Anything else is refused.
const NOTHING = () => { throw new Error('The PDF engine may not read other files'); };
const FIXED = new Map([
  ['return 0', () => 0],
  ['return true', () => true],
  ['return this', () => globalThis],
  ["throw new Error('Dummy AccessModel, please initialize compiler with withAccessModel()')", NOTHING],
  ["throw new Error('Dummy Registry, please initialize compiler with withPackageRegistry()')", NOTHING],
]);
export function fixed(...text) {
  if (text.length === 2 && text[0] === 'path' && text[1] === 'return path') return (path) => path;
  const f = text.length === 1 && FIXED.get(text[0]);
  if (!f) throw new Error('The PDF engine asked for unknown code');
  return f;
}
