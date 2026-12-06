import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { onRequest } from '../functions/api/proxy.js';
import { publicFetch } from './public-fetch.mjs';
import { createMcpHandler } from '../mcp/http.mjs';
import { createPrivateStore } from './private-store.mjs';
import { createAdminApi } from './admin-api.mjs';
import { createCatalogStore } from '../mcp/catalog-store.mjs';
import { collections } from '../scripts/catalog-source.mjs';

const root = path.resolve(process.env.STATIC_ROOT || 'dist');
const port = Number(process.env.PORT || 8080);
const publicOrigin=process.env.PUBLIC_ORIGIN||`http://localhost:${port}`;
const privateStore=await createPrivateStore(path.resolve(process.env.DATA_DIR||'private-data'),publicOrigin);
const catalogs=createCatalogStore({directory:root});
const numberedCatalogs=new Map();
// Allocate all builtin identities before serving traffic; array reorder never reallocates.
for(const type of Object.keys(collections)){
  const items=await catalogs.items(type);
  const numbered=privateStore.assignIds(type,[...items].sort((a,b)=>a.id.localeCompare(b.id,'en')));
  const lookup=new Map(numbered.map(item=>[item.id,item]));
  numberedCatalogs.set(type,items.map(item=>lookup.get(item.id)));
}
privateStore.list();
const admin=createAdminApi(privateStore,publicOrigin);
const mcp = createMcpHandler({directory:root,publicOrigin,privateStore});
const headersFile = await fs.readFile(path.join(root,'_headers'),'utf8');
const security = {};
for(const line of headersFile.split(/\r?\n/)) {
  const match = line.match(/^  ([\w-]+): (.+)$/);
  if(match && !['Cache-Control','Strict-Transport-Security'].includes(match[1])) {
    security[match[1]] = match[2].replace(/;\s*upgrade-insecure-requests\b/g,'');
  }
}
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml',
  '.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json','.txt':'text/plain; charset=utf-8','.xml':'application/xml'};
function stream(res,body) {
  if(!body) return res.end();
  const input = Readable.fromWeb(body);
  input.on('error',()=>res.destroy());
  res.once('close',()=>input.destroy());
  input.pipe(res);
}
const server = http.createServer(async(req,res)=>{
  try {
    const origin = publicOrigin;
    const url = new URL(req.url,origin);
    if(url.pathname==='/mcp' || url.pathname==='/mcp/') return await mcp(req,res);
    if(url.pathname==='/health') return res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify({status:'ok',revision:process.env.BUILD_HASH||'development'}));
    if(await admin(req,res,url))return;
    if(url.pathname.startsWith('/media/')) {
      if(!['GET','HEAD'].includes(req.method))return res.writeHead(405).end();
      if(!privateStore.session(req)&&!privateStore.token(req)&&!privateStore.validLink(url))return res.writeHead(401,{'cache-control':'no-store'}).end();
      try {const image=await privateStore.media(url);res.writeHead(200,{'content-type':'image/webp','cache-control':'private, no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff'});res.end(req.method==='HEAD'?undefined:image);}catch(error){res.writeHead(error.status||404).end();}return;
    }
    const publicFile=['/login','/login.html','/admin.js','/admin.css','/favicon.svg','/sw.js'].includes(url.pathname);
    if(!publicFile&&!privateStore.session(req)&&!privateStore.token(req)) {
      if(req.method==='GET'&&(url.pathname==='/'||url.pathname.endsWith('.html')||url.pathname.endsWith('/')))return res.writeHead(302,{'location':'/login','cache-control':'no-store'}).end();
      return res.writeHead(401,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify({error:'请先登录'}));
    }
    const catalogRoute=url.pathname.match(/^\/api\/catalog\/(\w+)$/);
    if(catalogRoute){
      if(req.method!=='GET')return res.writeHead(405).end();
      const items=numberedCatalogs.get(catalogRoute[1]);if(!items)return res.writeHead(404).end();
      return res.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store'}).end(JSON.stringify({items}));
    }
    if(url.pathname==='/api/proxy') {
      const headers = new Headers();
      for(const [key,value] of Object.entries(req.headers)) if(value!==undefined) headers.set(key,Array.isArray(value)?value.join(', '):value);
      // Never trust a caller-supplied Cloudflare identity on a directly exposed port.
      headers.set('cf-connecting-ip',req.socket.remoteAddress||'unknown');
      const request = new Request(url,{method:req.method,headers,
        ...(req.method==='POST'?{body:Readable.toWeb(req),duplex:'half'}:{})});
      const response = await onRequest({request,env:process.env,fetch:publicFetch});
      res.writeHead(response.status,{...security,...Object.fromEntries(response.headers)});
      return stream(res,response.body);
    }
    if(!['GET','HEAD'].includes(req.method)) return res.writeHead(405).end();
    const pathname = decodeURIComponent(url.pathname==='/login'?'/login.html':url.pathname);
    if(pathname.includes('\0') || pathname.split('/').some(p=>p.startsWith('.')) || pathname.includes('\\')) return res.writeHead(404).end();
    let target = path.resolve(root,'.'+pathname);
    if(!target.startsWith(root+path.sep) && target!==root) return res.writeHead(404).end();
    if(pathname.endsWith('/')) target = path.join(target,'index.html');
    let content,status=200;
    try {content=await fs.readFile(target);} catch(error) {
      if(!['ENOENT','EISDIR','ENOTDIR'].includes(error.code)) throw error;
      content=await fs.readFile(path.join(root,'404.html')); status=404;
    }
    if(pathname==='/_headers') return res.writeHead(404).end();
    const type = status===404?mime['.html']:(mime[path.extname(target)]||'application/octet-stream');
    const cache = 'private, no-store';
    res.writeHead(status,{...security,'content-type':type,'cache-control':cache});
    res.end(req.method==='HEAD'?undefined:content);
  } catch {
    if(!res.headersSent) res.writeHead(502,{'content-type':'text/plain; charset=utf-8'});
    res.end('Service unavailable');
  }
});
server.requestTimeout=180000;
server.headersTimeout=30000;
server.listen(port,'0.0.0.0',()=>console.log(`Reference library listening on ${port}`));
