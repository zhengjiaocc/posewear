import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual, createHash, createHmac } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { collections } from '../scripts/catalog-source.mjs';
import { createIdRegistry } from './id-registry.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');
const random=()=>randomBytes(32).toString('base64url');
function equal(a,b){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);}
function fail(status,message){throw Object.assign(new Error(message),{status});}
export async function createPrivateStore(directory,origin) {
  await fs.mkdir(path.join(directory,'images'),{recursive:true,mode:0o700});
  const db=new DatabaseSync(path.join(directory,'library.sqlite'));
  const ids=createIdRegistry(db);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS materials (id TEXT PRIMARY KEY,collection TEXT NOT NULL,record TEXT NOT NULL,created INTEGER NOT NULL);`);
  const get=key=>db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value;
  const set=(key,value)=>db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(key,value);
  if(!get('password')) {
    if(!process.env.ADMIN_PASSWORD||!process.env.MCP_TOKEN) throw new Error('Initial ADMIN_PASSWORD and MCP_TOKEN are required');
    if(process.env.ADMIN_PASSWORD.length<12||process.env.MCP_TOKEN.length<32) throw new Error('Initial credentials are too short');
    const salt=random();
    db.exec('BEGIN');
    try {set('password',salt+':'+scryptSync(process.env.ADMIN_PASSWORD,salt,64).toString('hex'));set('token',digest(process.env.MCP_TOKEN));set('signing',random());db.exec('COMMIT');}
    catch(error){db.exec('ROLLBACK');throw error;}
  }
  const attempts=new Map();
  let checking=false;
  function password(value){if(typeof value!=='string'||value.length>256)return false;const [salt,hash]=get('password').split(':');return equal(scryptSync(value,salt,64).toString('hex'),hash);}
  function token(req){const match=req.headers.authorization?.match(/^Bearer (\S+)$/i);return !!match&&equal(digest(match[1]),get('token'));}
  function session(req){const raw=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('pw_session='))?.slice(11);return !!raw&&!!db.prepare('SELECT hash FROM sessions WHERE hash=? AND expires>?').get(digest(raw),Date.now());}
  function login(value,ip){
    const now=Date.now();let entry=attempts.get(ip);if(!entry||now-entry.start>900000){entry={start:now,count:0};attempts.set(ip,entry);}
    if(attempts.size>2048)for(const [key,v] of attempts)if(now-v.start>900000)attempts.delete(key);
    if(entry.count>=10||checking)fail(429,'尝试过于频繁，请稍后重试');
    entry.count++;
    checking=true;let valid;try{valid=password(value);}finally{checking=false;}
    if(!valid)fail(401,'账号或密码错误');
    attempts.delete(ip);const raw=random();db.prepare('DELETE FROM sessions WHERE expires<?').run(now);db.prepare('INSERT INTO sessions VALUES (?,?)').run(digest(raw),now+7*86400000);return raw;
  }
  function logout(req){const raw=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('pw_session='))?.slice(11);if(raw)db.prepare('DELETE FROM sessions WHERE hash=?').run(digest(raw));}
  function rotate(value){if(!password(value))fail(401,'密码不正确');const raw=random();set('token',digest(raw));return raw;}
  function changePassword(old,next){if(!password(old))fail(401,'原密码不正确');if(typeof next!=='string'||next.length<12||next.length>128)fail(400,'新密码需为 12–128 个字符');const salt=random();set('password',salt+':'+scryptSync(next,salt,64).toString('hex'));db.exec('DELETE FROM sessions');}
  function list(type){return db.prepare('SELECT collection,record FROM materials ORDER BY created DESC').all().filter(row=>!type||row.collection===type).map(row=>ids.assign(row.collection,[{...JSON.parse(row.record),collection:row.collection,private:true}])[0]);}
  function signedURL(url){const u=new URL(url,origin);if(u.origin!==new URL(origin).origin||!/^\/media\/[a-f0-9]{32}\.webp$/.test(u.pathname))return url;const exp=Math.floor(Date.now()/1000)+900;const sig=createHmac('sha256',get('signing')+get('token')).update(u.pathname+':'+exp).digest('base64url');return u.origin+u.pathname+'?expires='+exp+'&sig='+sig;}
  function validLink(url){const exp=Number(url.searchParams.get('expires'));if(!Number.isInteger(exp)||exp<Math.floor(Date.now()/1000)||exp>Math.floor(Date.now()/1000)+900)return false;const expected=createHmac('sha256',get('signing')+get('token')).update(url.pathname+':'+exp).digest('base64url');return equal(url.searchParams.get('sig')||'',expected);}
  function text(data,key,max,required=false){const value=data.get(key);if(value!==null&&typeof value!=='string')fail(400,'字段格式错误');const s=(value||'').trim();if(s.length>max||required&&!s)fail(400,'请填写有效的名称与描述');return s;}
  async function save(data,id) {
    const type=text(data,'collection',24,true);if(!Object.hasOwn(collections,type))fail(400,'素材分类无效');
    const title=text(data,'title',100,true),cat=text(data,'category',80)||'自定义',zh=text(data,'zh',4000)||title,en=text(data,'en',4000),tags=text(data,'tags',500);
    const old=id?db.prepare('SELECT record FROM materials WHERE id=?').get(id):null;if(id&&!old)fail(404,'素材不存在');
    const files=data.getAll('images').filter(f=>typeof f!=='string'&&f.size);
    if(files.length>8||!old&&!files.length)fail(400,'请上传 1–8 张图片');
    let labels;try{labels=JSON.parse(text(data,'labels',2000)||'[]');}catch{fail(400,'视角名称格式无效');}
    if(!Array.isArray(labels)||labels.some(x=>typeof x!=='string'||x.length>60))fail(400,'视角名称格式无效');
    const created=[];
    try {
      const angles=[];
      for(let i=0;i<files.length;i++) {
        const file=files[i];if(file.size>8*1024*1024)fail(413,'每张图片不能超过 8MB');
        const input=Buffer.from(await file.arrayBuffer());
        const pipeline=sharp(input,{limitInputPixels:40000000,animated:false});let meta;try{meta=await pipeline.metadata();}catch{fail(400,'无法读取图片');}
        if(!['jpeg','png','webp'].includes(meta.format)||!meta.width||!meta.height||(meta.pages||1)>1)fail(400,'仅支持非动画 JPG、PNG、WebP 图片');
        const key=randomBytes(16).toString('hex')+'.webp';
        // Re-encode and remove EXIF/GPS. Originals are never retained.
        let output;try{output=await pipeline.rotate().resize({width:2400,height:2400,fit:'inside',withoutEnlargement:true}).webp({quality:90}).toBuffer();}catch{fail(400,'图片处理失败');}
        await fs.writeFile(path.join(directory,'images',key),output,{flag:'wx',mode:0o600});created.push(key);
        const image=new URL('/media/'+key,origin).href;
        angles.push({zh:labels[i]||'视角 '+(i+1),en:labels[i]||'View '+(i+1),t:image,m:image,i:image,o:image});
      }
      const previous=old?JSON.parse(old.record):null;
      const record={id:id||'custom-'+randomBytes(12).toString('hex'),ti:title,zh,en,cat,kw:tags,line:'自定义',lineEn:'custom reference',no:id||'自定义',private:true,a:data.get('adult')==='1'?1:0,angles:files.length?angles:previous.angles};
      if(!files.length&&labels.length)record.angles=record.angles.map((a,i)=>({...a,zh:labels[i]||a.zh,en:labels[i]||a.en}));
      db.prepare('INSERT INTO materials VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET collection=excluded.collection,record=excluded.record').run(record.id,type,JSON.stringify(record),Date.now());
      if(files.length&&previous)await removeFiles(previous);
      return ids.assign(type,[{...record,collection:type}])[0];
    } catch(error){for(const key of created)await fs.unlink(path.join(directory,'images',key)).catch(()=>{});throw error;}
  }
  async function removeFiles(record){for(const angle of record.angles||[]){const key=new URL(angle.i).pathname.split('/').pop();if(/^[a-f0-9]{32}\.webp$/.test(key))await fs.unlink(path.join(directory,'images',key)).catch(()=>{});}}
  async function remove(id){const row=db.prepare('SELECT record FROM materials WHERE id=?').get(id);if(!row)fail(404,'素材不存在');db.prepare('DELETE FROM materials WHERE id=?').run(id);await removeFiles(JSON.parse(row.record));}
  async function media(url){const key=url.pathname.slice('/media/'.length);if(!/^[a-f0-9]{32}\.webp$/.test(key))fail(404,'图片不存在');try{return await fs.readFile(path.join(directory,'images',key));}catch{fail(404,'图片不存在');}}
  return {token,session,login,logout,rotate,changePassword,list,save,remove,signedURL,validLink,media,assignIds:ids.assign,pairedMaterial:ids.paired,close:()=>db.close()};
}
