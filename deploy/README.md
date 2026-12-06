# 香港服务器部署

源码：https://github.com/zhengjiaocc/posewear （上游：https://github.com/atuizz/posewear）

访问：http://152.32.226.93:18787/#pose

阿里云镜像：`crpi-8ziiuyfb132t82h4.cn-guangzhou.personal.cr.aliyuncs.com/zhengjiao-app/posewear`

推送 main 后，GitHub Actions 构建 linux/amd64 镜像，运行代理协议测试、12 库目录和容器冒烟检查，然后发布提交 SHA / latest 标签，SSH 到 hk 部署对应 SHA。

GitHub Secrets：`ALIYUN_REGISTRY_USER`、`ALIYUN_REGISTRY_PASSWORD`、`DEPLOY_SSH_KEY`、`DEPLOY_KNOWN_HOSTS`。不把凭据写进源码和镜像。部署密钥专用于本项目。

容器 `posewear`，端口 `18787:8080`，状态位于 `/opt/posewear/deployed-image.txt`，使用只读文件系统、非 root 进程和自动重启。更新先拉镜像，保留旧容器，检查失败自动回滚。无服务端数据库，收藏、密钥、生成记录仍在浏览器中。

构建通过上游已有的目录发现和 SHA256 校验读取全部公开 JSON，生成指纹资源与中英文静态页面。素材图片保持原站链接（含 CharaDB），不下载和重新分发。容器启动和图库目录请求不依赖上游站点；图片加载仍依赖对应源站。页面注明非官方自部署，保留 MIT 版权与素材来源。

Node 运行层适配上游 Pages 生图代理，同源检查与限流保留；在连接时验证并固定 DNS 结果，阻止内网目标。不会把香港服务器本机引擎开放到公网。用户需自行填写生图服务商密钥。

HTTP IP 地址下 Service Worker、系统剪贴板及部分浏览器接口受限。后续绑定 HTTPS 域名时修改 Docker 构建参数 `SITE_URL`，重新构建并配置反向代理。

首次部署已验证容器健康、12 个目录和通过 SSH 隧道访问的浏览器页面。公网 TCP 18787 的请求尚未到达主机，需要在云平台安全组/端口映射放行后才能直接访问；GitHub 最后的公网检查会在未放行时失败，服务器容器继续运行。

手工回滚：停止并删除当前 `posewear` 容器，将最近的 `posewear-rollback-<时间戳>` 重命名为 `posewear` 后启动。不要清理回滚容器，直到确认新版本正常。
