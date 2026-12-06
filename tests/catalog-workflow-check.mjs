import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import sharp from 'sharp';
import { Client,InMemoryTransport } from '@modelcontextprotocol/client';
import { createReferenceServer } from '../mcp/tools.mjs';
import { queryCatalog } from '../mcp/catalog-query.mjs';
import { collections } from '../scripts/catalog-source.mjs';
const image=await sharp({create:{width:60,height:80,channels:3,background:'#edc9d1'}}).jpeg().toBuffer();
const fixture={pose:[{id:'cute-pose',zh:'比心站姿',en:'heart gesture',cat:'可爱',line:'全身·标准',angles:[{zh:'正面',en:'front',i:'https://images.example/front.jpg'},{zh:'侧面',en:'side',i:'https://images.example/side.jpg'}]},{id:'ordinary',zh:'普通站姿',cat:'站姿',angles:[{zh:'正面',i:'https://images.example/regular.jpg'}]},{id:'private',ti:'我的坐姿',private:true,kw:'生日 可爱',cat:'坐姿',angles:[{zh:'正面',i:'https://images.example/private.jpg'}]},{id:'hidden',a:1,cat:'可爱',angles:[{zh:'正面',i:'https://images.example/hidden.jpg'}]}],portrait:[{id:'portrait',ti:'短发',sec:'正脸',len:'短发',i:'https://images.example/person.jpg'}]};
const store={index:async()=>({site:'https://gallery.example/',assetHost:'https://images.example/'}),items:async type=>fixture[type]||[]};
let reads=0;const server=createReferenceServer({store,readImage:async ref=>{reads++;if(ref.url.includes('private'))throw Error('source unavailable');return {data:image.toString('base64'),mimeType:'image/jpeg',width:60,height:80};}});
const [left,right]=InMemoryTransport.createLinkedPair();const client=new Client({name:'workflow-check',version:'1'});
const call=async(name,args={})=>{const result=await client.callTool({name:'posewear_'+name,arguments:args});assert.ok(!result.isError,JSON.stringify(result.content));return result;};
try{
 await server.connect(right);await client.connect(left);
 const directory=(await call('list_collections')).structuredContent.collections;
 assert.ok(directory.find(c=>c.collection==='pose').filters.find(f=>f.field==='category').values.some(v=>v.value==='可爱'&&v.count===1));
 const filters=(await call('get_filters',{collection:'pose',field:'category'})).structuredContent;
 assert.equal(filters.count,3);assert.ok(filters.facets[0].values.some(v=>v.value==='可爱'));
 assert.equal(reads,0,'directory discovery does not load images');
 const search=(await call('search_references',{query:'帮我看看有哪些可爱的姿势'})).structuredContent;
 assert.equal(search.items[0].id,'cute-pose');assert.equal(search.total,2);assert.equal(reads,0);
 assert.deepEqual((await call('search_references',{collection:'pose',query:'kawaii',filters:{category:['可爱']}})).structuredContent.items.map(i=>i.id),['cute-pose']);
 assert.equal((await call('search_references',{collection:'pose',source:'private',filters:{tags:['可爱']}})).structuredContent.items[0].id,'private');
 assert.equal((await call('get_filters',{collection:'pose',field:'category',source:'private'})).structuredContent.facets[0].values[0].value,'坐姿');
 const sheet=await call('browse_references',{query:'可爱',collection:'pose'});assert.equal(sheet.structuredContent.items.length,2);assert.equal(sheet.structuredContent.imageFailures[0].number,2);
 const block=sheet.content.find(c=>c.type==='image');assert.ok(block);assert.equal((await sharp(Buffer.from(block.data,'base64')).metadata()).width,640);
 assert.deepEqual(sheet.structuredContent.items.map(i=>i.number),[1,2]);
 const page=(await call('search_references',{collection:'pose',query:'',limit:1,offset:1})).structuredContent;assert.equal(page.nextOffset,2);
 const none=(await call('browse_references',{collection:'portrait',query:'可爱'}));assert.equal(none.structuredContent.total,0);assert.ok(none.structuredContent.notes.some(n=>n.includes('没有统一')));assert.ok(none.structuredContent.availableFilters.length);assert.ok(none.content.every(c=>c.type==='text'));
 const unknown=await client.callTool({name:'posewear_search_references',arguments:{filters:{invented:['x']}}});assert.equal(unknown.isError,true);
 console.log('PASS directory/facet discovery, Chinese request parsing, aliases, exact filters, private tags, no-result guidance, numbered contact sheet and failed-cell mapping.');
}finally{await client.close();await server.close();}
// Verify the motivating example against real published metadata, not only fixtures.
const real={};for(const [type,{file}] of Object.entries(collections))try{real[type]=JSON.parse(await fs.readFile(new URL('../catalog-snapshot/'+file+'.json',import.meta.url),'utf8'));}catch{}
if(real.pose){const result=await queryCatalog({items:async t=>real[t]||[],query:'帮我看看有哪些可爱的姿势',filters:{},limit:6});assert.ok(result.total>=20);assert.ok(result.page.every(r=>r.item.cat==='可爱'));console.log('PASS actual catalog: natural-language cute poses ->',result.total,'matching records.');}
