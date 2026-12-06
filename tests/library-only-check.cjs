const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.env.U||'http://127.0.0.1:18788/';
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'login');
    await page.locator('[name=username]').fill('admin');
    await page.locator('[name=password]').fill(process.env.ADMIN_PASSWORD);
    await page.locator('#loginForm button').click();
    await page.waitForURL(url=>url.pathname==='/');
    await page.goto(base+'#pose');await page.waitForSelector('#grid .card');
    assert.equal(await page.locator('html').getAttribute('data-library-only'),'');
    assert.ok(await page.locator('#libraryMenu').isVisible());
    for(const selector of ['.tabs>[data-tab="studio"]','#personalMenu','#trayFab'])assert.equal(await page.locator(selector).isVisible(),false,selector);
    assert.ok(await page.locator('#grid .card .angs button').count()>0);
    const stableId=await page.evaluate(()=>window.APP.st.list[0].material_uid);
    assert.match(stableId,/^POSE-\d{6}$/);
    assert.ok((await page.locator('#grid .card').first().textContent()).includes(stableId));
    await page.locator('#q').fill('no-such-reference-93153');
    await page.waitForFunction(()=>document.querySelectorAll('#grid .card').length===0);
    await page.locator('#q').fill('');await page.waitForSelector('#grid .card');
    await page.locator('#grid .phk').first().click();
    await page.waitForSelector('#lb:not([hidden])');
    assert.ok((await page.locator('#lb .material-identity').textContent()).includes('POSE-'));
    for(const selector of ['#lb [data-x="fav"]','#lb [data-x="sel"]','#lb [data-x="try"]'])assert.equal(await page.locator(selector).first().isVisible(),false,selector);
    assert.ok(await page.locator('#lb [data-ai]').count()>0);
    await page.keyboard.press('Escape');
    await page.goto(base+'#studio');
    await page.waitForURL('**/#pose');await page.waitForSelector('#grid .card');
    await page.goto(base+'#fav');await page.waitForURL('**/#pose');
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.deepEqual(errors,[]);
    console.log('PASS original gallery preserved; workbench, personal and dock entry points removed; search, angles and mobile work.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
