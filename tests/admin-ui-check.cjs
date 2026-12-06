const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.env.U||'http://127.0.0.1:18788/';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);await page.waitForURL('**/login');
  await page.locator('[name=password]').fill(process.env.ADMIN_PASSWORD);await page.locator('#loginForm button').click();await page.waitForURL(url=>url.pathname==='/');
  await page.waitForSelector('#grid .card');await page.locator('#uploadMaterial').click();
  await page.locator('#uploadForm [name=title]').fill('UI 私人人像');await page.locator('#uploadForm [name=collection]').selectOption('portrait');
  await page.locator('#uploadForm [name=tags]').fill('admin-ui-regression');
  await page.locator('#uploadForm [name=images]').setInputFiles(require('node:path').join(__dirname,'fixtures/person.png'));
  await page.locator('#uploadSave').click();await page.waitForSelector('#uploadDialog',{state:'hidden'});
  await page.locator('#libraryMenu summary').click();await page.locator('#libraryMenu [data-tab=portrait]').click();
  await page.waitForFunction(()=>window.APP?.st.tab==='portrait'&&window.APP?.DATA?.portrait?.some(x=>x.kw==='admin-ui-regression'));
  await page.locator('#privateOnly').click();await page.waitForFunction(()=>document.querySelectorAll('#grid .card').length>0);
  const item=await page.evaluate(()=>window.APP.DATA.portrait.find(x=>x.kw==='admin-ui-regression'));
  await page.locator(`.card[data-k="r:${item.id}"] .phk`).click();await page.waitForSelector('#lb:not([hidden])');
  await page.locator('[data-private-edit]').click();await page.waitForSelector('#uploadDialog[open]');
  await page.locator('#uploadForm [name=title]').fill('UI 私人人像已编辑');await page.locator('#uploadSave').click();await page.waitForSelector('#uploadDialog',{state:'hidden'});
  await page.keyboard.press('Escape');await page.waitForSelector('#lb',{state:'hidden'});
  await page.locator(`.card[data-k="r:${item.id}"] .phk`).click();await page.waitForSelector('#lb:not([hidden])');
  page.once('dialog',d=>d.accept());await page.locator('[data-private-delete]').click();await page.waitForFunction(id=>!window.APP.ITEMS['r:'+id],item.id);
  await page.locator('#adminSettings').click();assert.ok(await page.locator('#tokenForm').isVisible());await page.locator('#logout').click();await page.waitForURL('**/login');
  assert.deepEqual(errors,[]);console.log('PASS administrator UI: login, upload, private filter, view, edit, delete and logout with original gallery.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
