import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { collections } from '../scripts/catalog-source.mjs';
import { createCatalogStore } from './catalog-store.mjs';
import { reference, formatBrief } from '../src/references.js';
import { createPreviewReader } from './image-preview.mjs';
import { filterFields, facets, queryCatalog } from './catalog-query.mjs';
import { contactSheet } from './contact-sheet.mjs';

export function createReferenceServer({store=createCatalogStore(),showAdult=process.env.POSEWEAR_ALLOW_ADULT === '1',imageURL=url=>url,readImage=createPreviewReader()}={}) {
const server = new McpServer({ name:'posewear', version:'1.0.0' }, {
  instructions:'选图优先用 posewear_browse_references：输入用户原话，一次返回编号候选和拼图。需要了解目录/分类/tag时调用 posewear_list_collections（全局分类概览）或 posewear_get_filters（真实值与数量）。按返回值筛选，不猜标签。拼图编号仅用于当次结果，后续传候选中的 collection/id/angle。搜索、目录、详情均为文字，只有 browse/view_image 返回画面；未看到图片前不要断言视觉风格。没有结果时查看 notes 和 availableFilters，不要反复盲试关键词。',
});
const collectionIds = Object.keys(collections);
const collection = z.enum(collectionIds);
const language = z.enum(['zh','en']).default('zh').describe('Prompt and reference-label language.');
const pick = z.object({
  collection,
  id:z.string().min(1).describe('Exact catalog item ID returned by search. IDs are scoped to their collection.'),
  angle:z.number().int().min(0).default(0).describe('Zero-based view or color-variant index returned by get_reference.'),
});
const image = z.object({label:z.string(),url:z.url()});
const summary = z.object({
  collection, id:z.string(), title:z.string(), category:z.string(), angleCount:z.number().int(),
});
const filterSchema=z.object(Object.fromEntries(Object.keys(filterFields).map(k=>[k,z.array(z.string().min(1).max(120)).max(10).optional()]))).strict();
const searchSchema={query:z.string().max(300).default('').describe('用户的搜索原话或关键词，例如：有哪些可爱的姿势。可留空浏览。'),collection:collection.optional().describe('可省略；先跨库找候选。不要把姿势等中文名称填入枚举。'),filters:filterSchema.default({}).describe('使用 get_filters 返回的真实值；字段间 AND，同一字段数组内 OR。'),source:z.enum(['all','private','builtin']).default('all').describe('全部、自建私人素材或内置图库。'),offset:z.number().int().nonnegative().default(0)};
const annotations = { readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint:true };
const index = store.index;
async function items(type) {
  return (await store.items(type)).filter(item => showAdult || !item.a);
}
function summarize(type,item) {
  return {collection:type, id:item.id, title:item.ti || item.zh || item.id,
    category:item.cat || item.sec || '', angleCount:item.angles?.length || 1};
}
function result(value,text = JSON.stringify(value)) {
  return {content:[{type:'text',text}],structuredContent:value};
}
async function resolvePick({collection:type,id,angle},lang) {
  const item = (await items(type)).find(record => record.id === id);
  if (!item) throw new Error(`Reference unavailable: ${type}/${id}. Use posewear_search_references to choose a visible item.`);
  const count = item.angles?.length || 1;
  if (angle >= count) throw new Error(`View ${angle} is unavailable for ${type}/${id}. Choose an index from 0 to ${count-1}.`);
  const view = item.angles?.[angle];
  const {site,assetHost} = await index();
  const ref = reference({...item,type},angle,site,lang,assetHost);
  ref.url=imageURL(ref.url);
  const prompt = [item[lang], view && (lang === 'en' ? item.lineEn : item.line), view?.[lang]]
    .filter(Boolean).join(lang === 'en' ? ', ' : '，');
  return {item,angle,prompt,ref,page:new URL('#'+type+'/'+encodeURIComponent(id),site).href};
}

server.registerTool('posewear_list_collections',{
  title:'List PoseWear collections',
  description:'Discover all libraries with Chinese, English and Japanese names and visible item counts.',
  inputSchema:z.object({}),
  
  annotations,
}, async () => {
  const list = [];
  for (const type of collectionIds) {
    const [zh,en,ja] = collections[type].names;
    const records=(await items(type)).map(item=>({type,item}));
    list.push({collection:type,zh,en,ja,count:records.length,privateCount:records.filter(x=>x.item.private).length,filters:facets(records).map(f=>({field:f.field,label:f.label,totalValues:f.totalValues,...(['category','series'].includes(f.field)?{values:f.values.slice(0,5)}:{})}))});
  }
  return result({collections:list});
});

function candidate(record,number,queryAngle) {
  const {type,item,reasons}=record;
  let angle=0;
  if(queryAngle?.length&&item.angles){const match=item.angles.findIndex(a=>queryAngle.includes(a.zh)||queryAngle.includes(a.en)||queryAngle.includes(a.ja));if(match>=0)angle=match;}
  return {number,...summarize(type,item),angle,description:(item.zh||item.en||'').slice(0,220),matchedBy:reasons||[],source:item.private?'private':'builtin'};
}
function queryResult(data,input) {
  const angleHints=input.filters.angle||data.interpretation.terms;
  return {items:data.page.map((record,i)=>candidate(record,input.offset+i+1,angleHints)),total:data.total,nextOffset:data.nextOffset,interpretation:data.interpretation,notes:data.notes,
    ...(data.total?{}:{availableFilters:data.availableFilters}),nextAction:'用 items 中的 collection/id/angle 调用 view_image 看细节；不需要先 get_reference。'};
}
server.registerTool('posewear_get_filters',{
  title:'查看目录分类和标签',
  description:'发现指定素材库真实存在的分类、系列、视角、标签、发长、情绪、颜色、单品等筛选值及数量。值来自目录，不生成标签。默认每个字段返回前20项；指定 field/query/offset 查看更多。filters 可查看当前条件下还有哪些可选值。',
  inputSchema:z.object({collection,field:z.enum(Object.keys(filterFields)).optional(),query:z.string().max(100).default(''),source:searchSchema.source,filters:filterSchema.default({}),offset:z.number().int().nonnegative().default(0),limit:z.number().int().min(1).max(60).default(20)}),annotations,
},async input=>{
  const data=await queryCatalog({items,collection:input.collection,filters:input.filters,source:input.source,limit:1});
  return result({collection:input.collection,count:data.total,facets:facets(data.matches,input.field,input.query,input.offset,input.limit),filterRule:'字段间 AND，同一字段多个值 OR；将返回的 value 原样用于 filters。tags 是原始关键词/上传标签，不代表自动视觉标注。'});
});
server.registerTool('posewear_search_references',{
  title:'搜索素材（文字结果）',
  description:'按用户原话、分类、tag 和属性筛选，返回可直接看图的 collection/id/angle、匹配原因及下一页 offset。query 可留空；没有结果时会给出真实可用分类。需要直接看到候选画面时优先用 browse_references。',
  inputSchema:z.object({...searchSchema,limit:z.number().int().min(1).max(40).default(8)}),annotations,
},async input=>result(queryResult(await queryCatalog({items,...input}),input)));
server.registerTool('posewear_browse_references',{
  title:'找素材并查看候选拼图（首选）',
  description:'选图首选工具。输入用户原话（如“有哪些可爱的姿势”）或结构化 filters，一次返回最多6张候选的编号拼图和对应 collection/id/angle，无需逐张看图。query 留空可浏览；同义词仅辅助文字匹配，视觉风格需根据返回图片判断。失败格子保留编号并报告，不自动替换素材。',
  inputSchema:z.object({...searchSchema,limit:z.number().int().min(1).max(6).default(6)}),annotations,
},async input=>{
  const data=await queryCatalog({items,...input});const details=queryResult(data,input);
  if(!data.total)return result(details);
  // Visible numbers always start at 1 for this sheet; stable IDs accompany every cell.
  details.items=details.items.map((item,i)=>({...item,number:i+1}));
  const sheet=await contactSheet(details.items,async item=>{
    const resolved=await resolvePick(item,'zh');
    const thumbnail=(resolved.item.angles?.[item.angle]||resolved.item).t;
    const meta=await index();
    const ref=thumbnail?{...resolved.ref,url:new URL(thumbnail,meta.assetHost).href}:resolved.ref;
    return readImage(ref,{maxEdge:768,timeoutMs:8000});
  });
  details.imageFailures=sheet.failures;details.nextAction='根据拼图编号选择 items 中对应的 collection/id/angle；需要更清楚再 view_image。nextOffset 可翻下一组。';
  return {content:[{type:'text',text:JSON.stringify(details)},{type:'image',mimeType:sheet.mimeType,data:sheet.data}],structuredContent:details};
});

server.registerTool('posewear_get_reference',{
  title:'Get an image and its available views',
  description:'Resolve an exact reference to its selected image URL, prompt, entry page and available camera angles or color variants.',
  inputSchema:pick.extend({language}),
  annotations,
}, async input => {
  const {item,angle,prompt,ref,page} = await resolvePick(input,input.language);
  const angles = (item.angles || []).map((view,angle) => ({angle,zh:view.zh || '',en:view.en || ''}));
  const attributes=Object.fromEntries(Object.keys(filterFields).map(field=>[field,facets([{type:input.collection,item}],field)[0].values.map(v=>v.value)]).filter(([,list])=>list.length));
  return result({...summarize(input.collection,item),angle,angles,prompt,image:ref,page,attributes,source:item.private?'private':'builtin'});
});

server.registerTool('posewear_compose_brief',{
  title:'Compose a prompt with reference images',
  description:'Assemble selected references in order into a copy-ready generation brief. Supply prompt to preserve your own wording, or omit it to combine catalog descriptions.',
  inputSchema:z.object({references:z.array(pick).min(1),prompt:z.string().min(1).optional(),language}),
  outputSchema:z.object({brief:z.string(),references:z.array(image)}),
  annotations,
}, async ({references,prompt,language}) => {
  const resolved = await Promise.all(references.map(selection => resolvePick(selection,language)));
  const images = resolved.map(selection => selection.ref);
  const description = prompt ?? resolved.map(({ref,prompt}) => ref.label+' — '+prompt).join('\n');
  const brief = formatBrief(description,images,language);
  return result({brief,references:images},brief);
});

server.registerTool('posewear_view_image',{
  title:'查看素材图片',
  description:'Load ONE selected catalog image and return a standard MCP image content block for visual inspection. Search first, then pass its collection, exact ID and zero-based angle. Supports administrator uploads. Returns a resized JPEG preview, not just a link. Requires a vision-capable model and MCP client supporting image results.',
  inputSchema:pick.extend({language}),
  annotations,
}, async input=>{
  const {item,angle,prompt,ref,page}=await resolvePick(input,input.language);
  const preview=await readImage(ref);
  const details={...summarize(input.collection,item),angle,prompt,page,width:preview.width,height:preview.height,mimeType:preview.mimeType};
  return {content:[{type:'text',text:JSON.stringify(details)},{type:'image',mimeType:preview.mimeType,data:preview.data}]};
});

return server;
}
