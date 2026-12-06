import sharp from 'sharp';
export async function contactSheet(candidates,load){
  const width=320,height=380,columns=Math.min(3,candidates.length),rows=Math.ceil(candidates.length/columns),layers=[],failures=[];
  // At most two upstream downloads at a time; failed cells keep their original numbers.
  for(let start=0;start<candidates.length;start+=2)await Promise.all(candidates.slice(start,start+2).map(async(candidate,j)=>{
    const index=start+j;const left=(index%columns)*width,top=Math.floor(index/columns)*height;
    try {const preview=await load(candidate);const data=await sharp(Buffer.from(preview.data,'base64')).resize({width:300,height:330,fit:'contain',background:'#f4f4f4'}).jpeg().toBuffer();layers.push({input:data,left:left+10,top:top+40});}
    catch{failures.push({number:index+1,error:'图片源暂不可读取；可稍后用 view_images 单独重试该素材与视角。'});}
    const label=Buffer.from(`<svg width="320" height="38"><rect width="320" height="38" fill="#fff"/><text x="14" y="27" font-family="sans-serif" font-size="22" fill="#222">${index+1}</text></svg>`);
    layers.push({input:label,left,top});
  }));
  const output=await sharp({create:{width:columns*width,height:rows*height,channels:3,background:'#f4f4f4'}}).composite(layers).jpeg({quality:80}).toBuffer();
  return {data:output.toString('base64'),mimeType:'image/jpeg',failures:failures.sort((a,b)=>a.number-b.number)};
}
