import { Readable } from 'node:stream';

export function createAdminApi(store,origin) {
  const secure=new URL(origin).protocol==='https:';
  const cookie=value=>`pw_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${value?604800:0}${secure?'; Secure':''}`;
  function json(res,status,data,headers={}){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...headers});res.end(JSON.stringify(data));}
  async function read(req,max) {
    if(Number(req.headers['content-length']||0)>max)throw Object.assign(new Error('请求过大'),{status:413});
    const chunks=[];let bytes=0;
    for await(const chunk of req){bytes+=chunk.length;if(bytes>max)throw Object.assign(new Error('请求过大'),{status:413});chunks.push(chunk);}
    return Buffer.concat(chunks);
  }
  return async function admin(req,res,url) {
    if(!url.pathname.startsWith('/api/admin/'))return false;
    try {
      if(!['GET','POST','PUT','DELETE'].includes(req.method)){json(res,405,{error:'不支持的请求方法'});return true;}
      if(req.method!=='GET'&&req.headers.origin!==origin) {json(res,403,{error:'只接受本站请求'});return true;}
      const route=url.pathname.slice('/api/admin/'.length);
      if(route==='login'&&req.method==='POST') {
        const input=JSON.parse((await read(req,4096)).toString());
        const session=store.login(input.username==='admin'?input.password:'',req.socket.remoteAddress||'unknown');
        json(res,200,{ok:true},{'set-cookie':cookie(session)});return true;
      }
      if(!store.session(req)){json(res,401,{error:'请先登录'});return true;}
      if(route==='me'&&req.method==='GET'){json(res,200,{username:'admin'});return true;}
      if(route==='logout'&&req.method==='POST'){store.logout(req);json(res,200,{ok:true},{'set-cookie':cookie('')});return true;}
      if(route==='token'&&req.method==='POST') {
        const input=JSON.parse((await read(req,4096)).toString());json(res,200,{token:store.rotate(input.password)});return true;
      }
      if(route==='password'&&req.method==='POST') {
        const input=JSON.parse((await read(req,4096)).toString());store.changePassword(input.oldPassword,input.password);json(res,200,{ok:true},{'set-cookie':cookie('')});return true;
      }
      if(route==='materials'&&req.method==='GET'){json(res,200,{items:store.list()});return true;}
      const match=route.match(/^materials(?:\/(custom-[a-f0-9]{24}))?$/);
      if(match&&['POST','PUT'].includes(req.method)) {
        if((req.method==='PUT')!==!!match[1]){json(res,400,{error:'素材地址无效'});return true;}
        if(!req.headers['content-type']?.startsWith('multipart/form-data')){json(res,415,{error:'请使用图片上传表单'});return true;}
        const bytes=await read(req,65*1024*1024);
        const data=await new Response(bytes,{headers:{'content-type':req.headers['content-type']}}).formData();
        const item=await store.save(data,match[1]);json(res,200,{item});return true;
      }
      if(match?.[1]&&req.method==='DELETE'){await store.remove(match[1]);json(res,200,{ok:true});return true;}
      json(res,404,{error:'接口不存在'});
    } catch(error){json(res,error.status||400,{error:error.status?error.message:'请求格式无效'});}
    return true;
  };
}
