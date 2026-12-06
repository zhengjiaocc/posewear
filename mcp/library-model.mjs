import { createHash } from 'node:crypto';
import { collections } from '../scripts/catalog-source.mjs';

export const catalogGroups=[
  {group_id:'pose',name:'姿态',libraries:['pose','depth']},
  {group_id:'character',name:'人物造型',libraries:['portrait','expr','hair']},
  {group_id:'clothing',name:'服饰',libraries:['costume','anime','dyn']},
  {group_id:'environment',name:'环境与物件',libraries:['scene','light','prop','furn']},
];
export const fields={series:'系列',category:'分类',angle:'角度/机位',tags:'原始关键词/自建标签',type:'类型',hair_length:'发长',hairstyle:'发型',emotion:'情绪',intensity:'强度',era:'朝代',color:'颜色',garment:'单品',variant:'图片变体'};
const libraryFields={pose:['series','category','angle'],depth:['series','category','angle'],costume:['category','color','garment'],anime:['category','color','garment'],portrait:['type','hair_length','hairstyle'],expr:['emotion','intensity'],hair:['category','variant'],dyn:['era','angle'],scene:['category','angle'],light:['category','angle'],prop:['category','angle'],furn:['category','angle']};
const mapped={series:'line',category:'cat',type:'sec',hair_length:'len',hairstyle:'st',emotion:'emo',intensity:'int',era:'era'};
const colors={黑:'black',白:'white',红:'red',粉:'pink',蓝:'blue',藏青:'navy',棕:'brown',米:'beige',象牙白:'ivory',灰:'grey',绿:'green',黄:'yellow',紫:'purple',金:'gold',银:'silver',卡其:'khaki',酒红:'burgundy',橙:'orange',奶油:'cream',薄荷:'mint',薰衣草:'lavender',橄榄:'olive'};
const garments={连衣裙:'dress',半身裙:'skirt',短裤:'shorts',长裤:'trousers',牛仔裤:'jeans',大衣:'coat',夹克:'jacket',开衫:'cardigan',衬衫:'blouse',毛衣:'sweater',吊带:'camisole',文胸:'bra',泳衣:'swimsuit',靴子:'boots',高跟鞋:'high heels',运动鞋:'sneakers',凉鞋:'sandals',连裤袜:'tights',长筒袜:'stockings'};
const norm=value=>String(value??'').normalize('NFKC').trim().toLowerCase();
const hash=value=>createHash('sha256').update(value).digest('hex').slice(0,20);
export function modelError(code,message,details={}) {return Object.assign(new Error(message),{modelCode:code,details});}
export function groupFor(library){return catalogGroups.find(group=>group.libraries.includes(library));}
export function applicableFields(library){return [...libraryFields[library],'tags'];}

