'use strict';

/**
 * GENRAL TV catalog API — Node.js 18+, no external dependencies.
 * Vercel serverless catalog module.
 * Routes: /api/categories, /api/channels, /api/channels?category=ID,
 *         /api/categories/ID/channels
 * Catalog metadata only: no DRM licenses or signed playback URLs.
 */
const crypto = require('node:crypto');

const APP = {
  name: 'GENRAL TV',
  package: 'com.genraltvpro.app',
  version: '2.19',
  certificate: '29CA406BCB43A33B2FECBD228BDDC7A1E11E772D',
  id: process.env.APP_ID || 'a1b2c3d4e5f60718',
  password: process.env.API_AES_PASS || '',
  path: '/genral/api/v3'
};
const IP_ENDPOINT = 'https://g1.notnowplz.workers.dev/';

const BOOTSTRAP = [
  'https://posta13.blogspot.com/p/httpsk8500.html',
  'https://posta13.blogspot.com/p/httpsk8500.html?m=1'
];
const FALLBACK = 'https://free-fow-fty-fb.find-too-kango-mango.lol';
const TTL = 60_000;
const UA = 'okhttp/3.14.9';

function makeToken(now = Date.now()) {
  const slot = Math.floor(now / 300000);
  const msg = [APP.name, APP.package, APP.version, APP.certificate, slot].join('|');
  return crypto.createHmac('sha256', APP.id).update(msg).digest('hex');
}

function decryptPayload(encoded) {
  if (typeof encoded !== 'string') throw new Error('Invalid encrypted payload');
  const raw = Buffer.from(encoded, 'base64');
  if (raw.length < 32 || (raw.length - 16) % 16 !== 0) {
    throw new Error('Invalid encrypted payload length');
  }
  if (!APP.password) throw new Error('API_AES_PASS is not configured');
  const key = crypto.createHash('sha256').update(APP.password).digest();
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, raw.subarray(0, 16));
  return Buffer.concat([decipher.update(raw.subarray(16)), decipher.final()]).toString('utf8');
}

async function fetchText(url, headers = {}) {
  const response = await fetch(url, {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) throw new Error('Upstream HTTP ' + response.status);
  return response.text();
}

function validateHost(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password ||
      url.search || url.hash || url.pathname !== '/') {
    throw new Error('Invalid API host (expected HTTPS origin)');
  }
  return url.origin;
}

class GenralCatalog {
  constructor({ request = fetchText, host = process.env.API_HOST || '' } = {}) {
    this.request = request;
    this.fixedHost = host ? validateHost(host) : '';
    this.host = this.fixedHost;
    this.cache = new Map();
    this.settingsState = null;
  }

