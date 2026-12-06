# PoseWear MCP

Agent 可以从图库中选人物、姿势、服装与环境，取得指定视角的图片直链，再把它们组合成一段可转发的生图提示词。

## 接入

### 远程 HTTP（已部署）

地址：**https://yizi.zhengjiao.cc/mcp**

传输类型选 **Streamable HTTP**。所有调用均要求管理员 Token，不提供匿名访问或注册。网页以管理员密码登录，在“管理”中确认密码后重置 Token；新 Token 仅显示一次，旧 Token 立即失效。

支持 URL 配置的 MCP 客户端可使用：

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

HTTP 服务与网页共用容器及端口，每次请求独立校验 Token。未授权请求返回 401；认证后的 GET 返回 405 是正常行为，应由 MCP 客户端发送 POST。读取镜像内目录及管理员自建素材。私人图片链接有效期 15 分钟，允许模型临时读取，Token 重置后旧链接失效。上游素材图片仍使用原站链接。上传通过网页登录操作，MCP 保持只读。

### 本地 stdio（保留）

在仓库根目录执行：

```sh
npm ci
codex mcp add posewear -- node "$PWD/mcp/server.mjs"
```

新启的 Codex 会话可以发现这四个工具。项目中的 [PoseWear skill](../.agents/skills/posewear/SKILL.md) 提供选图工作流。

其他支持 stdio 的 MCP 客户端可以使用以下配置。将路径替换为实际仓库的绝对路径：

```json
{
  "mcpServers": {
    "posewear": {
      "command": "node",
      "args": ["/absolute/path/to/posewear/mcp/server.mjs"]
    }
  }
}
```

默认使用 PoseWear 已发布的公开目录，安装后可直接启用。本地开发时，在客户端环境中设置 `POSEWEAR_CATALOG_URL=http://127.0.0.1:8787/` 即可读取 `npm start` 的预览，也可填写自托管站点。分享的图片地址使用该站声明的 canonical URL 与素材域名；自托管时应正确设置构建参数 `POSEWEAR_SITE` 和 `POSEWEAR_ASSET_HOST`。目录在进程内缓存，重启 MCP 服务即可重新读取发布版本。默认隐藏标为成人向的素材；部署者可主动设置 `POSEWEAR_ALLOW_ADULT=1` 以包含这些条目。

## 从搜索到参考图

| 工具 | 用法 |
| --- | --- |
| `posewear_list_collections` | 返回十二个库的 ID、中英日名称和可见条数。 |
| `posewear_search_references` | 按库、关键词检索。返回条目 ID、可用角度数及分页位置 `nextOffset`。 |
| `posewear_get_reference` | 按库、条目 ID 和角度返回直链、提示词和图库详情页。 |
| `posewear_view_image` | 按库、条目 ID 和角度读取单张图，返回标准 MCP 图片内容块，让视觉模型直接查看画面。支持自建私人素材。 |
| `posewear_compose_brief` | 按传入顺序生成提示词与参考图清单，`prompt` 可指定自己的文案。 |

例如，先查找 `collection="pose"` 下的站姿并获取所有角度，再将其中一个角度与选好的服装一起传给 `posewear_compose_brief`：

```json
{
  "references": [
    {"collection":"pose","id":"full_single_P001","angle":1},
    {"collection":"costume","id":"SPR-0001"}
  ],
  "language":"zh",
  "prompt":"按第一张图的姿势与机位，穿第二张图的服装。"
}
```

先搜索，再对选中的素材调用 `posewear_view_image` 查看画面，最后获取链接或组合 brief。搜索和详情仅返回文字；看图工具返回文字与 `{type:"image", mimeType:"image/jpeg", data:"<base64>"}`，一次一张，最长边 1600px、输出不超过 1MB。客户端必须支持 MCP 图片内容转交给视觉模型。私人图片从本地存储读取，外链图按需读取、不持久保存，读取失败返回工具错误，不把链接冒充图片内容。CharaDB 仍保留原站链接。
