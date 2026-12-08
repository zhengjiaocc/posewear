# 私人素材库 MCP · 五工具接口

远程地址：**https://yizi.zhengjiao.cc/mcp** ，传输类型 **Streamable HTTP**。
所有调用均需要 `Authorization: Bearer 管理员Token`。网页管理中可重置 Token，不开放注册。原七个工具已经整体替换，客户端必须重新连接或刷新工具列表。

```json
{
  "mcpServers": {
    "posewear": {
      "url": "https://yizi.zhengjiao.cc/mcp",
      "headers": {"Authorization": "Bearer 你的管理员Token"}
    }
  }
}
```

## 调用顺序

以下是各工具的用途，不要求每次走完。**明确库+编号时直接 list_materials**：用户说“姿势 p008”第一步就是 `{"library":"pose","number":"p008"}`，无需先遍历目录和筛选值。大小写不敏感；把整句放在 `keyword:"姿势 p008"` 也会识别真实编号并报告 query_adjustments。`keyword:"上半身 p008"` 会同时识别系列。多条候选会返回可直接复制的 suggested_call，用 view_images 一次展示，不要挑第一条或逐页翻找。误把展示编号填入 get_material 时错误结果提供 retry 参数。

1. `get_catalog({})`：查看“大类 → 素材库”目录。大类包括姿态、人物造型、服饰、环境与物件。每库返回 library ID、名称、条目数、自建数；不把分类/tag混入目录。
2. `get_library({"library":"pose"})`：查看姿势库真实的 series（系列）、category（分类）、angle（角度）和 tags 值与数量。每库仅有适用字段；服装为分类/颜色/单品，人像为类型/发长/发型，表情为情绪/强度，发型还可选图片变体。传入 filters 可查看其他已选条件下兼容的值。标签过多用 field、values_query、values_offset、values_limit 分页。
3. `list_materials({"library":"pose","filters":{"series":["上半身"],"category":["可爱"]}})`：在已经选定的库内筛选条目。字段间 AND，数组内 OR。keyword 仅为补充关键词，number 是展示编号精确查询，source 为 all/builtin/private。默认返回6条文字，不自动下载图片。翻页复制 next_cursor，并保持原条件及 page_size 不变。
4. `get_material({"library":"pose","material_id":"upper80v2_P002"})`：查唯一条目的完整描述、属性与每个图片变体的 view_id、名称、类型、链接、默认图和详情页。URL 不代表模型已经看到图片。
5. `view_images({"items":[{"library":"pose","material_id":"upper80v2_P002","view_id":"side"}]})`：唯一返回图片内容块的工具。一项为单张预览，2–6项为单行拼图，每张图片下方显示素材名、系列/分类、视角和完整永久图片 ID；过长名称或属性会截断，可从文字 JSON / structuredContent.items 读取完整信息。可对同一素材传多个 view_id。默认 detail=preview 最长边768px，detail=high 单图最长边1600px。多项仍是缩略拼图，细节需要再单独查看。同时返回标准 image 图片内容块与文字 JSON / structuredContent.items：每项含 image_id、url（公网可访问的图片链接）、original_url（可用原图链接，否则 null）。单图和拼图均返回每张源图的链接，无需另查详情；拼图不持久保存，不生成合成图公网地址。自上传图片链接含签名，15分钟有效。返回实际选择及失败编号。

所有工具的 schema 都说明参数来源和示例，不支持猜库或跨库搜索。库选择在每次请求中显式传入，不依赖服务端对话状态。已知用户说“姿势图”可直接选 pose；只有 P002 且无上下文时先确认素材库。

## 编号、唯一 ID 与图片变体

网页和 HTTP MCP 使用同一份持久编号映射，保存在数据卷的 SQLite 中。所有库按不同前缀分配连续素材号：POSE、DEPTH、PORTRAIT、EXPR、HAIR、OUTFIT、ANIME、DYNASTY、SCENE、LIGHT、PROP、FURN。素材号跨系列分配，不随名称/分类/系列改变或图片数组重排而变化；删除后不回收。私人素材移动库也保留已分配编号，前缀代表最初分配时的库，查询仍按当前 library。

例如素材 `POSE-000123` 的图片有 `POSE-000123-FRONT`、`POSE-000123-SIDE` 等。无多图时为 `-DEFAULT`，颜色等变体分配 `-V001` 等永久图片号。修改变体名称不改号，替换文件分配新号；后缀名称只是分配时的提示，实际 label/kind 以返回记录为准。缺图不分配假记录。

- `list_materials({"library":"pose","number":"POSE-000123"})` 唯一查素材；原 `P008` 仍可查系列候选。
- `get_material({"library":"pose","material_id":"POSE-000123"})` 取详情；旧 `full_single_P008` 继续兼容。
- `view_images({"items":[{"library":"pose","image_id":"POSE-000123-SIDE"}]})` 直接看指定图片；也可使用素材ID+view_id。
- 返回 `material_id` / `views[].image_id` 为新编号，`legacy_material_id` / `original_number` 保留旧身份。网页卡片显示素材号，详情显示素材号、原编号、当前图号。网页搜索支持新旧编号，旧hash链接继续有效。
- 线稿与深度姿势各有独立素材号，通过 `get_material.related_material` 关联对应素材。

- 一条素材是一套动作或一个参考对象，下面有若干张图片。
- 新素材 ID 全站唯一；旧完整ID仍需库区分。所有查询依然显式传 library，避免误选库。
- **number 是展示编号，允许重复**。管理员 HTTP MCP 默认开启18+，姿势 P002/P008 都会返回四个系列的候选。系列不是查询必填项；`list_materials({"library":"pose","number":"P008"})` 会报告 number_ambiguous。精确定位时增加 `filters:{"series":["全身·性感"]}`，或者使用完整唯一 material_id。不能取第一条作为唯一答案。可用服务器环境变量 `POSEWEAR_ALLOW_ADULT=0` 显式关闭。
- view_id 使用每条结果的 views，不使用数组索引。常见角度 front/high/low/side/oblique/back/eye；不同库原数组顺序不同，缺图不伪造。
- 发型“棕发/黑发”等属于 variant，使用返回的 variant ID，不冒充角度。无多图的素材只有 default 图片。
- 未指定 view_id 时优先正面，否则使用首张，并明确报告实际 view_id 和 used_default_view。
- 错误字段或值会返回修正建议；分页条件改变需重新查询；未匹配时不跨库、不静默放宽。

## 图片与隐私

所有工具只读。上传、修改和删除通过管理员网页登录。私人图片的 get_material 链接15分钟有效，Token重置后失效；view_images 直接从私人存储读取，不把管理员Token发往图片源站。内置图使用原站链接，CharaDB保持热链。单图输出 JPEG 最多1MB，外链下载最多12MB并受超时、地址校验约束；不缓存或存盘。模型与客户端必须支持 MCP image 内容块才能理解画面。未看图不能断言视觉风格。

本地 stdio 入口 `node /absolute/path/mcp/server.mjs` 保留，用于读取上游公开目录或环境变量 POSEWEAR_CATALOG_URL 指定的目录，不会自动获得服务器私人数据。HTTP 接口统一鉴权，GET 401/405不是网页故障。
