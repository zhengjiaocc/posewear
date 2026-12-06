import fs from 'node:fs/promises';
import { catalogIndex, catalogNames, publishedSite, readCatalog } from './catalog-source.mjs';

// Keep metadata in the image; pictures remain links to their original publishers.
const index = await catalogIndex(process.env.POSEWEAR_CATALOG_URL || publishedSite);
const output = new URL('../catalog-snapshot/', import.meta.url);
await fs.mkdir(output, {recursive:true});
const summary = {};
function imageURLs(value) {
  if (Array.isArray(value)) return value.map(imageURLs);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (['t','m','i','o'].includes(key) && typeof item === 'string' && item && !/^https?:/.test(item)) {
      const localMedium = /^(?:[pcareysltf]\/(?:m|i)\/)/.test(item.replace(/^\//,''));
      return [key, new URL(item, localMedium ? index.site : index.assetHost).href];
    }
    return [key,imageURLs(item)];
  }));
}
for (const name of catalogNames) {
  const {items} = await readCatalog(index, name);
  if (!items.length) throw new Error('Empty catalog: '+name);
  await fs.writeFile(new URL(name+'.json',output), JSON.stringify(imageURLs(items)));
  summary[name] = items.length;
}
await fs.writeFile(new URL('source.json',output), JSON.stringify({site:index.site,assetHost:index.assetHost,counts:summary},null,2));
console.log(JSON.stringify(summary));
