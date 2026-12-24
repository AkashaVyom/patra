export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  } catch { throw Object.assign(new Error('Patra cannot be reached. Check your internet.'), { offline: true }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !(res.status === 404 && data.found === false)) throw Object.assign(new Error(data.error || `Something went wrong (${res.status})`), { status: res.status, code: data.code });
  return data;
}
