async function request(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  let body = options.body;
  if (body && typeof body === 'object' && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers,
    body,
  });
  let data = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    data = await res.json();
  } else {
    data = { text: await res.text() };
  }
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function uploadFormWithProgress(url, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.withCredentials = true;

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)), e.loaded, e.total);
      }
    };

    xhr.onload = () => {
      let data = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        data = { text: xhr.responseText };
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        if (typeof onProgress === 'function') onProgress(100, 1, 1);
        resolve(data);
      } else {
        const err = new Error(data?.error || `Upload failed (${xhr.status})`);
        err.status = xhr.status;
        err.data = data;
        reject(err);
      }
    };

    xhr.onerror = () => {
      const err = new Error('Network error during image upload.');
      err.status = 0;
      reject(err);
    };

    xhr.send(formData);
  });
}

export const api = {
  get: (url) => request(url),
  post: (url, body) => request(url, { method: 'POST', body }),
  put: (url, body) => request(url, { method: 'PUT', body }),
  patch: (url, body) => request(url, { method: 'PATCH', body }),
  del: (url, body) => request(url, { method: 'DELETE', body }),
  uploadImage: async (file, { folder = 'products', onProgress = null } = {}) => {
    const fd = new FormData();
    fd.append('folder', folder);
    fd.append('file', file);
    if (typeof onProgress === 'function') {
      return uploadFormWithProgress('/api/admin/upload', fd, onProgress);
    }
    return request('/api/admin/upload', { method: 'POST', body: fd });
  },
  replaceImage: async (file, oldUrl, { folder = 'products', onProgress = null } = {}) => {
    const fd = new FormData();
    fd.append('folder', folder);
    fd.append('old_url', oldUrl || '');
    fd.append('file', file);
    if (typeof onProgress === 'function') {
      return uploadFormWithProgress('/api/admin/media/replace', fd, onProgress);
    }
    return request('/api/admin/media/replace', { method: 'POST', body: fd });
  },
};
