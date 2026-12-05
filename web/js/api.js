const JSON_HEADERS = {'Content-Type': 'application/json'};

async function handle(response) {
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = {raw: text}; }
  if (!response.ok) {
    const error = new Error(data?.error || `请求失败（${response.status}）`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

export const api = {
  get(path) {
    return fetch(path, {headers: {Accept: 'application/json'}}).then(handle);
  },
  post(path, body = {}) {
    return fetch(path, {method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body)}).then(handle);
  },
  put(path, body = {}) {
    return fetch(path, {method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(body)}).then(handle);
  },
  del(path) {
    return fetch(path, {method: 'DELETE'}).then(handle);
  },
};
