import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import sharp from 'sharp';
import {Client,InMemoryTransport} from '@modelcontextprotocol/client';
import {createReferenceServer} from '../mcp/tools.mjs';
import {collections} from '../scripts/catalog-source.mjs';
import {listLibrary,materialViews} from '../mcp/library-model.mjs';
import {contactSheet,contactSheetLabels} from '../mcp/contact-sheet.mjs';
const bytes=await sharp({create:{width:60,height:80,channels:3,background:'#edc9d1'}}).jpeg().toBuffer();
const fixture={pose:[
 {id:'full_single_P002',no:'P002',zh:'坐姿',line:'全身·标准',cat:'坐姿',angles:[{zh:'正面',en:'front view',i:'https://images.example/front.jpg'},{zh:'侧面',en:'side view',i:'https://images.example/side.jpg'}]},
 {id:'upper80v2_P002',no:'P002',zh:'比心',line:'上半身',cat:'可爱',angles:[{zh:'侧面',en:'side view',i:'https://images.example/cute-side.jpg'},{zh:'正面',en:'front view',i:'https://images.example/cute-front.jpg'}]},
 {id:'private',no:'自定义',ti:'私人姿势',private:true,line:'自定义',cat:'坐姿',kw:'生日 可爱',angles:[{zh:'正面',i:'https://images.example/private.jpg'}]},
 {id:'hidden',no:'P002',a:1,line:'双人互动',cat:'贴脸',angles:[{zh:'正面',i:'https://images.example/hidden.jpg'}]},
],depth:[{id:'full_single_P002',no:'P002',zh:'深度坐姿',line:'全身·标准',cat:'坐姿',angles:[{zh:'侧面',en:'side view',i:'https://images.example/depth-side.jpg'},{zh:'正面',en:'front view',i:'https://images.example/depth-front.jpg'}]}],portrait:[{id:'face',no:'F001',ti:'短发',sec:'正脸',len:'短发',i:'https://images.example/person.jpg'}],hair:[{id:'H001',ti:'长发',cat:'发型',angles:[{zh:'棕发',en:'brown hair',i:'https://images.example/brown.jpg'},{zh:'黑发',en:'black hair',i:'https://images.example/black.jpg'}]}]};
const store={index:async()=>({site:'https://gallery.example/',assetHost:'https://images.example/'}),items:async type=>fixture[type]||[]};
let reads=0;const selected=[];
const server=createReferenceServer({store,readImage:async ref=>{reads++;selected.push(ref.url);if(ref.url.includes('private'))throw Error('unavailable');return {data:bytes.toString('base64'),mimeType:'image/jpeg',width:60,height:80};}});
const client=new Client({name:'library-workflow-test',version:'2'});const [left,right]=InMemoryTransport.createLinkedPair();
const raw=(name,args={})=>client.callTool({name,arguments:args});
const call=async(name,args={})=>{const r=await raw(name,args);assert.ok(!r.isError,JSON.stringify(r.content));return r;};
try{
 await server.connect(right);await client.connect(left);
 const tools=(await client.listTools()).tools;assert.equal(tools.length,5);assert.ok(tools.every(t=>t.description.length>100));
 assert.deepEqual((await call('get_catalog')).structuredContent.groups.map(g=>g.name),['姿态','人物造型','服饰','环境与物件']);
 const lib=(await call('get_library',{library:'pose'})).structuredContent;
 assert.deepEqual(lib.filters.map(f=>f.field),['series','category','angle','tags']);
 assert.equal(lib.filters.find(f=>f.field==='category').values.find(v=>v.value==='可爱').count,1);
 const dependent=(await call('get_library',{library:'pose',filters:{series:['上半身']},field:'category'})).structuredContent;
 assert.deepEqual(dependent.filters[0].values,[{value:'可爱',count:1}]);
 const p002=(await call('list_materials',{library:'pose',number:'P002'})).structuredContent;
 assert.equal(p002.total,2);assert.equal(p002.number_ambiguous,true);assert.ok(p002.items.every(i=>i.number==='P002'));
 const upper=(await call('list_materials',{library:'pose',number:'P002',filters:{series:['上半身']}})).structuredContent;
 assert.equal(upper.total,1);assert.equal(upper.items[0].material_id,'upper80v2_P002');
 assert.equal((await call('list_materials',{library:'pose',source:'private',filters:{tags:['可爱']}})).structuredContent.items[0].material_id,'private');
 for(const [name,input,code] of [
  ['list_materials',{number:'P002'},null],['list_materials',{library:'pose',filters:{color:['黑']}},'UNSUPPORTED_FILTER'],
  ['list_materials',{library:'pose',filters:{category:['不存在']}},'INVALID_FILTER_VALUE'],
  ['get_material',{library:'pose',material_id:'P002'},'MATERIAL_NOT_FOUND'],
  ['view_images',{items:[{library:'pose',material_id:'full_single_P002',view_id:'1'}]},'INVALID_VIEW'],
 ]){const r=await raw(name,input);assert.equal(r.isError,true);if(code)assert.equal(JSON.parse(r.content[0].text).code,code);}
 const first=(await call('list_materials',{library:'pose',page_size:1})).structuredContent;
 const next=(await call('list_materials',{library:'pose',page_size:1,cursor:first.next_cursor})).structuredContent;
 assert.notEqual(first.items[0].material_id,next.items[0].material_id);
 const wrong=await raw('list_materials',{library:'depth',page_size:1,cursor:first.next_cursor});assert.equal(JSON.parse(wrong.content[0].text).code,'INVALID_CURSOR');
 const detail=(await call('get_material',{library:'depth',material_id:'full_single_P002'})).structuredContent;assert.equal(detail.views.find(v=>v.view_id==='side').url,'https://images.example/depth-side.jpg');
 const hair=(await call('get_material',{library:'hair',material_id:'H001'})).structuredContent;assert.ok(hair.views.every(v=>v.kind==='variant'));assert.notEqual(hair.views[0].view_id,hair.views[1].view_id);
 assert.equal(reads,0,'directory/list/details never download pictures');
 const sheet=await call('view_images',{items:[{library:'pose',material_id:'full_single_P002',view_id:'side'},{library:'depth',material_id:'full_single_P002',view_id:'side'},{library:'pose',material_id:'private'}]});
 assert.deepEqual(selected,['https://images.example/side.jpg','https://images.example/depth-side.jpg','https://images.example/private.jpg']);
 assert.deepEqual(sheet.structuredContent.items.map(x=>x.number),[1,2,3]);assert.equal(sheet.structuredContent.image_failures[0].number,3);
 assert.deepEqual(sheet.structuredContent.items.map(x=>x.url),selected,'every selected image has its own URL, including failed cells');
 assert.ok(sheet.structuredContent.items.every(x=>x.original_url===null),'missing originals are not fabricated');
 assert.deepEqual(JSON.parse(sheet.content[0].text).items,sheet.structuredContent.items);
 assert.deepEqual(contactSheetLabels(sheet.structuredContent.items[0],0).map(line=>line.text),['#1  坐姿','全身·标准 · 坐姿 · 侧面','full_single_P002','full_single_P002:side']);
 const block=sheet.content.find(x=>x.type==='image');assert.equal((await sharp(Buffer.from(block.data,'base64')).metadata()).width,960);
 assert.equal(sheet.structuredContent.rows,1);assert.equal(sheet.structuredContent.columns,3);
 const defaultView=(await call('view_images',{items:[{library:'pose',material_id:'upper80v2_P002'}]})).structuredContent.items[0];assert.equal(defaultView.view_id,'front');assert.equal(defaultView.used_default_view,true);
 const missing=await raw('view_images',{items:[{library:'pose',material_id:'hidden'}]});assert.equal(missing.isError,true);
 console.log('PASS exact five-tool workflow: hierarchy, required library, scoped facets, repeated numbers, unique identity, cursors, semantic views/variants, image mapping and visibility.');
}finally{await client.close();await server.close();}
// Five angles and six candidates stay in one row, with readable IDs below each image.
for(const count of [2,5,6]){
 const candidates=Array.from({length:count},(_,i)=>({material_id:'POSE-000216',name:'站立姿势 '+i,view_id:['front','high','low','side','oblique','back'][i],view_label:['正面','俯拍','仰拍','侧面','斜侧','背面'][i],attributes:{series:['全身'],category:['姿势']},image_id:`POSE-000216-${['FRONT','HIGH','LOW','SIDE','OBLIQUE','BACK'][i]}`}));
 assert.deepEqual(contactSheetLabels(candidates[0],0),[{kind:'title',text:'#1  站立姿势 0'},{kind:'detail',text:'全身 · 姿势 · 正面'},{kind:'id',text:'POSE-000216-FRONT'}]);
 const sheet=await contactSheet(candidates,async()=>({data:bytes.toString('base64')}));
 const data=Buffer.from(sheet.data,'base64'),meta=await sharp(data).metadata();
 assert.equal(meta.width,320*count);assert.equal(meta.height,434);assert.equal(sheet.rows,1);
 const footer=await sharp(data).extract({left:0,top:350,width:320,height:84}).raw().toBuffer();
 assert.ok(footer.some(value=>value<100),'key image info must be printed below the image');
 const alternate=await contactSheet(candidates.map(c=>({...c,image_id:c.image_id.replace('000216','999999')})),async()=>({data:bytes.toString('base64')}));
 const changed=await sharp(Buffer.from(alternate.data,'base64')).extract({left:0,top:350,width:320,height:84}).raw().toBuffer();
 assert.notDeepEqual(footer,changed,'printed image id must reflect the permanent image ID');
}
{
 const candidates=[{image_id:'POSE-000216-FRONT'},{image_id:'PORTRAIT-000001-'+ 'X'.repeat(90)+'<&'}];
 const idLines=contactSheetLabels(candidates[1],1).filter(line=>line.kind==='id');
 assert.equal(idLines.map(line=>line.text).join(''),candidates[1].image_id,'wrapped IDs must remain complete, including XML characters');
 assert.ok(idLines.every(line=>line.text.length<=27));
 const sheet=await contactSheet(candidates,async candidate=>{if(candidate===candidates[1])throw Error('unavailable');return {data:bytes.toString('base64')};});
 assert.equal(sheet.columns,2);assert.deepEqual(sheet.failures.map(f=>f.number),[2]);
 assert.ok(sheet.height>434,'long IDs wrap only the footer without clipping or adding an image row');
 const longName=contactSheetLabels({...candidates[0],name:'中文长名称'.repeat(20),view_label:'侧面',attributes:{series:['系列'.repeat(30)],category:['分类']}},0);
 assert.equal(longName.filter(line=>line.kind==='title').length,2);
 assert.ok(longName.filter(line=>line.kind==='title').at(-1).text.endsWith('…'));
 assert.equal(longName.filter(line=>line.kind==='detail').length,2);
 assert.equal(longName.filter(line=>line.kind==='id').map(line=>line.text).join(''),candidates[0].image_id);
}
console.log('PASS single-row contact sheets for 2/5/6 images, printed permanent IDs, long IDs and failed cell positions.');
const real={};for(const [id,{file}]of Object.entries(collections))try{real[id]=JSON.parse(await fs.readFile(new URL('../catalog-snapshot/'+file+'.json',import.meta.url),'utf8'));}catch{}
if(real.pose){
 const all=listLibrary('pose',real.pose,{number:'P002'});assert.equal(all.total,4);assert.equal(all.number_ambiguous,true);
 const safe=listLibrary('pose',real.pose.filter(i=>!i.a),{number:'P002'});assert.equal(safe.total,2);
 for(const keyword of ['p008','姿势 p008','查一下姿势p008这张图','查看姿势 P008 图片','Ｐ００８']){
  const r=listLibrary('pose',real.pose.filter(i=>!i.a),{keyword});assert.equal(r.total,2,keyword);assert.equal(r.applied.number,'P008');assert.equal(r.number_ambiguous,true);assert.equal(r.suggested_call.arguments.items.length,2);
 }
 const numbered=listLibrary('pose',real.pose.filter(i=>!i.a),{number:'p008',keyword:'姿势 p008'});assert.equal(numbered.total,2);
 const narrowed=listLibrary('pose',real.pose.filter(i=>!i.a),{keyword:'上半身 P008'});assert.equal(narrowed.total,1);assert.equal(narrowed.items[0].material_id,'upper80v2_P008');
 assert.equal(listLibrary('pose',real.pose.filter(i=>!i.a),{keyword:'姿势 p008 不存在的特征'}).total,0,'do not silently drop real descriptive constraints');
 assert.equal(listLibrary('pose',real.pose.filter(i=>!i.a),{keyword:'姿势 p0080'}).total,0,'do not match P008 as substring');
 const calls=listLibrary('pose',real.pose.filter(i=>!i.a),{keyword:'姿势 p008'}).suggested_call;assert.equal(calls.tool,'view_images');assert.ok(calls.arguments.items.every(i=>i.library==='pose'&&i.view_id==='front'));
 const cute=listLibrary('pose',real.pose,{filters:{series:['上半身'],category:['可爱']}});assert.equal(cute.total,25);
 assert.deepEqual(materialViews('pose',real.pose.find(i=>i.id==='full_sexy_P018')).map(v=>v.view_id),['front','high','side','oblique']);
 const pose=materialViews('pose',real.pose.find(i=>i.id==='full_single_P002')).find(v=>v.view_id==='high');
 const depth=materialViews('depth',real.depth.find(i=>i.id==='full_single_P002')).find(v=>v.view_id==='high');assert.notEqual(pose.index,depth.index);
 console.log('PASS actual catalogs: P002 four series / two visible, 25 cute upper-body poses, missing low view and differing pose/depth order.');
}
