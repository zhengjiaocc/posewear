'use strict';
(() => {
  const AH='';
  const CATALOG_FILES = {
    pose:'poses.json',depth:'depths.json',costume:'costumes.json',anime:'anime.json',
    portrait:'portraits.json',expr:'expressions.json',hair:'hair.json',dyn:'dynasties.json',
    scene:'scenes.json',light:'lights.json',prop:'props.json',furn:'furniture.json',
  };
  const names={pose:'姿势',depth:'深度姿势',costume:'服装',anime:'动画服装',portrait:'人像',expr:'表情',hair:'发型',dyn:'历代服饰',scene:'场景',light:'光影',prop:'道具',furn:'家具'};
  const $=id=>document.getElementById(id);
  const cache=new Map();
  let type='pose',items=[],filtered=[],visible=0,selected=null,generation=0,timer;
  function link(type,label){const a=document.createElement('a');a.href='#'+type;a.textContent=label;a.dataset.type=type;return a;}
  for(const [id,name] of Object.entries(names)){$('collections').append(link(id,name));$('footerCollections').append(link(id,name));}
  function title(item){return item.ti||item.zh||item.id;}
  function view(item,index=0){return item.angles?.[index]||item;}
  function image(item,index=0,large=false){const a=view(item,index);return a[large?'i':'t']||a.m||a.i||a.o||a.t;}
  function absolute(url){return new URL(url,AH||location.origin).href;}
  function category(item){return item.cat||item.era||item.emo||item.sec||'';}
  async function load(id){
    if(!cache.has(id))cache.set(id,fetch(CATALOG_FILES[id]).then(r=>{if(!r.ok)throw Error('目录加载失败');return r.json();}).then(d=>Array.isArray(d)?d:d.items).catch(e=>{cache.delete(id);throw e;}));
    return cache.get(id);
  }
  function status(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,2000);}
  async function copy(value){try{await navigator.clipboard.writeText(value);status('已复制');}catch{status('复制失败，请手动复制');}}
  function filter(){
    const terms=$('search').value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    filtered=items.filter(it=>($('adult').checked||!it.a)&&(!$('category').value||category(it)===$('category').value)&&terms.every(t=>[it.id,it.ti,it.zh,it.en,it.ja,it.kw,it.cat,it.catEn,it.line,it.lineEn,it.era,it.emo,it.len,it.st,...(it.angles||[]).flatMap(a=>[a.zh,a.en])].join(' ').toLowerCase().includes(t)));
    visible=0;$('grid').replaceChildren();$('count').textContent=filtered.length.toLocaleString()+' 条素材';$('empty').hidden=!!filtered.length;more();
  }
  function more(){
    const fragment=document.createDocumentFragment();
    for(const item of filtered.slice(visible,visible+36)){
      const button=document.createElement('button');button.type='button';button.className='card';
      const img=document.createElement('img');img.src=absolute(image(item));img.alt=title(item);img.loading='lazy';img.referrerPolicy=item.ref||'no-referrer';
      const text=document.createElement('div');text.className='card-text';
      const heading=document.createElement('strong');heading.textContent=title(item);
      const label=document.createElement('span');label.textContent=[category(item),item.angles?item.angles.length+' 个视角':item.id].filter(Boolean).join(' · ');
      text.append(heading,label);button.append(img,text);button.addEventListener('click',()=>{const hash=type+'/'+encodeURIComponent(item.id);if(location.hash.slice(1)===hash)open(item);else location.hash=hash;});fragment.append(button);
    }
    visible=Math.min(visible+36,filtered.length);$('grid').append(fragment);$('more').hidden=visible>=filtered.length;
  }
  function updateDetail(){
    const index=Number($('angle').value)||0,a=view(selected,index);
    $('detailImage').src=absolute(image(selected,index,true));$('detailImage').alt=title(selected);
    $('original').href=absolute(a.o||image(selected,index,true));
    $('zh').textContent=[selected.zh,selected.line,a!==selected?a.zh:''].filter(Boolean).join('，')||'—';
    $('en').textContent=[selected.en,selected.lineEn,a!==selected?a.en:''].filter(Boolean).join(', ')||'—';
    $('ja').textContent=selected.ja?'原文：'+selected.ja:'';
  }
  function open(item,index=0){
    selected=item;$('detailTitle').textContent=title(item);$('detailType').textContent=names[type];$('detailId').textContent=item.id;
    $('angle').replaceChildren();(item.angles||[{zh:'默认视角'}]).forEach((a,i)=>$('angle').add(new Option(a.zh||a.en||String(i+1),i)));
    $('angle').value=String(Math.min(Math.max(index,0),$('angle').options.length-1));$('angleLabel').hidden=!item.angles;
    updateDetail();if(!$('detail').open)$('detail').showModal();
  }
  async function route(){
    const hash=location.hash.slice(1);if(hash==='mcp')return;
    const [id,entry,index]=hash.split('/');if(!names[id]){location.replace('#pose');return;}
    const current=++generation;if($('detail').open)$('detail').close();
    type=id;$('title').textContent=names[type];document.title=names[type]+' · 灵感参考';
    for(const a of $('collections').children){a.classList.toggle('active',a.dataset.type===type);a.setAttribute('aria-current',a.dataset.type===type?'page':'false');}
    $('subtitle').textContent='正在读取素材目录…';$('grid').replaceChildren();
    try{
      const data=await load(type);if(current!==generation)return;items=data;
      $('search').value='';$('category').replaceChildren(new Option('全部分类',''));
      [...new Set(items.map(category).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-CN')).forEach(c=>$('category').add(new Option(c,c)));
      $('subtitle').textContent=items.length.toLocaleString()+' 条参考 · 中英文描述 · 图片视角';filter();
      if(entry){const item=items.find(i=>i.id===decodeURIComponent(entry));if(item&&($('adult').checked||!item.a))open(item,Number(index)||0);}
    }catch{$('subtitle').textContent='目录加载失败，请刷新重试';}
  }
  $('search').addEventListener('input',filter);$('category').addEventListener('change',filter);
  $('adult').addEventListener('change',()=>{if($('adult').checked&&!confirm('部分素材为成人向参考。请确认你已满 18 岁。'))$('adult').checked=false;filter();});
  $('reset').addEventListener('click',()=>{$('search').value='';$('category').value='';filter();});$('more').addEventListener('click',more);
  $('angle').addEventListener('change',updateDetail);$('close').addEventListener('click',()=>$('detail').close());
  $('detail').addEventListener('click',e=>{if(e.target===$('detail'))$('detail').close();});
  $('copyPrompt').addEventListener('click',()=>copy($('zh').textContent+'\n'+$('en').textContent));$('copyImage').addEventListener('click',()=>copy($('detailImage').src));
  $('copyMcp').addEventListener('click',()=>copy($('mcpUrl').textContent));
  addEventListener('hashchange',route);route();
  if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
})();
