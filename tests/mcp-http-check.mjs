import assert from 'node:assert/strict';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const endpoint = new URL(process.env.MCP_URL||'http://127.0.0.1:18788/mcp');
const origin = process.env.PUBLIC_ORIGIN||endpoint.origin;
const auth={authorization:'Bearer '+process.env.MCP_TOKEN};
const options={requestInit:{headers:auth}};
const client = new Client({name:'posewear-http-check',version:'1.0.0'});
async function call(name,args={}) {
  const result=await client.callTool({name:'posewear_'+name,arguments:args});
  assert.ok(!result.isError,JSON.stringify(result.content));
  return result.structuredContent;
}
try {
  await client.connect(new StreamableHTTPClientTransport(endpoint,options));
  const names=(await client.listTools()).tools.map(t=>t.name).sort();
  assert.deepEqual(names,['posewear_browse_references','posewear_compose_brief','posewear_get_filters','posewear_get_reference','posewear_list_collections','posewear_search_references','posewear_view_image']);
  const {collections}=await call('list_collections');
  assert.equal(collections.length,12);
  assert.ok(collections.every(c=>c.count>0));
  const found=await call('search_references',{collection:'pose',query:'坐姿',limit:2});
  assert.ok(found.items.length>0);
  assert.ok(found.total>found.items.length);
  const pick={collection:'pose',id:found.items[0].id,angle:0};
  const reference=await call('get_reference',{...pick,language:'zh'});
  assert.ok(reference.prompt);
  assert.ok(reference.image.url.startsWith('https://'));
  assert.equal(new URL(reference.page).origin,process.env.EXPECT_SITE||'https://yizi.zhengjiao.cc');
  const composed=await call('compose_brief',{references:[pick],language:'en',prompt:'Preserve the pose.'});
  assert.match(composed.brief,/Preserve the pose/);
  assert.equal(composed.references[0].url,reference.image.url);
  const invalid=await client.callTool({name:'posewear_get_reference',arguments:{...pick,angle:99999}});
  assert.equal(invalid.isError,true);
  const other=new Client({name:'independent-client',version:'1'});
  try {
    await other.connect(new StreamableHTTPClientTransport(endpoint,options));
    assert.equal((await other.listTools()).tools.length,7);
  } finally {await other.close();}
  assert.equal((await fetch(endpoint,{method:'OPTIONS',headers:{origin}})).status,204);
  assert.equal((await fetch(endpoint,{method:'POST',headers:{origin:'https://untrusted.example','content-type':'application/json'},body:'{}'})).status,403);
  assert.equal((await fetch(endpoint)).status,401);
  assert.equal((await fetch(endpoint,{headers:auth})).status,405);
  assert.equal((await fetch(endpoint,{method:'POST',headers:{authorization:'Bearer invalid'}})).status,401);
  const bad=await fetch(endpoint,{method:'POST',headers:{...auth,'content-type':'application/json',accept:'application/json, text/event-stream'},body:'{broken'});
  assert.equal(bad.status,400);
  const large=await fetch(endpoint,{method:'POST',headers:{...auth,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({data:'x'.repeat(70000)})});
  assert.equal(large.status,413);
  console.log('PASS MCP Streamable HTTP: initialization, 7 tools, 12 libraries, search, views, briefs, independent clients and request limits.');
} finally {await client.close();}
