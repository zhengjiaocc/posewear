import assert from 'node:assert/strict';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const endpoint = new URL(process.env.MCP_URL||'http://127.0.0.1:18788/mcp');
const origin = process.env.PUBLIC_ORIGIN||endpoint.origin;
const auth={authorization:'Bearer '+process.env.MCP_TOKEN};
const options={requestInit:{headers:auth}};
const client = new Client({name:'posewear-http-check',version:'1.0.0'});
async function call(name,args={}) {
  const result=await client.callTool({name,arguments:args});
  assert.ok(!result.isError,JSON.stringify(result.content));
  return result.structuredContent;
}
try {
  await client.connect(new StreamableHTTPClientTransport(endpoint,options));
  const names=(await client.listTools()).tools.map(t=>t.name).sort();
  assert.deepEqual(names,['get_catalog','get_library','get_material','list_materials','view_images']);
  const catalog=await call('get_catalog',{});assert.equal(catalog.groups.length,4);assert.equal(catalog.groups.flatMap(g=>g.libraries).length,12);
  const library=await call('get_library',{library:'pose'});assert.ok(library.filters.find(f=>f.field==='series'));assert.ok(library.filters.find(f=>f.field==='category').values.some(v=>v.value==='可爱'));
  const found=await call('list_materials',{library:'pose',filters:{category:['可爱']},page_size:2});assert.ok(found.total>2);
  const material=await call('get_material',{library:'pose',material_id:found.items[0].material_id});assert.ok(material.views.some(v=>v.view_id==='front'));assert.ok(material.description.zh);
  const ambiguous=await call('list_materials',{library:'pose',number:'P002'});assert.equal(ambiguous.number_ambiguous,true);assert.ok(ambiguous.items.some(i=>i.legacy_material_id==='upper80v2_P002'));
  const p008=await call('list_materials',{library:'pose',keyword:'姿势 p008'});assert.equal(p008.total,4);assert.equal(p008.applied.number,'P008');assert.equal(p008.suggested_call.tool,'view_images');
  const full008=await call('list_materials',{library:'pose',number:'P008',filters:{series:['全身·性感']}});assert.equal(full008.total,1);assert.equal(full008.items[0].legacy_material_id,'full_sexy_P008');
  const upper008=await call('list_materials',{library:'pose',keyword:'上半身 p008'});assert.equal(upper008.total,1);assert.equal(upper008.items[0].legacy_material_id,'upper80v2_P008');
  const mistaken=await client.callTool({name:'get_material',arguments:{library:'pose',material_id:'p008'}});assert.equal(mistaken.isError,true);assert.equal(mistaken.structuredContent.retry.tool,'list_materials');
  const invalid=await client.callTool({name:'list_materials',arguments:{library:'pose',filters:{color:['黑']}}});assert.equal(invalid.isError,true);
  const missing=await client.callTool({name:'get_material',arguments:{library:'pose',material_id:'P002'}});assert.equal(missing.isError,true);
  assert.match(material.material_id,/^POSE-\d{6}$/);assert.ok(material.views.every(v=>v.image_id.startsWith(material.material_id+'-')));
  const unique=await call('list_materials',{library:'pose',number:material.material_id});assert.equal(unique.total,1);assert.equal(unique.items[0].material_id,material.material_id);
  const other=new Client({name:'independent-client',version:'1'});
  try {
    await other.connect(new StreamableHTTPClientTransport(endpoint,options));
    assert.equal((await other.listTools()).tools.length,5);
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
  console.log('PASS MCP Streamable HTTP: initialization, 5 tools, 12 libraries, scoped filters, display numbers, stable views, independent clients and request limits.');
} finally {await client.close();}
