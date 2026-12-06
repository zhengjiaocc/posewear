"""Build only the reference library and its fingerprinted metadata. No image downloads."""
import hashlib
import json
import os
from pathlib import Path
import shutil
ROOT=Path(__file__).resolve().parent.parent
os.chdir(ROOT)
dist=ROOT/'dist'
if dist.exists(): shutil.rmtree(dist)
(dist/'assets').mkdir(parents=True)
names='poses depths costumes anime portraits expressions hair dynasties scenes lights props furniture'.split()
assets={}
origins=set()
def collect(value):
    if isinstance(value,dict):
        for key,item in value.items():
            if key in {'t','m','i','o'} and isinstance(item,str) and item.startswith('https://'):
                origins.add('/'.join(item.split('/')[:3]))
            else: collect(item)
    elif isinstance(value,list):
        for item in value: collect(item)
def put(name,content):
    data=content.encode('utf-8') if isinstance(content,str) else content
    base,ext=name.rsplit('.',1)
    target=f'assets/{base}.{hashlib.sha256(data).hexdigest()[:10]}.{ext}'
    (dist/target).write_bytes(data)
    assets[name]=target
for name in names:
    content=(ROOT/'catalog-snapshot'/f'{name}.json').read_text(encoding='utf-8')
    items=json.loads(content)
    if not isinstance(items,list) or not items: raise ValueError('Missing populated catalog: '+name)
    collect(items)
    put(name+'.json',content)
app=(ROOT/'src/app.js').read_text(encoding='utf-8')
for name in names: app=app.replace(repr(name+'.json'),repr('/'+assets[name+'.json']))
put('app.js',app)
put('style.css',(ROOT/'src/style.css').read_bytes())
site=os.environ.get('POSEWEAR_SITE','https://yizi.zhengjiao.cc').rstrip('/')
html=(ROOT/'src/index.html').read_text(encoding='utf-8').replace('__SITE__',site)
for name in ('app.js','style.css'): html=html.replace('"'+name+'"','"/'+assets[name]+'"')
(dist/'index.html').write_text(html,encoding='utf-8')
(dist/'404.html').write_text('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>页面不存在</title><h1>页面不存在</h1><a href="/">返回素材库</a></html>',encoding='utf-8')
shutil.copy2(ROOT/'src/favicon.svg',dist/'favicon.svg')
shutil.copy2(ROOT/'LICENSE',dist/'LICENSE.txt')
# Retire the former application cache so existing browsers receive the library.
(dist/'sw.js').write_text("self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(Promise.all([caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('posewear-')).map(k=>caches.delete(k)))),self.clients.claim()])));",encoding='utf-8')
policy=("default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob: "+' '.join(sorted(origins))+"; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; worker-src 'self'")
(dist/'_headers').write_text('/*\n  Content-Security-Policy: '+policy+'\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: DENY\n',encoding='utf-8')
print('Built reference library: 12 catalogs, one script, one stylesheet, HTTP MCP.')
