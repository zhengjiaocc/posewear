# 香港服务器部署

源码：https://github.com/zhengjiaocc/posewear （上游：https://github.com/atuizz/posewear）

访问：https://yizi.zhengjiao.cc/#pose （HTTPS 反代至服务器 18787 端口）

当前界面保留上游图库的原始布局与样式，仅通过构建注入的 `data-library-only` 模式移除“工作台”“我的”、底部创作台，以及收藏/加入工作台按钮与命令。筛选、视角、灯箱、速写、语言、主题和 HTTP MCP 均保留；旧工作台和个人页 hash 回到图库。构建清除静态详情页的工作台入口。

阿里云镜像：`crpi-8ziiuyfb132t82h4.cn-guangzhou.personal.cr.aliyuncs.com/zhengjiao-app/posewear`

推送 main 后，GitHub Actions 构建 linux/amd64 镜像，运行代理协议测试、12 库目录和容器冒烟检查，然后发布提交 SHA / latest 标签，SSH 到 hk 部署对应 SHA。

GitHub Secrets：`ALIYUN_REGISTRY_USER`、`ALIYUN_REGISTRY_PASSWORD`、`DEPLOY_SSH_KEY`、`DEPLOY_KNOWN_HOSTS`。不把凭据写进源码和镜像。部署密钥专用于本项目。

容器 `posewear`，端口 `18787:8080`，状态位于 `/opt/posewear/deployed-image.txt`，使用只读镜像、独立可写数据挂载、非 root 进程和自动重启。更新先拉镜像，保留旧容器，检查失败自动回滚。管理员账号和自建素材存于私人 SQLite 数据库。

构建通过上游已有的目录发现和 SHA256 校验读取全部公开 JSON，生成指纹资源与中英文静态页面。素材图片保持原站链接（含 CharaDB），不下载和重新分发。容器启动和图库目录请求不依赖上游站点；图片加载仍依赖对应源站。页面注明非官方自部署，保留 MIT 版权与素材来源。

Node 运行层适配上游 Pages 生图代理，同源检查与限流保留；在连接时验证并固定 DNS 结果，阻止内网目标。不会把香港服务器本机引擎开放到公网。用户需自行填写生图服务商密钥。

远程 MCP：`https://yizi.zhengjiao.cc/mcp`，Streamable HTTP，全部请求统一管理员 Bearer Token。仅5个工具：get_catalog、get_library、list_materials、get_material、view_images。先选库再查询；展示编号精确查询可有多条，library+material_id唯一定位，view_id用实际视角/变体ID而非数组索引。列表/详情文字，看图工具单张或6张拼图；默认768px，high单图1600px，输出最多1MB。私人链接有效期15分钟，原Token保持。详见 mcp/README.md。

网页地址默认跳转 /login，账号 admin，不开放注册。首次部署自动生成密码和 Token，仅 root 可读取 `/opt/posewear/initial-credentials.txt`。后续可在管理页修改密码、重置 Token，不会读取环境变量覆盖数据库中的新凭据。

持久数据位于 `/opt/posewear/data`，SQLite 与 images/ 同目录；部署挂载到 /data，UID 1000 写入，镜像只读。更新前停止旧容器并备份整个数据目录到 `/opt/posewear/backups/`，新容器重用原数据。不要将初始凭据、数据或备份提交 Git，目录和备份应保密。图片校验并转换 WebP，去除 EXIF/GPS，不保留上传原文件。每张最多 8MB，单条最多 8 个视角。

同一SQLite还保存永久素材/图片编号及自增序列。首次启动分配内置编号，后续启动复用，新增只追加，删除不回收。网页与MCP均读取该映射，不按排序动态生成显示号。每库前缀不同，系列不参与编号；旧编号/旧ID/旧链接兼容。迁移不修改原始素材或图片文件。启动分配完成才监听端口；更新前已有离线全量备份，可恢复映射及素材。

Docker 构建参数 `SITE_URL` 默认使用 HTTPS 域名，部署时显式设置 `PUBLIC_ORIGIN=https://yizi.zhengjiao.cc`，让代理同源验证使用外部域名。更换域名需同时修改两处。运行层不会信任客户端提供的转发协议头。

已配置 HTTPS 反代，GitHub 最后的公网检查访问域名健康接口，无需直接对公网开放 TCP 18787。

手工回滚：停止并删除当前 `posewear` 容器，将最近的 `posewear-rollback-<时间戳>` 重命名为 `posewear` 后启动。不要清理回滚容器，直到确认新版本正常。
