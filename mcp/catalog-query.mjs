import { collections } from '../scripts/catalog-source.mjs';

export const filterFields={category:'分类',series:'系列',angle:'视角',tags:'关键词/自建标签',portrait_type:'人像类型',hair_length:'发长',hairstyle:'发型',emotion:'情绪',intensity:'强度',era:'朝代',color:'颜色',garment:'服装单品'};
const mapped={category:'cat',series:'line',portrait_type:'sec',hair_length:'len',hairstyle:'st',emotion:'emo',intensity:'int',era:'era'};
const colors={黑:'black',白:'white',红:'red',粉:'pink',蓝:'blue',绿:'green',紫:'purple',灰:'grey',棕:'brown',米:'beige',象牙白:'ivory',藏青:'navy'};
const garments={连衣裙:'dress',半身裙:'skirt',短裤:'shorts',长裤:'trousers',牛仔裤:'jeans',大衣:'coat',夹克:'jacket',开衫:'cardigan',衬衫:'blouse',毛衣:'sweater',泳衣:'swimsuit',靴子:'boots',高跟鞋:'high heels',运动鞋:'sneakers'};
const groups=[['可爱','cute','kawaii','かわいい','萌','萌系','可爱的'],['坐姿','sitting','坐着'],['站姿','standing','站着'],['正面','front','正脸'],['侧面','side','侧脸'],['俯拍','俯视','high angle'],['仰拍','仰视','low angle'],['短发','short hair'],['长发','long hair']];
const normalize=s=>String(s||'').normalize('NFKC').toLowerCase().trim();
export function values(item,field){
  if(mapped[field])return item[mapped[field]]?[String(item[mapped[field]])]:[];
  if(field==='angle')return [...new Set((item.angles||[]).flatMap(a=>[a.zh,a.en,a.ja]).filter(Boolean))];
  if(field==='tags')return [...new Set((Array.isArray(item.tags)?item.tags:String(item.kw||'').split(/[\s,，;；]+/)).map(String).filter(Boolean))];
  if(field==='color'||field==='garment')return Object.entries(field==='color'?colors:garments).filter(([,en])=>(' '+normalize(item.kw)+' ').includes(' '+en+' ')).map(([zh])=>zh);
  return [];
}
export function facets(records,field,query='',offset=0,limit=30){
  return Object.entries(filterFields).filter(([key])=>!field||key===field).map(([key,label])=>{
    const counts=new Map();for(const {item} of records)for(const value of new Set(values(item,key)))counts.set(value,(counts.get(value)||0)+1);
    const list=[...counts].filter(([v])=>normalize(v).includes(normalize(query))).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'zh-CN'));
    return {field:key,label,totalValues:list.length,values:list.slice(offset,offset+limit).map(([value,count])=>({value,count})),nextOffset:offset+limit<list.length?offset+limit:null};
  }).filter(f=>field||f.totalValues);
}
function termsFor(query,records){
  let text=normalize(query);const terms=[];
  // Treat ordinary request phrasing as syntax rather than mandatory catalog keywords.
  text=text.replace(/帮我|给我|请问|请|我想要|我想|我需要|有没有|有哪些|一些|几个|看看|看一下|找一下|找找|推荐|素材|图片|照片|参考图|参考|风格|一点|的|吧|吗|呢|什么|找|看/g,' ');
  for(const group of groups){
    const hits=[...group].sort((a,b)=>b.length-a.length).filter(x=>text.includes(x));
    if(hits.length){terms.push({term:group[0],alternatives:group});for(const hit of hits)text=text.split(hit).join(' ');}
  }
  const labels=[...new Set(records.flatMap(({item})=>Object.keys(mapped).flatMap(k=>values(item,k))))].filter(v=>v.length>=2).sort((a,b)=>b.length-a.length);
  for(const value of labels){if(text.includes(normalize(value))){terms.push({term:value,alternatives:[normalize(value)]});text=text.split(normalize(value)).join(' ');}}
  for(const term of text.split(/[\s,，。!?！？、]+/).filter(Boolean))terms.push({term,alternatives:[term]});
  return terms;
}
export async function queryCatalog({items,query='',collection,filters={},source='all',offset=0,limit=8}){
  let selected=collection;let cleaned=query;
  if(!selected){const hints=Object.entries(collections).map(([id,{names}])=>({id,length:Math.max(0,...[id,...names].filter(n=>normalize(query).includes(normalize(n))).map(n=>n.length))})).filter(x=>x.length).sort((a,b)=>b.length-a.length);if(hints.length===1||hints[0]?.length>hints[1]?.length)selected=hints[0].id;}
  if(selected)for(const noun of [selected,...collections[selected].names])cleaned=cleaned.replaceAll(noun,' ');
  const records=[];for(const type of selected?[selected]:Object.keys(collections))for(const item of await items(type))if(source==='all'||(source==='private')===!!item.private)records.push({type,item});
  const terms=termsFor(cleaned,records);
  const matches=[];
  for(const record of records){const {item}=record;
    if(!Object.entries(filters).every(([field,wanted])=>wanted.length===0||wanted.some(v=>values(item,field).some(x=>normalize(x)===normalize(v)))))continue;
    const title=normalize([item.id,item.ti,item.zh,item.en,item.ja].join(' '));
    const labels=normalize(Object.keys(filterFields).flatMap(k=>values(item,k)).join(' '));
    const hay=title+' '+labels+' '+normalize([item.lineEn,item.catEn,item.emoEn,item.intEn,...(item.angles||[]).flatMap(a=>[a.zh,a.en,a.ja])].join(' '));
    if(!terms.every(({alternatives})=>alternatives.some(t=>hay.includes(normalize(t)))))continue;
    let score=0;const reasons=[];
    for(const {term,alternatives} of terms){const exact=Object.keys(filterFields).find(k=>values(item,k).some(v=>alternatives.includes(normalize(v))));if(exact){score+=12;reasons.push(filterFields[exact]+': '+term);}else if(alternatives.some(t=>title.split(/[^\p{L}\p{N}]+/u).includes(normalize(t)))){score+=6;reasons.push('名称/描述: '+term);}else if(alternatives.some(t=>title.includes(normalize(t)))){score+=4;reasons.push('名称/描述: '+term);}else{score++;reasons.push('关键词: '+term);}}
    for(const [field,wanted] of Object.entries(filters))if(wanted.length)reasons.push(filterFields[field]+': '+wanted.join(' / '));
    matches.push({...record,score,reasons});
  }
  matches.sort((a,b)=>b.score-a.score);
  const available=facets(records);
  const notes=[];
  if(!matches.length)notes.push('没有符合全部条件的素材。未自动放宽条件；查看 availableFilters 或删除部分条件。');
  if(terms.some(t=>t.term==='可爱')&&selected==='portrait')notes.push('人像库没有统一的可爱风格标注；文字未命中不代表没有可爱人像。可去掉风格条件浏览候选拼图，再做视觉判断。');
  return {matches,total:matches.length,page:matches.slice(offset,offset+limit),nextOffset:offset+limit<matches.length?offset+limit:null,
    interpretation:{collection:selected||null,terms:terms.map(t=>t.term),filters,source,mode:'目录文字/标签匹配；尚未进行视觉判断'},notes,
    availableFilters:available.map(f=>({...f,values:f.values.slice(0,8)}))};
}
