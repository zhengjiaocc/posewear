import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createIdRegistry} from '../deploy/id-registry.mjs';
import {createReferenceServer} from '../mcp/tools.mjs';
import {Client,InMemoryTransport} from '@modelcontextprotocol/client';
import sharp from 'sharp';
const directory=await mkdtemp(path.join(os.tmpdir(),'posewear-id-test-'));
let db=new DatabaseSync(path.join(directory,'test.sqlite'));
try{
 let ids=createIdRegistry(db);
 const original={id:'old_p008',no:'P008',line:'上半身',cat:'可爱',zh:'比心',angles:[{zh:'正面',i:'https://images.example/front.png'},{zh:'侧面',i:'https://images.example/side.png'}]};
 const one=ids.assign('pose',[original])[0];assert.equal(one.material_uid,'POSE-000001');assert.equal(one.angles[1].image_uid,'POSE-000001-SIDE');
 const reordered=ids.assign('pose',[{...original,line:'新系列',angles:[original.angles[1],original.angles[0]]}])[0];assert.equal(reordered.material_uid,one.material_uid);assert.equal(reordered.angles[0].image_uid,one.angles[1].image_uid);
 assert.equal(ids.assign('depth',[original])[0].material_uid,'DEPTH-000001');assert.deepEqual(ids.paired('pose',original),{library:'depth',material_id:'DEPTH-000001'});
 const hair=ids.assign('hair',[{id:'H001',angles:[{zh:'棕发',i:'https://a.example/brown.png'},{zh:'黑发',i:'https://a.example/black.png'}]}])[0];assert.equal(hair.angles[0].image_uid,'HAIR-000001-V001');
 const editedHair=ids.assign('hair',[{id:'H001',angles:[{zh:'深棕',i:'https://b.example/brown.png'},{zh:'黑发',i:'https://b.example/black.png'}]}])[0];assert.equal(editedHair.angles[0].image_uid,hair.angles[0].image_uid);
 const custom={id:'custom-test',private:true,ti:'私人',angles:[{zh:'正面',i:'https://gallery.example/media/abc.webp'}]};
 const upload=ids.assign('portrait',[custom])[0];const moved=ids.assign('pose',[{...custom,angles:[{...custom.angles[0],zh:'新标签'}]}])[0];assert.equal(moved.material_uid,upload.material_uid);assert.equal(moved.angles[0].image_uid,upload.angles[0].image_uid);
 const replaced=ids.assign('pose',[{...custom,angles:[{zh:'正面',i:'https://gallery.example/media/replacement.webp'}]}])[0];assert.notEqual(replaced.angles[0].image_uid,upload.angles[0].image_uid);
 const two=ids.assign('pose',[{...original,id:'next'}])[0];assert.equal(two.material_uid,'POSE-000002');
 db.close();db=new DatabaseSync(path.join(directory,'test.sqlite'));ids=createIdRegistry(db);assert.equal(ids.assign('pose',[original])[0].material_uid,one.material_uid);
 assert.equal(ids.assign('pose',[{...original,id:'after-delete'}])[0].material_uid,'POSE-000003');
 const pixels=await sharp({create:{width:20,height:30,channels:3,background:'white'}}).jpeg().toBuffer();
 const server=createReferenceServer({store:{items:async type=>type==='pose'?[one]:[],index:async()=>({site:'https://gallery.example/',assetHost:'https://images.example/'})},readImage:async()=>({data:pixels.toString('base64'),mimeType:'image/jpeg',width:20,height:30})});
 const client=new Client({name:'stable-id-check',version:'1'});const[left,right]=InMemoryTransport.createLinkedPair();
 try{
  await server.connect(right);await client.connect(left);
  const call=async(name,args)=>{const r=await client.callTool({name,arguments:args});assert.ok(!r.isError,JSON.stringify(r.content));return r.structuredContent;};
  const list=await call('list_materials',{library:'pose',number:'pose-000001'});assert.equal(list.total,1);assert.equal(list.items[0].material_id,one.material_uid);assert.equal(list.items[0].original_number,'P008');
  assert.equal((await call('get_material',{library:'pose',material_id:one.material_uid})).legacy_material_id,original.id);
  assert.equal((await call('get_material',{library:'pose',material_id:original.id})).material_id,one.material_uid);
  const image=await call('view_images',{items:[{library:'pose',image_id:one.angles[1].image_uid}]});assert.equal(image.items[0].view_id,'side');assert.equal(image.items[0].image_id,one.angles[1].image_uid);
 }finally{await client.close();await server.close();}
 console.log('PASS stable material/image IDs, restart, reorder, renamed series/variant, moved private material, replacement, non-reuse, related library and MCP aliases.');
}finally{db.close();await rm(directory,{recursive:true,force:true});}
