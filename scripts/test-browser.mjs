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
  const credits = await browser.newPage({reducedMotion:'reduce'});
  const failures = [];
  credits.on('pageerror', e => failures.push(e.message));
  credits.on('response', r => { if (r.url().startsWith(url) && r.status() >= 400) failures.push(r.url()); });
  await credits.goto(url+'credits.html');
  for (const [width,height] of [[1280,800],[1280,650],[1440,900],[1024,768],[768,1024],[390,844],[360,740]]) {
    await credits.setViewportSize({width,height});
    await credits.locator('footer .close__media').scrollIntoViewIfNeeded();
    const geometry = await credits.evaluate(async () => {
      const image = document.querySelector('footer .close__media img');
      await image.decode();
      await document.fonts.ready;
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const links = box('footer .closing__links');
      const photo = image.getBoundingClientRect();
      return {
        gap: Math.round(links.top-photo.bottom),
        imageHeight: Math.round(photo.height),
        overflow: document.documentElement.scrollWidth - innerWidth,
        bottom: Math.round(box('footer').bottom-links.bottom),
      };
    });
    console.log('credits',width,height,geometry);
    assert.ok(geometry.gap >= 24 && geometry.gap <= 65 && geometry.imageHeight >= 140 && geometry.overflow <= 1 && geometry.bottom >= 0);
  }
  assert.deepEqual(failures,[]);
} finally { await browser.close(); }