  async discoverHost() {
    if (this.fixedHost) return this.fixedHost;
    for (const page of BOOTSTRAP) {
      try {
        const html = await this.request(page, { 'User-Agent': 'Mozilla/5.0' });
        const match = html.match(/id=["']url_v3["'][^>]*>\s*(?:<[^>]+>\s*)*(https?:\/\/[^<\s"']+)/i);
        if (match) return validateHost(match[1].replace(/\/$/, ''));
      } catch (_) { /* Try next bootstrap page. */ }
    }
    return FALLBACK;
  }

  async api(path, retry = true) {
    // Only allow relative API catalog paths supplied by upstream categories.
    if (typeof path !== 'string' || !path.startsWith('/get/') ||
        path.includes('\\') || /[\x00-\x1f]/.test(path)) {
      throw new Error('Invalid catalog path');
    }
    if (!this.host) this.host = await this.discoverHost();
    try {
      const url = new URL(this.host + APP.path + path);
      if (url.origin !== this.host || !url.pathname.startsWith(APP.path + '/get/')) {
        throw new Error('Invalid upstream URL');
      }
      const text = await this.request(url.href, {
        'User-Agent': UA,
        'x-v3-token': makeToken(),
        'x-app-id': APP.id,
        'Accept': 'application/json'
      });
      const payload = JSON.parse(text);
      return payload && typeof payload.data === 'string'
        ? JSON.parse(decryptPayload(payload.data))
        : payload;
    } catch (error) {
      if (!retry) throw error;
      this.host = await this.discoverHost();
      return this.api(path, false);
    }
  }

  async settings() {
    return this.cached('settings', async () => {
      if (!this.host) this.host = await this.discoverHost();
      const url = this.host + APP.path + '/settings/app.php?v=' + encodeURIComponent(APP.version);
      const text = await this.request(url, {
        'User-Agent': UA,
        'x-v3-token': makeToken(),
        'x-app-id': APP.id,
        'Accept': 'application/json'
      });
      const payload = JSON.parse(text);
      const decoded = payload && typeof payload.data === 'string'
        ? JSON.parse(decryptPayload(payload.data)) : payload;
      return Array.isArray(decoded) ? (decoded[0] || {}) : (decoded || {});
    });
  }

  async streamConfig() {
    const settings = await this.settings();
    const decode = value => {
      if (!value) return '';
      try { return decryptPayload(String(value)); } catch (_) { return String(value); }
    };
    const hosts = decode(settings.stream_hosts).split('|')
      .map(h => h.trim().replace(/\/$/, '')).filter(Boolean);
    return {hosts, key: decode(settings.stream_key).trim()};
  }

  async currentIp() {
    return this.cached('current-ip', async () => {
      try { return (await this.request(IP_ENDPOINT, {'User-Agent': UA})).trim(); }
      catch (_) { return ''; }
    });
  }

  async resolveServer(server, hostIndex = 0) {
    if (!server || typeof server !== 'object') return server;
    const raw = String(server.url || '').replace(/\s/g, '');
    if (!raw.startsWith('stream=')) return server;
    const path = raw.slice(7).startsWith('/') ? raw.slice(7) : '/' + raw.slice(7);
    const config = await this.streamConfig();
    const hosts = config.hosts.length ? config.hosts : [FALLBACK];
    const ip = await this.currentIp();
    const token = crypto.createHash('md5').update(ip + ':' + config.key).digest('hex');
    const separator = path.includes('?') ? '&' : '?';
    return {...server, url: hosts[hostIndex % hosts.length] + path + separator +
      'token=' + encodeURIComponent(token) + '&ip=' + encodeURIComponent(ip)};
  }

  async cached(key, loader) {
    const entry = this.cache.get(key);
    if (entry && entry.expires > Date.now()) return entry.promise;
    const promise = Promise.resolve().then(loader);
    const next = { expires: Infinity, promise };
    this.cache.set(key, next);
    try {
      const result = await promise;
      next.expires = Date.now() + TTL;
      return result;
    } catch (err) {
      if (this.cache.get(key) === next) this.cache.delete(key);
      throw err;
    }
  }

  async categoriesRaw() {
    return this.cached('categories', async () => {
      const rows = await this.api('/get/?from=categories');
      if (!Array.isArray(rows)) throw new Error('Categories response is not an array');
      return rows.filter(c => c && c.id != null && typeof c.url === 'string');
    });
  }

  async categories() {
    return (await this.categoriesRaw()).map(c => ({
      id: String(c.id),
      title: c.title || '',
      logo: c.logo || c.image || '',
      url: '/api/channels?category=' + encodeURIComponent(String(c.id))
    }));
  }

  async categoryRows(cat) {
    return this.cached('cat:' + cat.id, async () => {
      const rows = await this.api(cat.url);
      if (!Array.isArray(rows)) throw new Error('Channels response is not an array');
      return rows.filter(ch => ch && typeof ch === 'object' && ch.id != null);
    });
  }

  async channelsRaw(categoryId) {
    const categories = await this.categoriesRaw();
    const selected = categoryId == null
      ? categories
      : categories.filter(c => String(c.id) === String(categoryId));
    if (categoryId != null && !selected.length) {
      const err = new Error('Category not found');
      err.status = 404;
      throw err;
    }
    const out = [];
    // Limit concurrent upstream requests.
    for (let i = 0; i < selected.length; i += 4) {
      const batch = await Promise.all(selected.slice(i, i + 4).map(async cat => {
        const rows = await this.categoryRows(cat);
        return rows.map(ch => ({ ch, cat }));
      }));
      out.push(...batch.flat());
    }
    return out;
  }

  async channels(categoryId) {
    const rows = await this.channelsRaw(categoryId);
    return rows.map(({ ch, cat }) => ({
      id: String(ch.id), title: ch.title || '', logo: ch.logo || ch.image || '',
      category_id: String(cat.id), category: cat.title || '',
      servers: serverList(ch).map(s => ({name: s.name || ''}))
    }));
  }
}

function serverList(ch) {
  let servers = ch.servers;
  if (typeof servers === 'string') {
    try { servers = JSON.parse(servers); } catch (_) { servers = []; }
  }
  if (!Array.isArray(servers)) return [];
  // GENRAL has returned both server objects and plain URL strings over time.
  // Normalize the latter without changing the upstream channel data.
  return servers.map(s => typeof s === 'string' ? {url: s} : s)
    .filter(s => s && typeof s === 'object');
}

module.exports = { GenralCatalog, decryptPayload, makeToken, serverList };
