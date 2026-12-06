const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.env.U||'http://127.0.0.1:18788/';
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'#pose');await page.waitForSelector('#grid .card');
    assert.equal(await page.locator('#collections a').count(),12);
    assert.equal(await page.locator('#wbCfg, #studio, #history, #trayFab').count(),0);
    assert.equal(await page.locator('script[src]').count(),1);
    for(const type of ['pose','depth','costume','anime','portrait','expr','hair','dyn','scene','light','prop','furn']){
      await page.locator(`#collections a[data-type="${type}"]`).click();
      await page.waitForFunction(()=>document.getElementById('subtitle').textContent.includes('条参考'));
      assert.ok(await page.locator('#grid .card').count()>0,type);
    }
    await page.locator('#collections a[data-type="pose"]').click();
    await page.waitForSelector('#grid .card');
    await page.locator('#search').fill('no-such-reference-93814');
    assert.equal(await page.locator('#grid .card').count(),0);
    assert.ok(await page.locator('#empty').isVisible());
    await page.locator('#reset').click();
    await page.locator('#category').selectOption({label:'坐姿'});
    assert.ok(await page.locator('#grid .card').count()>0);
    await page.locator('#grid .card').first().click();
    await page.waitForSelector('#detail[open]');
    assert.ok((await page.locator('#zh').textContent()).length>0);
    const before=await page.locator('#detailImage').getAttribute('src');
    await page.locator('#angle').selectOption('1');
    assert.notEqual(await page.locator('#detailImage').getAttribute('src'),before);
    await page.keyboard.press('Escape');
    await page.locator('#grid .card').first().click();
    await page.waitForSelector('#detail[open]');
    await page.locator('#close').click();
    if(process.env.SCREENSHOT)await page.screenshot({path:process.env.SCREENSHOT,fullPage:false});
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.deepEqual(errors,[]);
    console.log('PASS library UI: 12 collections, search, filters, details, views, repeat opening, mobile and no workbench.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
