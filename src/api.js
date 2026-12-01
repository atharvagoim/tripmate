const BASE = ''; // same origin: API and app are served by one server

export function getToken() {
  return localStorage.getItem('tm_token');
}
export function setToken(t) {
  if (t) localStorage.setItem('tm_token', t);
  else localStorage.removeItem('tm_token');
}

export async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) {
    setToken(null);
    window.dispatchEvent(new Event('tm-logout'));
  }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.field = data.field; // e.g. 'handle' when a username is taken, so forms can point at it
    throw err;
  }
  return data;
}