const cameraIds={正面:'front',俯拍:'high',俯视:'high',仰拍:'low',仰视:'low',侧面:'side',斜侧:'oblique','3/4 侧':'oblique',背面:'back',平视:'eye'};
const cameraEnglish={'front view':'front','high angle, from above':'high','low angle, from below':'low','side view':'side','three-quarter view':'oblique','back view':'back','eye-level view':'eye'};
export function materialViews(library,item){
  if(!item.angles?.length)return [{image_id:item.image_uid||null,view_id:'default',label:'默认图片',label_en:'Default image',kind:'image',image:item,index:0}];
  const bases=item.angles.map(image=>{
    const label=image.zh||image.en||image.ja||'';
    const camera=library==='hair'?undefined:(cameraIds[label]||cameraEnglish[image.en]);
    return {base:camera||'variant-'+hash(label||image.i||image.m||image.o||image.t),kind:camera?'angle':'variant',label,image};
  });
  return bases.map(({base,kind,label,image},index)=>({
    image_id:image.image_uid||null,
    view_id:bases.filter(v=>v.base===base).length>1?base+'-'+hash(image.i||image.m||image.o||image.t||String(index)):base,
    label:label||'未命名图片',label_en:image.en||'',kind,image,index,
  }));
}
export const visibleViews=(library,item)=>materialViews(library,item).map(({image,index,...view})=>view);
export function fieldValues(library,item,field){
  if(mapped[field])return item[mapped[field]]?[String(item[mapped[field]])]:[];
  if(field==='angle'||field==='variant')return [...new Set(materialViews(library,item).filter(v=>v.kind===(field==='angle'?'angle':'variant')).map(v=>v.label))];
  if(field==='tags')return [...new Set((Array.isArray(item.tags)?item.tags:String(item.kw||'').split(/[\s,，;；]+/)).map(String).filter(Boolean))];
  if(field==='color'||field==='garment'){
    const text=' '+norm(item.kw)+' ';
    return Object.entries(field==='color'?colors:garments).filter(([,en])=>text.includes(' '+en+' ')).map(([zh])=>zh);
  }
  return [];
}
export function selectView(library,item,view_id){
  const views=materialViews(library,item);
  if(view_id===undefined)return views.find(v=>v.view_id==='front')||views[0];
  const view=views.find(v=>v.view_id===view_id||v.image_id?.toLowerCase()===view_id.toLowerCase());
  if(!view)throw modelError('INVALID_VIEW','该素材没有这个视角/变体。请使用 get_material 或 list_materials 返回的 view_id，不能用数组下标或别的素材的变体。',{library,material_id:item.id,available_views:visibleViews(library,item)});
  return view;
}
function scoped(records,source){return records.filter(item=>source==='all'||(source==='private')===!!item.private);}
function matches(library,item,filters){return Object.entries(filters).every(([field,wanted])=>!wanted.length||wanted.some(value=>fieldValues(library,item,field).some(v=>norm(v)===norm(value))));}
// Models sometimes put the entire request into keyword instead of number. Resolve only
// real identifiers in the explicitly selected library; never search another library.
export function prepareLookup(library,records,{keyword='',number,filters={}}){
  let text=norm(keyword),resolved=number;
  const adjustments=[];
  if(!resolved){
    const known=[...new Set(records.flatMap(item=>[item.material_uid,item.no||item.id].filter(Boolean)))].filter(value=>/^[a-z]+[-_]?\d+$/i.test(value));
    const hits=known.filter(value=>{
      const escaped=norm(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      return new RegExp('(?<![a-z0-9_])'+escaped+'(?![a-z0-9_])','i').test(text);
    });
    if(hits.length===1){resolved=hits[0];text=text.replace(new RegExp(norm(resolved),'i'),' ');adjustments.push('从 keyword 识别展示编号 '+resolved);}
  }
  if(resolved){
    const escaped=norm(resolved).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    text=text.replace(new RegExp('(?<![a-z0-9_])'+escaped+'(?![a-z0-9_])','ig'),' ');
    for(const name of [library,...collections[library].names].sort((a,b)=>b.length-a.length))text=text.split(norm(name)).join(' ');
    text=text.replace(/请帮我|帮我|给我|我想看|我想找|我想要|查看|查找|查一下|看看|看一下|找一下|这张|那张|图片|姿势图|素材|编号|的图|一张|查|找|看|图/g,' ').replace(/[，。！？、:：]/g,' ').trim();
  }
  const effective={...filters};
  if(resolved&&applicableFields(library).includes('series')&&!effective.series?.length){
    const series=[...new Set(records.map(item=>item.line).filter(Boolean))].filter(value=>text.includes(norm(value)));
    if(series.length===1){effective.series=series;text=text.split(norm(series[0])).join(' ').trim();adjustments.push('从 keyword 识别系列 '+series[0]);}
  }
  return {keyword:text,number:resolved,filters:effective,adjustments};
}
export function validateFilters(library,records,filters){
  const supported=applicableFields(library);
  for(const [field,wanted] of Object.entries(filters)){
    if(!supported.includes(field))throw modelError('UNSUPPORTED_FILTER','这个素材库不支持此筛选字段；请先查看 get_library。',{library,field,supported_fields:supported});
    const available=[...new Set(records.flatMap(item=>fieldValues(library,item,field)))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
    const invalid=wanted.filter(value=>!available.some(v=>norm(v)===norm(value)));
    if(invalid.length)throw modelError('INVALID_FILTER_VALUE','筛选值不在该库当前可访问的数据中。请用 get_library 返回的 value，不要猜标签。',{library,field,invalid_values:invalid,available_values:available.slice(0,40),values_truncated:available.length>40,next_action:'get_library({library, field, values_query}) 查询完整可选值。'});
  }
}
export function summarize(library,item,filters={}){
  const views=visibleViews(library,item),preferred=materialViews(library,item).find(v=>[...(filters.angle||[]),...(filters.variant||[])].some(label=>norm(label)===norm(v.label)));
  return {library,material_id:item.material_uid||item.id,legacy_material_id:item.id,number:item.material_uid||item.no||item.id,original_number:item.no||item.id,name:item.ti||item.zh||item.id,
    attributes:Object.fromEntries(applicableFields(library).map(field=>[field,fieldValues(library,item,field)]).filter(([,values])=>values.length)),
    source:item.private?'private':'builtin',description:(item.zh||item.en||'').slice(0,240),view_count:views.length,views,
    default_view_id:selectView(library,item).view_id,default_image_id:selectView(library,item).image_id,...(preferred?{suggested_view_id:preferred.view_id}:{})};
}
export function describeLibrary(library,all,{filters={},source='all',field,values_query='',values_offset=0,values_limit=30}={}){
  const records=scoped(all,source);validateFilters(library,records,filters);
  if(field&&!applicableFields(library).includes(field))throw modelError('UNSUPPORTED_FILTER','该库不支持此字段。',{library,field,supported_fields:applicableFields(library)});
  const attributes=applicableFields(library).filter(key=>!field||key===field).map(key=>{
    // Show choices compatible with the other filters; ignore this field's own selection.
    const others=Object.fromEntries(Object.entries(filters).filter(([f])=>f!==key));
    const context=records.filter(item=>matches(library,item,others));const counts=new Map();
    for(const item of context)for(const value of new Set(fieldValues(library,item,key)))counts.set(value,(counts.get(value)||0)+1);
    const list=[...counts].filter(([value])=>norm(value).includes(norm(values_query))).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'zh-CN'));
    return {field:key,label:fields[key],context_count:context.length,total_values:list.length,values:list.slice(values_offset,values_offset+values_limit).map(([value,count])=>({value,count})),next_values_offset:values_offset+values_limit<list.length?values_offset+values_limit:null};
  });
  return {library,name:collections[library].names[0],group_id:groupFor(library).group_id,total:records.length,matching_count:records.filter(item=>matches(library,item,filters)).length,source,applied_filters:filters,filters:attributes,
    filter_rule:'字段间 AND，同一字段数组内 OR。各字段可选值按其他已选条件计算；count 是素材条目数，不是图片数。分类/系列/角度是不同属性，tags 只代表原有关键词/自建标签。',
    identity_rule:'material_id 是永久全站唯一素材编号（例如POSE-000123），views[].image_id 是永久图片编号。legacy_material_id和original_number保留原始身份，原编号可能重复。视角/颜色属于条目下图片，不是新素材。',next_action:'使用 list_materials，必填同一个 library；将这里的 field/value 原样填入 filters。'};
}
export function listLibrary(library,all,{filters={},source='all',keyword='',number,page_size=6,cursor}={}){
  const records=scoped(all,source);
  const prepared=prepareLookup(library,records,{filters,keyword,number});
  ({filters,keyword,number}=prepared);
  validateFilters(library,records,filters);
  const terms=norm(keyword).split(/\s+/).filter(Boolean);
  const filtered=records.filter(item=>matches(library,item,filters)&&(!number||[item.material_uid,item.no,item.id].filter(Boolean).some(v=>norm(v)===norm(number)))&&terms.every(term=>norm([item.material_uid,item.id,item.no,item.ti,item.zh,item.en,item.ja,item.kw,...applicableFields(library).flatMap(f=>fieldValues(library,item,f))].join(' ')).includes(term)))
    .sort((a,b)=>a.id.localeCompare(b.id,'en'));
  const stamp=hash(JSON.stringify({library,filters,source,keyword,number,page_size,items:filtered.map(item=>[item.id,item.ti,item.zh,visibleViews(library,item)])}));
  let offset=0;
  if(cursor){try{const data=JSON.parse(Buffer.from(cursor,'base64url').toString());if(data.stamp!==stamp||!Number.isSafeInteger(data.offset)||data.offset<0||data.offset>filtered.length)throw Error();offset=data.offset;}catch{throw modelError('INVALID_CURSOR','分页条件或素材数据已变化，请移除 cursor 重新查询；翻页时保持 library、筛选、keyword、number 和 page_size 不变。');}}
  const next=offset+page_size<filtered.length?Buffer.from(JSON.stringify({stamp,offset:offset+page_size})).toString('base64url'):null;
  return {library,total:filtered.length,page_size,items:filtered.slice(offset,offset+page_size).map(item=>summarize(library,item,filters)),next_cursor:next,applied:{filters,source,keyword,number:number||null},
    query_adjustments:prepared.adjustments,
    ...(filtered.length&&number?{suggested_call:{tool:'view_images',arguments:{items:filtered.slice(offset,offset+Math.min(page_size,6)).map(item=>({library,material_id:item.material_uid||item.id,view_id:selectView(library,item).view_id}))}}}:{}),
    number_ambiguous:!!number&&filtered.length>1,
    notes:number&&filtered.length>1?['该展示编号在此库中有多条匹配。用系列/名称区分，必要时 view_images 一次展示候选；不要取第一条冒充唯一结果。']:filtered.length?[]:['该库中没有满足全部条件的素材。未跨库搜索、未放宽条件；请用 get_library 查看该库真实可用值。'],
    next_action:filtered.length?(number&&filtered.length>1?'这是重复展示编号的多个候选。直接调用 suggested_call 一次看候选拼图，向用户标明系列；不能默认挑第一张。':'用返回的 library/material_id/default_view_id 调用 view_images；若有 suggested_call 可直接复制。'): '没有匹配，不要调用 view_images 或猜唯一ID。用 get_library 查看条件；如果保留了其他keyword/filters，请向用户说明未命中的具体条件。'};
}
