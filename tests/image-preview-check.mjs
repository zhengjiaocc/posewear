import assert from 'node:assert/strict';
import sharp from 'sharp';
import { Client,InMemoryTransport } from '@modelcontextprotocol/client';
import { createReferenceServer } from '../mcp/tools.mjs';
import { createPreviewReader } from '../mcp/image-preview.mjs';
const input=await sharp({create:{width:2200,height:1000,channels:3,background:'#becee4'}}).png().toBuffer();
const fetchImage=async url=>{
  assert.equal(url,'https://images.example/side.png');
  return new Response(input,{headers:{'content-type':'image/png'}});
};
const reader=createPreviewReader({fetchImage});
const store={index:async()=>({site:'https://gallery.example/',assetHost:'https://images.example/'}),items:async type=>type==='portrait'?[{id:'test-person',ti:'Test person',zh:'正面与侧面',angles:[{zh:'正面',i:'https://images.example/front.png'},{zh:'侧面',en:'side',i:'https://images.example/side.png',o:'original-side.png'}]},{id:'hidden-person',a:1,angles:[{i:'https://images.example/side.png'}]}]:[]};
const server=createReferenceServer({store,readImage:reader});
const client=new Client({name:'image-result-test',version:'1'});
const [left,right]=InMemoryTransport.createLinkedPair();
try {
  await server.connect(right);await client.connect(left);
  assert.equal((await client.listTools()).tools.length,5);
  const search=await client.callTool({name:'list_materials',arguments:{library:'portrait',keyword:'Test'}});
  assert.ok(search.content.every(x=>x.type==='text'));
  const result=await client.callTool({name:'view_images',arguments:{items:[{library:'portrait',material_id:'test-person',view_id:'side'}],detail:'high'}});
  assert.ok(!result.isError,JSON.stringify(result.content));
  const block=result.content.find(x=>x.type==='image');assert.ok(block);assert.equal(block.mimeType,'image/jpeg');
  const bytes=Buffer.from(block.data,'base64');const metadata=await sharp(bytes).metadata();assert.equal(metadata.format,'jpeg');assert.equal(metadata.width,1600);assert.ok(metadata.height<=1600);assert.ok(bytes.length<=1024*1024);
  assert.equal(JSON.parse(result.content[0].text).items[0].view_id,'side');
  const links=result.structuredContent.items[0];assert.equal(links.url,'https://images.example/side.png');assert.equal(links.original_url,'https://images.example/original-side.png');
  assert.deepEqual(JSON.parse(result.content[0].text).items,result.structuredContent.items,'links available in both text and structured results');
  for(const args of [{material_id:'test-person',view_id:'missing'},{material_id:'missing'},{material_id:'hidden-person'}]){
    const failed=await client.callTool({name:'view_images',arguments:{items:[{library:'portrait',...args}]}});assert.equal(failed.isError,true);
  }
  const privateUrl='https://gallery.example/media/'+'a'.repeat(32)+'.webp';let localReads=0;
  const local=createPreviewReader({site:'https://gallery.example',privateStore:{media:async url=>{assert.equal(url.pathname,new URL(privateUrl).pathname);localReads++;return input;}},fetchImage:()=>{throw Error('Private pictures must not be fetched over HTTP');}});
  assert.equal((await local({url:privateUrl})).mimeType,'image/jpeg');assert.equal(localReads,1);
  for(const response of [new Response('redirect',{status:302,headers:{location:'http://127.0.0.1'}}),new Response('<html/>',{headers:{'content-type':'text/html'}}),new Response('no',{headers:{'content-type':'image/png','content-length':String(13*1024*1024)}}),new Response('invalid-image',{headers:{'content-type':'image/png'}})]){
    await assert.rejects(()=>createPreviewReader({fetchImage:async()=>response})({url:'https://images.example/side.png'}));
  }
  await assert.rejects(()=>reader({url:'http://127.0.0.1/test.png'}));
  console.log('PASS standard MCP image content, selected angle, resized JPEG, private local read, visibility, source failures and limits.');
}finally{await client.close();await server.close();}
