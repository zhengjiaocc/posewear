import { Readable } from 'node:stream';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { createReferenceServer } from './tools.mjs';
import { createCatalogStore } from './catalog-store.mjs';
import { createPreviewReader } from './image-preview.mjs';

// Read-only stateless Streamable HTTP. The shared store reads catalogs from the image,
// without making a request to either our public reverse proxy or the upstream website.
export function createMcpHandler({directory,publicOrigin,privateStore}={}) {
  const store = createCatalogStore({directory});
  const readImage=createPreviewReader({privateStore,site:publicOrigin});
  return async function handle(req,res) {
    const origin = publicOrigin || 'http://'+req.headers.host;
    if(req.headers.origin && req.headers.origin!==origin) return res.writeHead(403).end('Origin not allowed');
    if(req.method==='OPTIONS') return res.writeHead(204,{
      'access-control-allow-origin':origin,
      'access-control-allow-methods':'POST, OPTIONS',
      'access-control-allow-headers':'Content-Type, MCP-Protocol-Version, MCP-Session-Id, Accept, Authorization',
      'vary':'Origin',
    }).end();
    if(!privateStore?.token(req))return res.writeHead(401,{'www-authenticate':'Bearer realm="posewear"','cache-control':'no-store'}).end('Administrator token required');
    if(req.method!=='POST') return res.writeHead(405,{'allow':'POST, OPTIONS'}).end();
    const authorizedStore={index:store.index,paired:privateStore.pairedMaterial,items:async type=>[...privateStore.assignIds(type,await store.items(type)),...privateStore.list(type)]};
    // This endpoint is administrator-only; include the complete catalog by default.
    const server = createReferenceServer({store:authorizedStore,imageURL:privateStore.signedURL,readImage,showAdult:process.env.POSEWEAR_ALLOW_ADULT!=='0'});
    const transport = new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true,maxRequestBodySize:65536});
    const cleanup=()=>{void server.close();};
    res.once('close',cleanup);
    try {
      await server.connect(transport);
      const headers = new Headers();
      for(const [key,value] of Object.entries(req.headers)) if(value!==undefined) headers.set(key,Array.isArray(value)?value.join(', '):value);
      const request=new Request(new URL('/mcp',origin),{method:'POST',headers,body:Readable.toWeb(req),duplex:'half'});
      const reply=await transport.handleRequest(request);
      res.writeHead(reply.status,{...Object.fromEntries(reply.headers),'cache-control':'no-store','x-accel-buffering':'no',
        ...(req.headers.origin?{'access-control-allow-origin':origin,'vary':'Origin'}:{})});
      if(!reply.body) return res.end();
      const input=Readable.fromWeb(reply.body);
      input.on('error',()=>res.destroy());
      res.once('close',()=>input.destroy());
      input.pipe(res);
    } catch {
      if(!res.headersSent) res.writeHead(500,{'content-type':'application/json'});
      res.end(JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32603,message:'MCP request failed'}}));
    }
  };
}
