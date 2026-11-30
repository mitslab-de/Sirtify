// Communication with the Sirtify server.
import { t, tMsg } from './i18n.js';

export async function api(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      signal,
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error(t('Server not reachable. Is Sirtify still running on this computer?'));
  }
  let data = null;
  try { data = await res.json(); } catch { /* no JSON */ }
  if (!res.ok) {
    const error = new Error(data && data.error ? tMsg(data.error) : t('Error {s}', { s: res.status }));
    error.status = res.status;
    error.data = data;
    throw error;
  }
  return data;
}

// Upload a raw file (with progress). Returns { file, url, dup }.
export function upload(file, kind = 'audio', onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/upload?kind=${kind}&name=${encodeURIComponent(file.name)}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      let j = null;
      try { j = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300 && j) resolve(j);
      else reject(new Error(j && j.error ? tMsg(j.error) : t('Upload failed ({s})', { s: xhr.status })));
    };
    xhr.onerror = () => reject(new Error(t('Upload cancelled – server not reachable.')));
    xhr.send(file);
  });
}
