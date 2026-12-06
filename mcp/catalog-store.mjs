import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { catalogIndex, collections, publishedSite, readCatalog } from '../scripts/catalog-source.mjs';

export function createCatalogStore({directory,source=process.env.POSEWEAR_CATALOG_URL||publishedSite}={}) {
  let metadata;
  const records = new Map();
  async function localIndex() {
    const html = await fs.readFile(path.join(directory,'index.html'),'utf8');
    const site = html.match(/rel="canonical"[^>]*href="([^"]+)"/)?.[1];
    if(!site) throw new Error('Missing canonical site');
    const script = html.match(/src="\/assets\/(app\.[a-f0-9]+\.js)"/)?.[1];
    if(!script) throw new Error('Missing gallery script');
    const app = await fs.readFile(path.join(directory,'assets',script),'utf8');
    const files = new Map();
    for(const match of app.matchAll(/['"]\/assets\/([a-z]+)\.([a-f0-9]+)\.json['"]/g)) {
      files.set(match[1],{filename:`${match[1]}.${match[2]}.json`,digest:match[2]});
    }
    return {site,assetHost:new URL(app.match(/const AH=['"]([^'"]*)['"]/)?.[1]||site,site).href,files};
  }
  function index() {
    metadata ??= (directory?localIndex():catalogIndex(source)).catch(error=>{metadata=undefined;throw error;});
    return metadata;
  }
  async function load(type) {
    const meta = await index();
    const name = collections[type].file;
    if(!directory) return (await readCatalog(meta,name)).items;
    const entry = meta.files.get(name);
    if(!entry) throw new Error('Missing catalog: '+name);
    const text = await fs.readFile(path.join(directory,'assets',entry.filename),'utf8');
    if(createHash('sha256').update(text).digest('hex').slice(0,entry.digest.length)!==entry.digest) throw new Error('Catalog fingerprint mismatch');
    const data=JSON.parse(text);
    const items=Array.isArray(data)?data:data.items;
    if(!Array.isArray(items)) throw new Error('Invalid catalog');
    return items;
  }
  function items(type) {
    if(!records.has(type)) records.set(type,load(type).catch(error=>{records.delete(type);throw error;}));
    return records.get(type);
  }
  return {index,items};
}
