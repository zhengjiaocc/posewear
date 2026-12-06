import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { onRequest } from '../functions/api/proxy.js';
import { publicFetch } from './public-fetch.mjs';
import { createMcpHandler } from '../mcp/http.mjs';

const root = path.resolve(process.env.STATIC_ROOT || 'dist');
const port = Number(process.env.PORT || 8080);
const mcp = createMcpHandler({directory:root,publicOrigin:process.env.PUBLIC_ORIGIN});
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
    const origin = process.env.PUBLIC_ORIGIN || 'http://'+req.headers.host;
    const url = new URL(req.url,origin);
    if(url.pathname==='/mcp' || url.pathname==='/mcp/') return await mcp(req,res);
    if(url.pathname==='/health') return res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify({status:'ok',revision:process.env.BUILD_HASH||'development'}));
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
    const pathname = decodeURIComponent(url.pathname);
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
    const cache = pathname.startsWith('/assets/')?'public, max-age=31536000, immutable':'no-cache';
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
