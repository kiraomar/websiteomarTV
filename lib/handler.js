'use strict';
const {GenralCatalog} = require('./catalog');
const {getSources,simpleHls} = require('./playback');
const catalog = new GenralCatalog();

function failure(status,message) { const e = new Error(message); e.status=status; throw e; }
function nativeServer(source) {
  const headers = source.headers || {};
  const isDash = source.format === 'dash' || source.scheme === 'clearkey' || Boolean(source.license);
  return {
    name: source.name,
    type: isDash ? 'dash' : 'direct',
    url: source.url,
    userAgent: headers['User-Agent'] || headers['user-agent'] || '',
    Referer: headers.Referer || headers.referer || '',
    headers,
    otherHeaders: headers,
    license: source.license || '',
    scheme: source.scheme || '',
    format: source.format || 'unknown'
  };
}

function handler(kind, instance = catalog) {
  return async (req,res) => {
    const send=(status,body,extra={})=>{
      res.writeHead(status,{
        'Content-Type':'application/json; charset=utf-8',
        'Cache-Control':'no-store',
        'Access-Control-Allow-Origin':'*',
        'Access-Control-Allow-Methods':'GET, OPTIONS',
        'Access-Control-Allow-Headers':'Content-Type',
        ...extra
      });
      res.end(status===204?undefined:typeof body==='string'?body:JSON.stringify(body));
    };
    try {
      if(req.method==='OPTIONS') return send(204,null);
      if(req.method!=='GET') return send(405,{error:'Method not allowed'});
      const url=new URL(req.url,'https://localhost');
      const param=(name)=>{
        const value=req.query?.[name] ?? url.searchParams.get(name);
        if(Array.isArray(value)) failure(400,'Duplicate parameter: ' + name);
        return typeof value==='string'?value.trim():null;
      };
      const selected=param('category');
      const category=selected && selected.toLowerCase()!=='all' ? selected : null;
      if(kind==='categories') return send(200,await instance.categories());
      if(kind==='channels' || kind==='search') {
        const channels=await instance.channels(category);
        const query=(param('q')||'').toLowerCase();
        return send(200,kind==='search'&&query?channels.filter(c=>String(c.title).toLowerCase().includes(query)):channels);
      }
      if(kind==='stream'||kind==='play') {
        const id=param('id');
        if(!id) failure(400,'id required');
        // Retain native GENRAL channel fields and return complete source objects on demand.
        const channels=await instance.channels(category);
        const channel=channels.find(c=>String(c.id)===id);
        if(!channel) failure(404,'Channel not found');
        const sources=await getSources(instance,id,channel.category_id);
        if(!sources.length) failure(404,'No authorized direct stream configured for this channel');
        if(kind==='stream') return send(200,{...channel,servers:sources.map(nativeServer)});
        const source=sources.find(simpleHls);
        if(!source) failure(409,'Use /api/stream with player headers; no header-free HLS source');
        return send(307,'',{Location:source.url});
      }
      return send(404,{error:'Not found'});
    } catch(e) {
      console.error('[Catalog]',e.message);
      return send(e.status||502,{error:e.status?e.message:'Could not load catalog or streams'});
    }
  };
}

module.exports={handler,nativeServer};
