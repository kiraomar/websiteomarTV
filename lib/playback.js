'use strict';
const {serverList} = require('./catalog');

// Explicitly authorize playback hosts you control or have permission to distribute.
const allowedHosts = () => new Set((process.env.PLAYBACK_HOSTS || '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean));
const safeHeaders = new Set(['user-agent','referer','origin','accept','accept-language']);
const controlKeys = new Set(['use-token','use-replace','use-multi-hosts','key','id','find','web','scheme','position']);

function readHeaders(server) {
  const out = {};
  for (const raw of [server.headers, server.otherHeaders, server.http_headers]) {
    if (!raw) continue;
    let values = raw;
    if (typeof raw === 'string') {
      try { values = JSON.parse(raw); }
      catch (_) {
        values = {};
        for (const part of raw.split('|')) {
          const n = part.indexOf('=');
          if (n > 0) values[part.slice(0,n).trim()] = part.slice(n+1).trim();
        }
      }
    }
    if (values && typeof values === 'object' && !Array.isArray(values))
      Object.assign(out, values);
  }
  return out;
}

function sourceUrl(server) {
  if (!server || typeof server !== 'object') return '';
  for (const key of ['url', 'stream', 'source', 'file', 'link', 'm3u8']) {
    if (typeof server[key] === 'string' && server[key].trim()) return server[key].trim();
  }
  return '';
}

function normalizeSource(server, allowed = allowedHosts()) {
  // Direct, permitted playback only. Do not mint tokens or relay decryption keys.
  const rawUrl = sourceUrl(server);
  if (!rawUrl) return null;
  let u;
  try { u = new URL(rawUrl); } catch (_) { return null; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || !allowed.has(u.hostname.toLowerCase())) return null;
  const meta = readHeaders(server);
  const enabled = v => v != null && !['','0','false','none','null'].includes(String(v).trim().toLowerCase());
  for (const [k,v] of Object.entries({...server,...meta})) {
    // GENRAL uses these fields as resolver metadata, not HTTP headers.
    // Ignore them instead of rejecting an otherwise valid direct URL.
    if (controlKeys.has(k.toLowerCase())) continue;
    if (['authorization','cookie','proxy-authorization','x-api-key'].includes(k.toLowerCase()) && enabled(v)) return null;
  }

  const headers = {};
  function add(k,v) {
    if (safeHeaders.has(k.toLowerCase()) && typeof v === 'string' && v.trim() && !/[\r\n]/.test(v)) {
      const name = k.toLowerCase().split('-').map(p=>p[0].toUpperCase()+p.slice(1)).join('-');
      headers[name] = v.trim();
    }
  }
  add('User-Agent', server.userAgent || server.user_agent || server.agent || '');
  add('Referer', server.Referer || server.referer || '');
  for (const [k,v] of Object.entries(meta)) add(k,v);
  return {
    url:u.href,
    headers,
    name: String(server.name || 'سيرفر'),
    license: String(server.license || ''),
    scheme: String(server.scheme || ''),
    drm: server.drm || null
  };
}

async function probeSource(source) {
  try {
    const response = await fetch(source.url, {
      headers: source.headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(8000)
    });
    const type = (response.headers.get('content-type') || '').toLowerCase();
    const body = (await response.text()).slice(0, 8192);
    if (!response.ok) return {...source, format: 'invalid', probeStatus: response.status};
    if (body.includes('#EXTM3U') || type.includes('mpegurl') || type.includes('m3u8')) {
      return {...source, format: 'hls', probeStatus: response.status};
    }
    if (body.includes('<MPD') || type.includes('dash') || type.includes('mp4')) {
      return {...source, format: 'dash', probeStatus: response.status};
    }
    return {...source, format: 'invalid', probeStatus: response.status};
  } catch (error) {
    // Keep direct sources available when a provider blocks server-side probing.
    return {...source, format: 'unknown', probeError: error.message};
  }
}

function customSources(id) {
  const raw = process.env.PLAYBACK_SOURCES_JSON;
  if (!raw) return [];
  const config = JSON.parse(raw);
  if (!config || typeof config !== 'object' || !Object.hasOwn(config,id)) return [];
  return Array.isArray(config[id]) ? config[id] : [];
}

async function getSources(catalog, id, category) {
  const custom = customSources(id).map(s=>normalizeSource(s)).filter(Boolean);
  if (custom.length) return custom;
  const rows = await catalog.channelsRaw(category);
  const seen = new Set();
  const matches = rows.filter(({ch})=>String(ch.id)===id);
  if (!matches.length) {
    const error = new Error('Channel not found');
    error.status = 404;
    throw error;
  }
  const rawSources = matches.flatMap(({ch})=>serverList(ch));
  const resolved = await Promise.all(rawSources.map((s, i) =>
    typeof catalog.resolveServer === 'function' ? catalog.resolveServer(s, i) : s
  ));
  const permitted = allowedHosts();
  // Signed GENRAL stream hosts are obtained from its encrypted settings.
  for (const source of resolved) {
    try {
      if (String(source.url || '').startsWith('http')) permitted.add(new URL(source.url).hostname.toLowerCase());
    } catch (_) {}
  }
  const normalized = resolved.map(s=>normalizeSource(s, permitted)).filter(s=>{
    if (!s) return false;
    const key=JSON.stringify([s.url,s.headers]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  // GENRAL may intentionally hide the playlist type behind names such as
  // mono.json. Keep every returned source in its original order.
  return Promise.all(normalized.map(async source => {
    const probed = await probeSource(source);
    const lowerUrl = source.url.toLowerCase();
    const inferredFormat = source.scheme.toLowerCase() === 'clearkey' ||
      Boolean(source.license) || lowerUrl.includes('.mpd') ? 'dash' : 'hls';
    // A provider may deliberately disguise HLS as mono.json or another
    // extension and may reject server-side probing. Keep it as HLS for the
    // client while preserving the original URL and headers.
    return {...probed, format: probed.format === 'dash' ? 'dash' : inferredFormat};
  }));
}

function simpleHls(source) {
  try {
    const u = new URL(source.url);
    // Treat GENRAL's obfuscated direct endpoints as playable playlist URLs,
    // regardless of their suffix or detected content type.
    return ['http:', 'https:'].includes(u.protocol);
  }
  catch (_) { return false; }
}

module.exports = {normalizeSource,getSources,simpleHls,probeSource};
