import sharp from 'sharp';
const escapeXML=value=>String(value).replace(/[<>&"']/g,char=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[char]));
const wrapASCII=value=>String(value||'').match(/.{1,27}/g)||[''];
const wrapLabel=(value,cells=34,maxLines=2)=>{const lines=[];let line='',used=0;for(const char of String(value||'').replace(/[\r\n\t]+/g,' ').trim()){const width=char.codePointAt(0)>255?2:1;if(used+width>cells){lines.push(line);line='';used=0;}line+=char;used+=width;}if(line)lines.push(line);if(lines.length>maxLines){lines.length=maxLines;lines[maxLines-1]=lines[maxLines-1].slice(0,-1)+'…';}return lines;};
export function contactSheetLabels(candidate,index){const attributes=candidate.attributes||{};const facets=[...(attributes.series||[]),...(attributes.category||[]),candidate.view_label||candidate.view_id].filter(Boolean);const imageId=String(candidate.image_id||`${candidate.material_id||'unknown'}:${candidate.view_id||'default'}`);const materialId=String(candidate.material_id||'');return [...wrapLabel(`#${index+1}  ${candidate.name||materialId||imageId}`,34,2).map(text=>({kind:'title',text})),...wrapLabel([...new Set(facets)].join(' · '),36,2).map(text=>({kind:'detail',text})),...(materialId&&!imageId.startsWith(materialId+'-')?wrapASCII(materialId).map(text=>({kind:'id',text})):[]),...wrapASCII(imageId).map(text=>({kind:'id',text}))];}
export async function contactSheet(candidates,load){
  const labels=candidates.map(contactSheetLabels);
  const width=320,footerTop=350,footerHeight=18+Math.max(...labels.map(lines=>lines.length))*22,height=footerTop+footerHeight,columns=candidates.length,layers=[],failures=[];
  // At most two upstream downloads at a time; failed cells keep their original numbers.
  for(let start=0;start<candidates.length;start+=2)await Promise.all(candidates.slice(start,start+2).map(async(candidate,j)=>{
    const index=start+j,left=index*width;
    try {const preview=await load(candidate);const data=await sharp(Buffer.from(preview.data,'base64')).resize({width:300,height:330,fit:'contain',background:'#f4f4f4'}).jpeg().toBuffer();layers.push({input:data,left:left+10,top:10});}
    catch{failures.push({number:index+1,error:'图片源暂不可读取；可稍后用 view_images 单独重试该素材与视角。'});}
    const label=Buffer.from(`<svg width="320" height="${footerHeight}"><rect width="320" height="${footerHeight}" fill="#fff"/><g font-family="Noto Sans CJK SC,Microsoft YaHei,DejaVu Sans,sans-serif">${labels[index].map((line,i)=>`<text x="14" y="${22+i*22}" font-size="${line.kind==='title'?16:14}" fill="${line.kind==='title'?'#222':line.kind==='detail'?'#666':'#333'}">${escapeXML(line.text)}</text>`).join('')}</g></svg>`);
    layers.push({input:label,left,top:footerTop});
  }));
  const output=await sharp({create:{width:columns*width,height,channels:3,background:'#f4f4f4'}}).composite(layers).jpeg({quality:80}).toBuffer();
  return {data:output.toString('base64'),mimeType:'image/jpeg',width:columns*width,height,columns,rows:1,failures:failures.sort((a,b)=>a.number-b.number)};
}
