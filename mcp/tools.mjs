import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { collections } from '../scripts/catalog-source.mjs';
import { createCatalogStore } from './catalog-store.mjs';
import { reference } from '../src/references.js';
import { createPreviewReader } from './image-preview.mjs';
import { contactSheet } from './contact-sheet.mjs';
import { catalogGroups,fields,applicableFields,describeLibrary,listLibrary,modelError,summarize,materialViews,selectView } from './library-model.mjs';

export function createReferenceServer({store=createCatalogStore(),showAdult=process.env.POSEWEAR_ALLOW_ADULT === '1',imageURL=url=>url,readImage=createPreviewReader()}={}) {
  const server=new McpServer({name:'posewear',version:'2.0.0'},{instructions:
    '这是按库查询的私人素材库，仅有5个工具。按需流程，不是每次都走五步。明确库+编号时第一步直接list_materials，例如“姿势 p008”直接{library:"pose",number:"p008"}，不要先枚举目录或筛选，更不要逐页扫描。只有不了解库时才get_catalog，只有需要筛选时才get_library。get_material取详情，view_images取画面。用户说“姿势图”已选择 pose 库，不需要再问；只有编号 P002 且上下文没选库时，先确认库，禁止跨库猜。P002 是可能重复的展示编号，用 list_materials({library:"pose",number:"P002"}) 找候选，不能当作 material_id 或默认取第一条。完整定位是 library+material_id。图片属于条目下的视角/颜色等变体，view_id 必须使用该条目返回的值，禁止用数组下标。系列、分类是并列属性，不要混成目录层级。先发现真实筛选值，不猜 tag，不静默放宽条件。目录/列表/详情只返回文字；只有 view_images 返回图片内容，看到画面后再做视觉判断。未指定视角时工具会选默认图片并报告实际 view_id。'});
  const library=z.enum(Object.keys(collections)).describe('必选素材库ID，来自 get_catalog，例如 pose=姿势、depth=深度姿势、portrait=人像。不能传大类、中文名称或 all。用户已说明库时直接选，不跨库搜索。');
  const source=z.enum(['all','builtin','private']).default('all').describe('all=当前可访问的全部；builtin=内置；private=管理员自建。');
  const filters=z.object(Object.fromEntries(Object.entries(fields).map(([key,label])=>[key,z.array(z.string().min(1).max(120)).max(10).optional().describe(label+'：仅使用 get_library 返回的真实值。')]))).strict().default({}).describe('只填该库支持的字段和值；字段间AND，数组内OR。pose示例：{series:["上半身"],category:["可爱"],angle:["侧面"]}。tags不是分类，不可混用。');
  const material_id=z.string().min(1).max(200).describe('list_materials 返回的唯一 material_id，例如 upper80v2_P002；不能填展示编号 P002。必须和原 library 配对。');
  const view_id=z.string().min(1).max(100).optional().describe('可选，必须来自该素材的 views[].view_id；角度如 front/side/high，颜色变体为独立ID，禁止用数字索引。不填则取工具报告的默认图片。');
  const annotations={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:true};
  const result=data=>({content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data});
  const safe=fn=>async input=>{try{return await fn(input);}catch(error){const info={code:error.modelCode||'MATERIAL_ERROR',message:error.modelCode?error.message:'素材暂时不可读取，请稍后重试。',...error.details};return {isError:true,content:[{type:'text',text:JSON.stringify(info)}],structuredContent:info};}};
  const items=async library=>(await store.items(library)).filter(item=>showAdult||!item.a);
  async function get(library,id){const records=await items(library);const item=records.find(item=>item.id.toLowerCase()===id.toLowerCase());if(!item){const candidates=records.filter(item=>item.no?.toLowerCase()===id.toLowerCase()).map(item=>summarize(library,item));throw modelError('MATERIAL_NOT_FOUND','该库没有这个可访问的 material_id。若你只有展示编号，使用 list_materials 的 number 精确查询，不能跨库猜。',{library,material_id:id,...(candidates.length?{number_candidates:candidates,retry:{tool:'list_materials',arguments:{library,number:id}}}:{})});}return item;}
  async function resolve(input){const item=await get(input.library,input.material_id);const view=selectView(input.library,item,input.view_id);const meta=await store.index();const ref=reference({...item,type:input.library},view.index,meta.site,'zh',meta.assetHost);return {item,view,meta,ref};}

  server.registerTool('get_catalog',{
    title:'查看大类与素材库目录',
    description:'不知道有哪些素材库时首先调用。返回4个大类及12个素材库的library ID、名称、当前可访问条目数、自建数量。大类只是导航，不是素材筛选分类。不返回tag或图片。已知用户说姿势/人像等时可直接选择对应库，省略本步。',
    inputSchema:z.object({}).strict(),annotations,
  },safe(async()=>result({groups:await Promise.all(catalogGroups.map(async group=>({...group,libraries:await Promise.all(group.libraries.map(async id=>{const records=await items(id);return {library:id,name:collections[id].names[0],count:records.length,private_count:records.filter(item=>item.private).length};}))}))),next_action:'选择一个 library；get_library 查看该库条件。只有展示编号且未选库时先让用户确认库。'})));

  server.registerTool('get_library',{
    title:'查看选定库的筛选条件',
    description:'选库后查看真实筛选字段、可用值和条目数量。pose/depth：series系列、category分类、angle角度；costume/anime：category/color/garment；portrait：type/hair_length/hairstyle；expr：emotion/intensity；hair：category/variant；dyn：era/angle；scene/light/prop/furn：category/angle。每库另有原始关键词/自建tags。传已有filters查看兼容值；field、values_query、values_offset用于查很多标签。系列/分类是并列属性。返回值原样用于list_materials，不推断不存在的风格标签。',
    inputSchema:z.object({library,source,filters,field:z.enum(Object.keys(fields)).optional().describe('仅查询一个筛选字段；必须是此库支持的字段。'),values_query:z.string().max(100).default('').describe('过滤可选值的文字，不是搜索素材。'),values_offset:z.number().int().min(0).default(0),values_limit:z.number().int().min(1).max(100).default(30)}).strict(),annotations,
  },safe(async input=>result(describeLibrary(input.library,await items(input.library),input))));

  server.registerTool('list_materials',{
    title:'在选定库中列出或查找素材',
    description:'有明确库和编号时直接调用本工具，跳过get_catalog/get_library。例如“姿势 p008”→{library:"pose",number:"p008"}；大小写不敏感。只查已选库。编号也可从keyword:"姿势 p008"自动识别；重复编号返回全部可访问系列及suggested_call，直接复制调用view_images展示候选。filters使用get_library的真实值，例如pose库{category:["可爱"],series:["上半身"]}。查P002用number:"P002"精确匹配，可能返回不同系列的多条，必须区分，不能默认选第一条。keyword仅补充搜索名称/描述/标签/编号，空值可浏览；不自动猜库、不做视觉推断。结果是素材条目而不是图片，包含material_id、展示number、属性和实际views。翻页使用next_cursor，保持其他条件不变。结果只含文字，要看图另调view_images。',
    inputSchema:z.object({library,source,filters,number:z.string().trim().min(1).max(100).optional().describe('可选，展示编号精确查询，如P002/F001/SPR-0001。不要求全局唯一，和filters一起缩小范围。'),keyword:z.string().max(200).default('').describe('可选补充关键词；普通文字空格分词全部匹配。若包含真实编号（如“姿势 p008”“上半身 p008”）会识别编号、库名和系列，返回query_adjustments，不会跨库。可爱等已有分类优先用filters.category，不要塞整句指令。'),page_size:z.number().int().min(1).max(30).default(6),cursor:z.string().max(2000).optional().describe('直接复制上次next_cursor，其他查询参数保持不变。')}).strict(),annotations,
  },safe(async input=>result(listLibrary(input.library,await items(input.library),input))));

  server.registerTool('get_material',{
    title:'查看唯一素材的详情和全部图片变体',
    description:'使用list_materials返回的library+material_id精确定位一条素材，返回完整中英文描述、系列/分类/tag等真实属性，以及每张图的view_id、名称、类型、图片链接、默认视角和详情页。不会返回图片画面。展示编号P002可能重复，先用list_materials({library,number:"P002"})查候选；不能把它当唯一ID。view_id由数据生成：角度和颜色等变体区分，不能假设每条五张或跨库沿用索引。',
    inputSchema:z.object({library,material_id}).strict(),annotations,
  },safe(async input=>{
    const item=await get(input.library,input.material_id),meta=await store.index();
    const views=materialViews(input.library,item).map(({image,index,...view})=>{
      const ref=reference({...item,type:input.library},index,meta.site,'zh',meta.assetHost);
      const original=image.o?imageURL(new URL(image.o,meta.assetHost).href):null;
      return {...view,url:imageURL(ref.url),original_url:original};
    });
    return result({...summarize(input.library,item),description:{zh:item.zh||'',en:item.en||'',ja:item.ja||''},views,page:new URL('#'+input.library+'/'+encodeURIComponent(item.id),meta.site).href,next_action:'需要画面：view_images({items:[{library,material_id,view_id}]})；选图后可使用对应url作为参考图。'});
  }));

  server.registerTool('view_images',{
    title:'查看选定图片：单张预览或编号拼图',
    description:'唯一返回实际图片画面的工具。先从list_materials或get_material取得library、material_id和views；items每项必须选库和唯一ID，view_id可省略采用默认并报告实际值。一次1项返回单张JPEG；2–6项返回一张编号拼图及编号→库/唯一ID/展示编号/名称/实际视角映射。可对同一素材传多个view_id比较角度。不要用展示编号P002或数组索引；有歧义先list_materials。detail=preview默认小图768px；high单图1600px，多图仍是拼图，需要细节再单独取。失败明确报告原编号，不偷换图片；视觉结论必须根据返回画面。',
    inputSchema:z.object({items:z.array(z.object({library,material_id,view_id}).strict()).min(1).max(6),detail:z.enum(['preview','high']).default('preview')}).strict(),annotations,
  },safe(async input=>{
    const resolved=await Promise.all(input.items.map(resolve));
    const mapping=resolved.map(({item,view},index)=>({number:index+1,library:input.items[index].library,material_id:item.id,display_number:item.no||item.id,name:item.ti||item.zh||item.id,view_id:view.view_id,view_label:view.label,view_kind:view.kind,used_default_view:input.items[index].view_id===undefined}));
    const load=async index=>{
      const {item,view,meta,ref}=resolved[index];
      const thumbnail=input.items.length>1&&view.image.t;
      const selected=thumbnail?{...ref,url:new URL(thumbnail,meta.assetHost).href}:ref;
      return readImage(selected,{maxEdge:input.detail==='high'?1600:768,timeoutMs:input.items.length>1?8000:20000});
    };
    if(resolved.length===1){const preview=await load(0);const info={items:mapping,detail:input.detail,width:preview.width,height:preview.height,mime_type:preview.mimeType};return {content:[{type:'text',text:JSON.stringify(info)},{type:'image',mimeType:preview.mimeType,data:preview.data}],structuredContent:info};}
    const sheet=await contactSheet(mapping,entry=>load(entry.number-1));
    const info={items:mapping,layout:'3列以内，按编号从左到右、从上到下',image_failures:sheet.failures,detail:'contact_sheet',note:'拼图编号仅在本次调用中有效；后续按library+material_id+view_id选择，不能用编号定位素材。'};
    return {isError:sheet.failures.length===mapping.length,content:[{type:'text',text:JSON.stringify(info)},{type:'image',mimeType:sheet.mimeType,data:sheet.data}],structuredContent:info};
  }));
  return server;
}
