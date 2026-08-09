const STORAGE_KEY = 'downdocRemoteToken';
const STRONG_TOKEN = /^[A-Za-z0-9_-]{32,128}$/;

export function loadRemoteToken(location, history, storage) {
  const fragment = new URLSearchParams(String(location.hash || '').replace(/^#/, ''));
  const fragmentToken = fragment.get('token');
  if (fragmentToken !== null) history.replaceState(null, '', `${location.pathname}${location.search || ''}`);

  if (fragmentToken && STRONG_TOKEN.test(fragmentToken)) {
    storage.setItem(STORAGE_KEY, fragmentToken);
    return fragmentToken;
  }
  const stored = storage.getItem(STORAGE_KEY);
  return stored && STRONG_TOKEN.test(stored) ? stored : null;
}

export function authorizationHeaders(token) {
  return token ? { authorization: `Bearer ${token}` } : {};
}
