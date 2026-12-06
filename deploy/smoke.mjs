import assert from 'node:assert/strict';
import { catalogIndex,catalogNames,readCatalog } from '../scripts/catalog-source.mjs';
const base = process.env.U || 'http://127.0.0.1:8080/';
const publicOrigin = process.env.PUBLIC_ORIGIN || new URL(base).origin;
const anonymous=await fetch(base,{redirect:'manual'});
assert.equal(anonymous.status,302);
assert.equal((await fetch(new URL('/mcp',base),{method:'POST'})).status,401);
const originalFetch=globalThis.fetch;
globalThis.fetch=(input,init={})=>{const headers=new Headers(init.headers);headers.set('authorization','Bearer '+process.env.MCP_TOKEN);return originalFetch(input,{...init,headers});};
const home = await fetch(base);
assert.equal(home.status,200);
const policy=home.headers.get('content-security-policy');
assert.ok(policy?.includes('frame-ancestors'));
assert.ok(!policy.includes('upgrade-insecure-requests'),'HTTP port must remain accessible');
assert.match(await home.text(),/非官方自部署/);
const health = await (await fetch(new URL('/health',base))).json();
assert.equal(health.status,'ok');
const index=await catalogIndex(base);
for(const name of catalogNames){
  const {items}=await readCatalog(index,name);
  assert.ok(items.length>0);
  console.log(name+': '+items.length);
}
assert.equal((await fetch(new URL('/api/proxy',base),{method:'OPTIONS'})).status,204);
assert.equal((await fetch(new URL('/api/proxy',base))).status,403);
const sameOrigin = await fetch(new URL('/api/proxy',base),{headers:{origin:publicOrigin}});
assert.equal(sameOrigin.status,400,'Same-origin browser request must pass origin validation');
assert.match(await sameOrigin.text(),/x-target-url/);
const crossOrigin = await fetch(new URL('/api/proxy',base),{headers:{origin:'https://untrusted.example'}});
assert.equal(crossOrigin.status,403);
for(const target of ['http://127.0.0.1/v1/images/generations','http://172.17.0.1/v1/images/generations']){
  const response=await fetch(new URL('/api/proxy',base),{headers:{origin:publicOrigin,'x-target-url':target,'x-proxy-custom':'1'}});
  assert.ok([403,502].includes(response.status),'Private network target denied');
}
assert.equal((await fetch(new URL('/missing-page',base))).status,404);
console.log('PASS: homepage, security headers, all catalogs, proxy boundaries, 404 and health.');
