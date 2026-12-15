/* Adaptador síncrono de demonstração. A API futura exigirá operações assíncronas. */
const dataStore = {
  key: 'system-os',
  load(fallback) {
    try { return JSON.parse(localStorage.getItem(this.key)) || fallback; }
    catch { return fallback; }
  },
  save(data) { localStorage.setItem(this.key, JSON.stringify(data)); }
};
