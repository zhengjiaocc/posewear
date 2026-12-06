"""Build from the published, fingerprint-checked catalog snapshot without downloading pictures."""
import json
import os
import re
from pathlib import Path
import shutil
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import post

os.chdir(ROOT)
snapshot = ROOT / 'catalog-snapshot'
dist = ROOT / 'dist'
dist.mkdir(exist_ok=True)
catalogs = {name: json.loads((snapshot / name).read_text(encoding='utf-8')) for name in post.CATALOG_FILES}
origins = set()
def collect(value):
    if isinstance(value, dict):
        for key, item in value.items():
            if key in {'t','m','i','o'} and isinstance(item,str) and item.startswith('https://'):
                origins.add('/'.join(item.split('/')[:3]))
            else:
                collect(item)
    elif isinstance(value, list):
        for item in value:
            collect(item)
collect(catalogs)
for source in (ROOT / 'src').iterdir():
    if source.suffix in {'.svg','.png','.webmanifest'}:
        shutil.copy2(source, dist / source.name)
poses = catalogs['poses.json']
site = os.environ.get('POSEWEAR_SITE', 'https://yizi.zhengjiao.cc')
post.run({
    'dist_dir': str(dist), 'catalogs': catalogs, 'site':site,
    'hotlink_origins':sorted(origins),
    'data': {'poses':{p['id']:p for p in poses}, 'poses_list':poses,
             'costumes':catalogs['costumes.json'], 'anime':catalogs['anime.json'],
             'portraits':catalogs['portraits.json']},
})
for page in dist.rglob('*.html'):
    text = page.read_text(encoding='utf-8')
    # SEO assumes medium images are relative; snapshot catalogs carry absolute source URLs.
    text = text.replace(site+'/https://','https://').replace('"/https://','"https://')
    text = re.sub(r'https://posewear\.pages\.dev(?=/(?:p|c|a|r|e|y|s|l|t|f)/(?:m|i)/)',
                  '__UPSTREAM_IMAGE__',text)
    text = text.replace('https://posewear.pages.dev',site).replace('__UPSTREAM_IMAGE__','https://posewear.pages.dev')
    text = text.replace('<b>衣姿</b><small>PoseWear</small>', '<b>灵感参考</b><small>自部署</small>')
    text = text.replace('© 衣姿 PoseWear', '灵感参考 · 非官方自部署 · 基于 PoseWear')
    text = text.replace('收藏、浏览记录、筛选偏好、成人内容开关和试穿记录只保存在你的浏览器（localStorage / IndexedDB），不上传。清除浏览器数据即可删除。', '筛选偏好保存在浏览器；管理员上传的图片、名称、标签和描述保存在本服务器的私人素材库中，可编辑或删除。')
    text = re.sub(r'(<article id="officialNotice">).*?(</article>)', r'\1<strong>个人素材库</strong><p>本网站为非官方私人部署，仅管理员登录后使用。自建素材保存在服务器，MCP 统一使用管理员 Token。</p>\2', text, flags=re.S)
    # Keep the original gallery layout. This deployment exposes only browsing and MCP.
    text = text.replace('<html ', '<html data-library-only ', 1)
    text = re.sub(r'<a\b[^>]*class="static-dock".*?</a>', '', text, flags=re.S)
    text = re.sub(r'href="/#workbench/([^"/]+)/([^"/]+)"', r'href="/#\1/\2"', text)
    page.write_text(text,encoding='utf-8')
manifest = json.loads((dist/'manifest.webmanifest').read_text(encoding='utf-8'))
manifest.update(name='灵感参考 · 自部署',short_name='灵感参考')
(dist/'manifest.webmanifest').write_text(json.dumps(manifest,ensure_ascii=False),encoding='utf-8')
shutil.copy2(ROOT/'LICENSE',dist/'LICENSE.txt')
for filename in ('login.html','admin.js','admin.css'):
    shutil.copy2(ROOT/'src'/filename,dist/filename)
# Authenticated pages and uploaded portraits must never be retained by the former offline cache.
(dist/'sw.js').write_text("self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(Promise.all([caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('posewear-')).map(k=>caches.delete(k)))),self.clients.claim()])));",encoding='utf-8')
# These Pages-only files are not exposed by the Node server.
shutil.rmtree(dist/'functions',ignore_errors=True)
print('Container site built with 12 catalogs; image files remain upstream.')
