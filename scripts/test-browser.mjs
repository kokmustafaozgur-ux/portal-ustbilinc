import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const url = 'http://127.0.0.1:8321/';
const browser = await chromium.launch({channel:'chrome'});
try {
  for (const width of [360,390,1024,1280]) {
    const ctx = await browser.newContext({viewport:{width,height:844}, reducedMotion:'reduce'});
    const page = await ctx.newPage();
    const errors = [];
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{ if (r.url().startsWith(url) && r.status()>=400) errors.push(r.url()); });
    const fit = async () => assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Taşma '+width);
    await page.goto(url);
    await page.waitForSelector('#kesfet-grid li');
    await fit();
    assert.equal(await page.locator('#kesfet-grid li').count(),6);
    await page.click('#kesfet-more');
    assert.equal(await page.locator('#kesfet-grid li').count(),12);
    await page.click('[data-type="haritalar"]');
    await page.fill('#kesfet-input','bitsin bu cile');
    await page.click('#kesfet-random');
    assert.match(await page.getAttribute('#kesfet-grid a','href'),/bitsin-bu-cile&bolum=map/);
    await page.reload();
    await page.waitForSelector('#kesfet-grid a');
    assert.equal(await page.inputValue('#kesfet-input'),'bitsin bu cile');
    await page.click('#yayin-dizini summary');
    assert.equal(await page.locator('#yayin-dizini li:not([hidden])').count(),10);
    await page.click('#eser-more');
    assert.ok(await page.locator('#yayin-dizini li:not([hidden])').count()>=44);
    await page.fill('#eser-ara','garip diyaloglar');
    await page.waitForSelector('#yayin-dizini li:not([hidden]) .dizin-media-btn');
    await fit();
    await page.fill('#soru-note-input','Test notu');
    await page.click('#soru-next');
    assert.equal(await page.inputValue('#soru-note-input'),'');
    await page.fill('#soru-note-input','Örnek yanıt');
    await page.click('#soru-note-save');
    await page.click('#aforizma-fav');
    await page.reload();
    await page.click('#vizyon [data-defter-open]');
    await page.waitForSelector('#defter-drawer');
    assert.match(await page.innerText('#defter-body'),/Örnek yanıt/);
    assert.equal(await page.innerText('#defter-favs-count'),'1');
    await page.keyboard.press('Escape');
    await page.locator('#defter-backdrop').waitFor({state:'hidden'});
    await fit();
    if (width===390) {
      for (const [format,h] of [['story',1920],['post',1350]]) {
        await page.click('[data-card-format="'+format+'"]');
        for (const theme of ['cream','navy','emerald']) {
          await page.click('[data-card-theme="'+theme+'"]');
          const [download] = await Promise.all([page.waitForEvent('download'),page.click('#aforizma-download')]);
          const png = await readFile(await download.path());
          assert.equal(png.readUInt32BE(16),1080);
          assert.equal(png.readUInt32BE(20),h);
        }
      }
      await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
      await ctx.setOffline(true);
      await page.reload({waitUntil:'domcontentloaded'});
      await page.waitForSelector('#kesfet-grid a');
      await ctx.setOffline(false);
    }
    assert.deepEqual(errors,[]);
    console.log(width+'px OK');
    await ctx.close();
  }
} finally { await browser.close(); }
