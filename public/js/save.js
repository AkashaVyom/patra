// Where a finished PDF can go: a folder on this computer, the downloads, or Google Drive.
import * as store from './store.js';

export const canPickFolder = 'showDirectoryPicker' in window;

export async function pickFolder() {
  const handle = await window.showDirectoryPicker({ id: 'patra', mode: 'readwrite' });
  await store.set('folder', handle);
  return handle;
}
/** Must be called right after a click, because the browser may ask the person. */
export async function folderReady() {
  if (!canPickFolder) return null;
  const handle = await store.get('folder').catch(() => null);
  if (!handle) return null;
  try {
    if (await handle.queryPermission({ mode: 'readwrite' }) === 'granted' || await handle.requestPermission({ mode: 'readwrite' }) === 'granted') return handle;
  } catch { /* the folder is gone */ }
  return null;
}
/** Never writes over a file that is already there. */
export async function saveInFolder(handle, name, bytes) {
  const there = async (n) => { try { await handle.getFileHandle(n); return true; } catch (e) { if (e.name === 'NotFoundError') return false; if (e.name === 'TypeMismatchError') return true; throw e; } };
  let free = `${name}.pdf`;
  for (let i = 2; await there(free); i++) free = `${name} (${i}).pdf`;
  const file = await (await handle.getFileHandle(free, { create: true })).createWritable();
  await file.write(bytes);
  await file.close();
  return free;
}
export function download(name, bytes, type = 'application/pdf') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function saveToDrive({ url, key }, { name, bytes, isPublic }) {
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) throw new Error('The address of the Google script is not right. It must end with /exec');
  let res;
  try {
    // Plain text, because Google does not answer the question that a browser asks before it sends JSON
    res = await fetch(url, { method: 'POST', body: JSON.stringify({ key, folder: isPublic ? 'public' : 'private', name: `${name}.pdf`, data: store.base64(bytes) }) });
  } catch { throw new Error('Google Drive could not be reached. In Google, the script must be open for "Anyone".'); }
  const out = await res.json().catch(() => null);
  if (!out) throw new Error('Google Drive gave no clear answer. Open the script in Google and deploy it again.');
  if (out.error) throw new Error(`Google Drive: ${out.error}`);
  if (!/^https:\/\/(drive|docs)\.google\.com\//.test(out.link || '')) throw new Error('Google Drive did not send a link');
  return out.link;
}

/** The script for the person's own Google account. It can only add PDFs to its two folders. */
export const driveScript = (key) => `// Patra: saves PDFs in your Google Drive. It only adds files. It never reads or deletes others.
const KEY = ${JSON.stringify(key || 'write-a-long-passcode-here')};
const FOLDERS = { public: 'AKVL Public', private: 'AKVL Private' };

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const q = JSON.parse(e.postData.contents);
    if (KEY.length < 12 || q.key !== KEY) return answer({ error: 'The passcode is not right' });
    if (!FOLDERS.hasOwnProperty(q.folder)) return answer({ error: 'This folder is not known' });
    if (q.test === true) return answer({ ok: true });
    const bytes = Utilities.base64Decode(String(q.data || ''));
    if (bytes.length < 100 || bytes[0] !== 37 || bytes[1] !== 80 || bytes[2] !== 68 || bytes[3] !== 70) return answer({ error: 'This is not a PDF' });
    const name = String(q.name || 'Document.pdf').replace(/[\\\\/:*?"<>|]/g, ' ').slice(0, 120);
    lock.waitLock(20000);
    const found = DriveApp.getFoldersByName(FOLDERS[q.folder]);
    const folder = found.hasNext() ? found.next() : DriveApp.createFolder(FOLDERS[q.folder]);
    const file = folder.createFile(Utilities.newBlob(bytes, 'application/pdf', name));
    if (q.folder === 'public') file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return answer({ link: file.getUrl() });
  } catch (err) {
    return answer({ error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function answer(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
`;
export async function testDrive({ url, key }) {
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) throw new Error('The address must look like https://script.google.com/macros/s/…/exec');
  const res = await fetch(url, { method: 'POST', body: JSON.stringify({ key, folder: 'private', test: true }) }).catch(() => { throw new Error('Google could not be reached. The script must be open for "Anyone".'); });
  const out = await res.json().catch(() => null);
  if (!out?.ok) throw new Error(out?.error || 'Google gave no clear answer. Deploy the script again.');
}
