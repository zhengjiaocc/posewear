'use strict';
(() => {
  const $=id=>document.getElementById(id);
  async function api(route,options={}) {
    const response=await fetch('/api/admin/'+route,options);
    let data;try{data=await response.json();}catch{throw Error('请求失败，请稍后重试');}
    if(response.status===401&&!$('loginForm'))location.href='/login';
    if(!response.ok)throw Error(data.error||'请求失败');return data;
  }
  const post=(route,data)=>api(route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  if($('loginForm')) {
    $('loginForm').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;$('loginError').textContent='';try{const data=new FormData(e.target);await post('login',{username:data.get('username'),password:data.get('password')});location.href='/';}catch(error){$('loginError').textContent=error.message;}finally{button.disabled=false;}};
    return;
  }
  if(!document.documentElement.hasAttribute('data-library-only'))return;
  const names={pose:'姿势',depth:'深度姿势',costume:'服装',anime:'动画服装',portrait:'人像',expr:'表情',hair:'发型',dyn:'历代服饰',scene:'场景',light:'光影',prop:'道具',furn:'家具'};
  const bar=document.createElement('div');bar.className='admin-bar';bar.innerHTML='<button id="privateOnly" type="button">自建素材</button><button id="uploadMaterial" type="button">上传</button><button id="adminSettings" type="button">管理</button>';
  document.querySelector('.tools').prepend(bar);
  const dialog=document.createElement('dialog');dialog.id='uploadDialog';dialog.className='admin-dialog';
  dialog.innerHTML=`<header><h2 id="uploadTitle">上传素材</h2><button type="button" id="uploadClose" aria-label="关闭">✕</button></header><form id="uploadForm"><div class="admin-row"><label>素材名称<input name="title" required maxlength="100"></label><label>素材库<select name="collection">${Object.entries(names).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}</select></label></div><div class="admin-row"><label>分类<input name="category" maxlength="80" placeholder="例如：人物参考"></label><label>标签<input name="tags" maxlength="500" placeholder="用空格分隔，便于 MCP 搜索"></label></div><label>中文描述<textarea name="zh" maxlength="4000"></textarea></label><label>英文描述<textarea name="en" maxlength="4000"></textarea></label><label>图片（JPG / PNG / WebP，每张最多 8MB，最多 8 张）<input name="images" type="file" accept="image/jpeg,image/png,image/webp" multiple></label><div id="uploadPreviews" class="upload-previews"></div><label>视角名称（每行对应一张图片）<textarea name="viewLabels" placeholder="正面&#10;侧面&#10;背面"></textarea></label><label class="admin-check"><input name="adult" type="checkbox" value="1">成人向素材（18+）</label><p class="admin-hint">图片仅管理员可见；MCP 使用管理员 Token。图片会转换为 WebP 并移除 EXIF / GPS 信息。编辑时不选新图片会保留原图，选择新图片会替换整组。</p><p id="uploadMessage" class="admin-message" role="alert"></p><div class="admin-actions"><button type="submit" class="primary" id="uploadSave">保存素材</button></div></form>`;
  document.body.append(dialog);
  const settings=document.createElement('dialog');settings.id='settingsDialog';settings.className='admin-dialog';
  settings.innerHTML='<header><h2>管理员设置</h2><button type="button" id="settingsClose" aria-label="关闭">✕</button></header><p class="admin-hint">MCP 地址：<code id="mcpAddress"></code><br>所有 MCP 请求都需要 Authorization: Bearer 管理员Token。重置后旧 Token 立即失效，私人图片临时链接也同时失效。</p><form id="tokenForm"><label>确认当前登录密码<input name="password" type="password" autocomplete="current-password" required></label><button type="submit">重置 MCP Token</button></form><pre id="tokenResult" class="admin-secret"></pre><button id="copyToken" type="button" hidden>复制 Token</button><hr><form id="passwordForm"><label>原密码<input name="oldPassword" type="password" autocomplete="current-password" required></label><label>新密码（至少 12 个字符）<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></label><button type="submit">修改密码并退出</button></form><p id="settingsMessage" class="admin-message" role="alert"></p><div class="admin-actions"><button id="logout" type="button">退出登录</button></div>';
  document.body.append(settings);$('mcpAddress').textContent=location.origin+'/mcp';
  let records=[],editing=null,previewURLs=[];
  function clearPreviews(){previewURLs.forEach(URL.revokeObjectURL);previewURLs=[];$('uploadPreviews').replaceChildren();}
  async function refresh(){records=(await api('materials')).items;await window.APP?.refreshPrivate();}
  function open(item) {
    editing=item||null;const form=$('uploadForm');form.reset();clearPreviews();$('uploadMessage').textContent='';$('uploadTitle').textContent=item?'编辑素材':'上传素材';
    for(const key of ['title','category','tags','zh','en'])form.elements[key].value=item?({title:item.ti,category:item.cat,tags:item.kw,zh:item.zh,en:item.en}[key]||''):'';
    form.elements.collection.value=item?.collection||(['pose','depth','costume','anime','portrait','expr','hair','dyn','scene','light','prop','furn'].includes(window.APP?.st.tab)?window.APP.st.tab:'portrait');
    form.elements.adult.checked=!!item?.a;form.elements.images.required=!item;
    form.elements.viewLabels.value=item?(item.angles||[]).map(a=>a.zh).join('\n'):'';
    dialog.showModal();
  }
  $('uploadMaterial').onclick=()=>open();$('uploadClose').onclick=()=>dialog.close();
  $('uploadForm').elements.images.onchange=e=>{clearPreviews();for(const file of e.target.files){const image=document.createElement('img');const url=URL.createObjectURL(file);previewURLs.push(url);image.src=url;image.alt=file.name;$('uploadPreviews').append(image);}};
  $('uploadForm').onsubmit=async e=>{e.preventDefault();const button=$('uploadSave');button.disabled=true;$('uploadMessage').textContent='正在处理图片…';try{const data=new FormData(e.target);data.set('labels',JSON.stringify(data.get('viewLabels').split('\n').map(x=>x.trim())));data.delete('viewLabels');await api('materials'+(editing?'/'+editing.id:''),{method:editing?'PUT':'POST',body:data});await refresh();dialog.close();window.APP?.toast('素材已保存');}catch(error){$('uploadMessage').textContent=error.message;}finally{button.disabled=false;}};
  $('privateOnly').onclick=()=>{window.APP.st.privateOnly=!window.APP.st.privateOnly;$('privateOnly').classList.toggle('active',window.APP.st.privateOnly);window.APP.apply();};
  $('adminSettings').onclick=()=>{settings.showModal();$('settingsMessage').textContent='';};
  function clearToken(){$('tokenResult').textContent='';$('tokenResult').removeAttribute('data-open');$('copyToken').hidden=true;}
  settings.addEventListener('close',()=>{clearToken();$('tokenForm').reset();$('passwordForm').reset();});
  $('settingsClose').onclick=()=>settings.close();
  $('tokenForm').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;try{const data=await post('token',{password:new FormData(e.target).get('password')});$('tokenResult').textContent=data.token;$('tokenResult').setAttribute('data-open','');$('copyToken').hidden=false;e.target.reset();$('settingsMessage').textContent='新 Token 仅显示这一次，请保存到你的 MCP 客户端。';}catch(error){$('settingsMessage').textContent=error.message;}finally{button.disabled=false;}};
  $('copyToken').onclick=()=>navigator.clipboard.writeText($('tokenResult').textContent);
  $('passwordForm').onsubmit=async e=>{e.preventDefault();try{await post('password',Object.fromEntries(new FormData(e.target)));location.href='/login';}catch(error){$('settingsMessage').textContent=error.message;}};
  $('logout').onclick=async()=>{await post('logout',{});location.href='/login';};
  window.ADMIN={edit:async id=>{await refresh();const item=records.find(x=>x.id===id);if(item)open(item);},remove:async id=>{if(!confirm('确定删除这条自建素材及图片吗？'))return;try{await api('materials/'+id,{method:'DELETE'});window.APP.lbClose();await refresh();window.APP.toast('素材已删除');}catch(error){window.APP.toast(error.message);}}};
})();
