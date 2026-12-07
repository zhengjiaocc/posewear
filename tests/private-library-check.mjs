import assert from 'node:assert/strict';
import sharp from 'sharp';
import { Client,StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
const base=process.env.U||'http://127.0.0.1:18788/';
const origin=new URL(base).origin;
const originalFetch=fetch;
const request=(url,init={})=>originalFetch(new URL(url,base),init);
const login=await request('/api/admin/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({username:'admin',password:process.env.ADMIN_PASSWORD})});
assert.equal(login.status,200);
const cookie=login.headers.get('set-cookie').split(';')[0];
const admin=(route,init={})=>request('/api/admin/'+route,{...init,headers:{cookie,origin,...init.headers}});
const items=async()=>(await (await admin('materials')).json()).items;
const client=new Client({name:'private-library-test',version:'1'});
await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',base),{requestInit:{headers:{authorization:'Bearer '+process.env.MCP_TOKEN}}}));
try {
  if(process.argv.includes('--verify-persistence')) {
    const record=(await items()).find(x=>x.kw==='private-regression-persist');assert.ok(record,'uploaded material persists across restart');
    assert.match(record.material_uid,/^PORTRAIT-\d{6}$/);assert.ok(record.angles.every(a=>a.image_uid.startsWith(record.material_uid+'-')));
    const stable=await client.callTool({name:'get_material',arguments:{library:'portrait',material_id:record.material_uid}});assert.equal(stable.structuredContent.material_id,record.material_uid);assert.equal(stable.structuredContent.views[0].image_id,record.angles[0].image_uid);
    const response=await request(new URL(record.angles[0].i).pathname,{headers:{cookie}});assert.equal(response.status,200);
    assert.equal((await admin('materials/'+record.id,{method:'DELETE'})).status,200);
    assert.equal((await request(new URL(record.angles[0].i).pathname,{headers:{cookie}})).status,404);
    const rotate=await admin('token',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:process.env.ADMIN_PASSWORD})});
    assert.equal(rotate.status,200);const newToken=(await rotate.json()).token;
    assert.equal((await request('/mcp',{method:'POST',headers:{authorization:'Bearer '+process.env.MCP_TOKEN}})).status,401);
    const next=new Client({name:'rotated-token-check',version:'1'});
    try{await next.connect(new StreamableHTTPClientTransport(new URL('/mcp',base),{requestInit:{headers:{authorization:'Bearer '+newToken}}}));assert.equal((await next.listTools()).tools.length,5);}finally{await next.close();}
    const change=await admin('password',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({oldPassword:process.env.ADMIN_PASSWORD,password:process.env.ADMIN_PASSWORD+'-changed'})});
    assert.equal(change.status,200);assert.equal((await admin('me')).status,401);
    const wrongLogin=await request('/api/admin/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({username:'admin',password:process.env.ADMIN_PASSWORD})});assert.equal(wrongLogin.status,401);
    console.log('PASS persistent images, deletion, token rotation, old token rejection and password change session invalidation.');
  } else {
    assert.equal((await request('/api/admin/materials')).status,401);
    assert.equal((await request('/api/admin/token',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify({password:'wrong'})})).status,401);
    assert.equal((await request('/api/admin/materials',{method:'POST',headers:{cookie,origin:'https://evil.example'}})).status,403);
    const pixels=await sharp({create:{width:40,height:50,channels:3,background:'#b7cfe9'}}).png().toBuffer();
    const form=new FormData();
    Object.entries({title:'私人测试人物',collection:'portrait',category:'自建人物',tags:'private-regression-persist',zh:'测试上传人像',en:'private portrait',labels:JSON.stringify(['正面','侧面'])}).forEach(([k,v])=>form.set(k,v));
    form.append('images',new Blob([pixels],{type:'image/png'}),'front.png');form.append('images',new Blob([pixels],{type:'image/png'}),'side.png');
    const saved=await admin('materials',{method:'POST',body:form});assert.equal(saved.status,200,await saved.clone().text());
    const record=(await saved.json()).item;assert.equal(record.angles.length,2);assert.match(record.material_uid,/^PORTRAIT-\d{6}$/);
    const path=new URL(record.angles[0].i).pathname;
    assert.equal((await request(path)).status,401);
    const photo=await request(path,{headers:{cookie}});assert.equal(photo.status,200);assert.equal(photo.headers.get('content-type'),'image/webp');
    const metadata=await sharp(Buffer.from(await photo.arrayBuffer())).metadata();assert.ok(!metadata.exif);
    const search=await client.callTool({name:'list_materials',arguments:{keyword:'private-regression-persist',library:'portrait',source:'private'}});assert.equal(search.structuredContent.items[0].legacy_material_id,record.id);
    const image=await client.callTool({name:'get_material',arguments:{library:'portrait',material_id:record.id}});assert.ok(!image.isError);
    const seen=await client.callTool({name:'view_images',arguments:{items:[{library:'portrait',material_id:record.id,view_id:image.structuredContent.views[1].view_id}]}});
    assert.ok(!seen.isError,JSON.stringify(seen.content));
    const block=seen.content.find(x=>x.type==='image');assert.equal(block.mimeType,'image/jpeg');
    const decoded=await sharp(Buffer.from(block.data,'base64')).metadata();assert.equal(decoded.width,40);assert.equal(decoded.height,50);
    const seenURL=new URL(seen.structuredContent.items[0].url);assert.ok(seenURL.searchParams.get('sig'));
    assert.equal((await request(seenURL)).status,200,'view_images URL works without bearer token or cookie');
    assert.equal(seenURL.pathname,new URL(record.angles[1].i).pathname);
    assert.deepEqual(JSON.parse(seen.content[0].text).items,seen.structuredContent.items);
    const combined=await client.callTool({name:'view_images',arguments:{items:record.angles.map(angle=>({library:'portrait',image_id:angle.image_uid}))}});
    assert.ok(!combined.isError);assert.ok(combined.content.some(x=>x.type==='image'));
    for(const [index,entry] of combined.structuredContent.items.entries()){
      const url=new URL(entry.url);assert.ok(url.searchParams.get('sig'));assert.equal(url.pathname,new URL(record.angles[index].i).pathname);
      assert.equal((await request(url)).status,200,'combined images each include an accessible signed URL');
    }
    assert.ok(search.content.every(x=>x.type==='text'),'search stays text only');
    const signed=new URL(image.structuredContent.views[1].url);assert.ok(signed.searchParams.get('sig'));
    const publicPath=signed.pathname+signed.search;
    assert.equal((await request(publicPath)).status,200);
    signed.searchParams.set('expires','1');assert.equal((await request(signed.pathname+signed.search)).status,401);
    const update=new FormData();Object.entries({title:'已编辑私人测试人物',collection:'portrait',category:'自建人物',tags:'private-regression-persist',labels:'[]'}).forEach(([k,v])=>update.set(k,v));
    assert.equal((await admin('materials/'+record.id,{method:'PUT',body:update})).status,200);
    assert.equal((await items()).find(x=>x.id===record.id).ti,'已编辑私人测试人物');
    const invalid=new FormData();invalid.set('title','invalid');invalid.set('collection','portrait');invalid.append('images',new Blob(['<svg/>'],{type:'image/svg+xml'}),'image.png');
    assert.equal((await admin('materials',{method:'POST',body:invalid})).status,400);
    assert.equal((await admin('logout',{method:'POST'})).status,200);
    assert.equal((await admin('me')).status,401);
    console.log('PASS login, session isolation, CSRF, image validation, upload, edit, metadata removal, authenticated MCP, signed image links and logout.');
  }
}finally{await client.close();}
