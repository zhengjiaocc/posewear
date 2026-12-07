import sharp from 'sharp';
const escapeXML=value=>String(value).replace(/[<>&"']/g,char=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[char]));
export async function contactSheet(candidates,load){
  const labels=candidates.map(candidate=>String(candidate.image_id||`${candidate.material_id}:${candidate.view_id}`).match(/.{1,30}/gu)||['']);
  const width=320,footerTop=350,footerHeight=Math.max(64,34+Math.max(...labels.map(lines=>lines.length))*20),height=footerTop+footerHeight,columns=candidates.length,layers=[],failures=[];
  // At most two upstream downloads at a time; failed cells keep their original numbers.
  for(let start=0;start<candidates.length;start+=2)await Promise.all(candidates.slice(start,start+2).map(async(candidate,j)=>{
    const index=start+j,left=index*width;
    try {const preview=await load(candidate);const data=await sharp(Buffer.from(preview.data,'base64')).resize({width:300,height:330,fit:'contain',background:'#f4f4f4'}).jpeg().toBuffer();layers.push({input:data,left:left+10,top:10});}
    catch{failures.push({number:index+1,error:'图片源暂不可读取；可稍后用 view_images 单独重试该素材与视角。'});}
    const label=Buffer.from(`<svg width="320" height="${footerHeight}"><rect width="320" height="${footerHeight}" fill="#fff"/><text x="14" y="22" font-family="sans-serif" font-size="16" fill="#555">#${index+1}</text><text font-family="monospace" font-size="16" fill="#222">${labels[index].map((line,i)=>`<tspan x="14" y="${46+i*20}">${escapeXML(line)}</tspan>`).join('')}</text></svg>`);
    layers.push({input:label,left,top:footerTop});
  }));
  const output=await sharp({create:{width:columns*width,height,channels:3,background:'#f4f4f4'}}).composite(layers).jpeg({quality:80}).toBuffer();
  return {data:output.toString('base64'),mimeType:'image/jpeg',width:columns*width,height,columns,rows:1,failures:failures.sort((a,b)=>a.number-b.number)};
}
