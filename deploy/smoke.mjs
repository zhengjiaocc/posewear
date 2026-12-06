import assert from 'node:assert/strict';
import { catalogIndex,catalogNames,readCatalog } from '../scripts/catalog-source.mjs';
const base = process.env.U || 'http://127.0.0.1:8080/';
const publicOrigin = process.env.PUBLIC_ORIGIN || new URL(base).origin;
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
assert.equal((await fetch(new URL('/api/proxy',base),{method:'POST'})).status,405);
assert.equal((await fetch(new URL('/missing-page',base))).status,404);
console.log('PASS: homepage, security headers, all catalogs, removed generation API, 404 and health.');
