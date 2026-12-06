import sharp from 'sharp';
import { publicFetch } from '../deploy/public-fetch.mjs';

const MAX_DOWNLOAD=12*1024*1024;
const OUTPUT_LIMIT=1024*1024;
// URLs come exclusively from an already authorized catalog record, never a tool URL parameter.
export function createPreviewReader({privateStore,site,fetchImage=publicFetch}={}) {
  return async function readPreview(reference,{maxEdge=1600,timeoutMs=20000}={}) {
    let bytes;
    const url=new URL(reference.url);
    if(privateStore && url.origin===new URL(site).origin && /^\/media\/[a-f0-9]{32}\.webp$/.test(url.pathname)) {
      bytes=await privateStore.media(url);
    } else {
      if(url.protocol!=='https:'||url.username||url.password||url.port)throw Error('Unsupported image address');
      const response=await fetchImage(url.href,{timeoutMs});
      if(!response.ok){await response.body?.cancel();throw Error('Image source unavailable (HTTP '+response.status+')');}
      if(!/^image\/(jpeg|png|webp)(?:;|$)/i.test(response.headers.get('content-type')||'')) {
        await response.body?.cancel();throw Error('Image source returned an unsupported format');
      }
      if(Number(response.headers.get('content-length')||0)>MAX_DOWNLOAD){await response.body?.cancel();throw Error('Image exceeds download limit');}
      const reader=response.body?.getReader();if(!reader)throw Error('Image source returned no data');
      const chunks=[];let size=0;
      try {
        while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_DOWNLOAD)throw Error('Image exceeds download limit');chunks.push(Buffer.from(value));}
        bytes=Buffer.concat(chunks);
      } finally {await reader.cancel().catch(()=>{});}
    }
    if(bytes.length>MAX_DOWNLOAD)throw Error('Image exceeds download limit');
    try {
      const pipeline=sharp(bytes,{limitInputPixels:40000000,animated:false});
      const metadata=await pipeline.metadata();
      if(!['jpeg','png','webp'].includes(metadata.format)||(metadata.pages||1)>1)throw Error();
      let output=await pipeline.rotate().resize({width:maxEdge,height:maxEdge,fit:'inside',withoutEnlargement:true}).flatten({background:'#ffffff'}).jpeg({quality:85}).toBuffer({resolveWithObject:true});
      if(output.data.length>OUTPUT_LIMIT)output=await sharp(output.data).resize({width:1200,height:1200,fit:'inside',withoutEnlargement:true}).jpeg({quality:65}).toBuffer({resolveWithObject:true});
      if(output.data.length>OUTPUT_LIMIT)throw Error();
      return {data:output.data.toString('base64'),mimeType:'image/jpeg',width:output.info.width,height:output.info.height};
    } catch {throw Error('Image could not be decoded within preview limits');}
  };
}
