import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const errors = [];
let articleCount = 0;

const fail = (msg) => errors.push(msg);
const checkFile = (relPath, context) => {
  const full = resolve(ROOT, relPath);
  if (!existsSync(full)) fail(`Eksik dosya (${context}): ${relPath}`);
};

const isLocalRef = (raw = '') => {
  const v = raw.trim();
  if (!v) return false;
  if (/^(https?:|mailto:|tel:|data:|blob:|javascript:|#)/i.test(v)) return false;
  return true;
};

const cleanLocalPath = (raw = '') => raw.trim().split('#')[0].split('?')[0];

// 1. JSON validation
const jsonFiles = [
  'manifest.json',
  'assets/data/latest.json',
  'assets/data/aphorisms.json',
  'assets/data/youtube.json',
  'assets/data/search-index.json',
  'assets/data/media-links.json',
];
let manifestData = null;
const parsedJson = {};
for (const rel of jsonFiles) {
  const full = join(ROOT, rel);
  if (!existsSync(full)) {
    fail(`Eksik JSON dosyası: ${rel}`);
    continue;
  }
  try {
    const parsed = JSON.parse(readFileSync(full, 'utf8'));
    parsedJson[rel] = parsed;
    if (rel === 'manifest.json') manifestData = parsed;
  } catch (err) {
    fail(`Geçersiz JSON (${rel}): ${err.message}`);
  }
}

// 2. Manifest icon paths
if (manifestData && Array.isArray(manifestData.icons)) {
  for (const icon of manifestData.icons) {
    if (icon?.src && isLocalRef(icon.src)) {
      checkFile(cleanLocalPath(icon.src), 'manifest.json icon');
    }
  }
}

// 3. Inspect HTML files (assets, anchors, brand/copy, inline scripts)
const htmlFiles = ['index.html', 'credits.html'];
for (const htmlRel of htmlFiles) {
  const full = join(ROOT, htmlRel);
  if (!existsSync(full)) {
    fail(`Eksik HTML dosyası: ${htmlRel}`);
    continue;
  }
  const html = readFileSync(full, 'utf8');

  // Collect IDs in document
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));

  // Local href / src attributes
  for (const m of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
    const val = m[1].trim();
    if (val.startsWith('#')) {
      const targetId = val.slice(1);
      if (targetId && !ids.has(targetId)) {
        fail(`Kırık iç bağlantı (${htmlRel}): ${val}`);
      }
      continue;
    }
    if (isLocalRef(val)) {
      checkFile(cleanLocalPath(val), htmlRel);
    }
  }

  // srcset entries
  for (const m of html.matchAll(/\bsrcset="([^"]+)"/g)) {
    for (const part of m[1].split(',')) {
      const candidate = part.trim().split(/\s+/)[0];
      if (candidate && isLocalRef(candidate)) {
        checkFile(cleanLocalPath(candidate), `${htmlRel} srcset`);
      }
    }
  }

  // SEO / Open Graph / Twitter Card absolute URL checks
  const expectedBase = 'https://portal.ustbilinc.com/';
  const canonical = html.match(/<link[^>]+rel="canonical"[^>]*href="([^"]+)"/i)?.[1] || '';
  const ogUrl = html.match(/<meta[^>]+property="og:url"[^>]*content="([^"]+)"/i)?.[1] || '';
  const ogImage = html.match(/<meta[^>]+property="og:image"[^>]*content="([^"]+)"/i)?.[1] || '';
  const twImage = html.match(/<meta[^>]+name="twitter:image"[^>]*content="([^"]+)"/i)?.[1] || '';
  for (const [label, val] of [['canonical', canonical], ['og:url', ogUrl], ['og:image', ogImage], ['twitter:image', twImage]]) {
    if (!val.startsWith(expectedBase)) {
      fail(`SEO etiketi mutlak portal adresi değil (${htmlRel} ${label}): "${val}"`);
    }
    if (/www\.portal\.ustbilinc\.com/i.test(val)) {
      fail(`SEO etiketinde istenmeyen www öneki (${htmlRel} ${label}): "${val}"`);
    }
  }

  // Image alt / width / height CLS checks
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    const src = tag.match(/\bsrc="([^"]+)"/)?.[1] || '(unknown)';
    const alt = tag.match(/\balt="([^"]*)"/)?.[1];
    const w = tag.match(/\bwidth="(\d+)"/)?.[1];
    const h = tag.match(/\bheight="(\d+)"/)?.[1];
    if (!alt || !alt.trim() || !w || !h) {
      fail(`Eksik img niteliği (${htmlRel}): ${src} (alt=${!!alt}, width=${w}, height=${h})`);
    }
  }

  // Inline script syntax validation
  const scripts = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .filter((m) => !/type="application\/ld\+json"/i.test(m[0]) && !/\bsrc=/i.test(m[0]));
  scripts.forEach((m, i) => {
    try {
      new Function(m[1]);
    } catch (err) {
      fail(`Satır içi JS sözdizimi hatası (${htmlRel} script #${i + 1}): ${err.message}`);
    }
  });

  // Brand & copy checks
  if (/şarkılar ve klipler ve/i.test(html)) {
    fail(`Tekrarlı 've' ifadesi bulundu (${htmlRel}): "şarkılar ve klipler ve"`);
  }
  const lines = html.split(/\r?\n/);
  lines.forEach((line, idx) => {
    if (!/Üstbilinç/i.test(line)) return;
    if (htmlRel === 'index.html' && line.includes('replace(/Üstbilinç/g')) return;
    fail(`Standart dışı 'Üstbilinç' yazımı (${htmlRel}:${idx + 1})`);
  });

  // Check #yayin-dizini entries in index.html
  if (htmlRel === 'index.html') {
    const validYtIds = new Set();
    const ytJson = parsedJson['assets/data/youtube.json'];
    if (ytJson) {
      for (const arr of [ytJson.music, ytJson.main]) {
        if (Array.isArray(arr)) arr.forEach((x) => { if (x?.id) validYtIds.add(x.id); });
      }
    }
    const idxJson = parsedJson['assets/data/search-index.json'];
    if (idxJson && Array.isArray(idxJson.items)) {
      idxJson.items.forEach((x) => { if (x?.ytId) validYtIds.add(x.ytId); });
    }

    const articleTitles = new Set();
    const expected = new Set();
    const hosts = new Set(['www.ustbilinc.com','ustbilinc.com','yazi-atlasi.ozgurkok.chatgpt.site','atlas.ustbilinc.com','www.youtube.com','youtube.com']);
    function validLink(link) {
      try { const url = new URL(link); return url.protocol === 'https:' && hosts.has(url.hostname); } catch { return false; }
    }
    if (!idxJson?.items?.length || idxJson.total !== idxJson.items.length) fail('Arama kaydı sayısı tutarsız.');
    for (const entry of idxJson?.items || []) {
      if (!validLink(entry.link) || !entry.title || !Array.isArray(entry.tags)) fail('Geçersiz arama kaydı: '+entry.title);
      if (['Yazı Atlası','Üst Bilinç'].includes(entry.source)) expected.add(entry.link);
    }
    for (const rel of jsonFiles) if (JSON.stringify(parsedJson[rel] || {}).includes('[object Object]')) fail('Okunamayan metin: '+rel);
    const seen = new Set();
    const ulMatch = html.match(/<ul id="yayin-dizini-list">([\s\S]*?)<\/ul>/);
    if (!ulMatch) {
      fail('index.html içinde #yayin-dizini-list bulunamadı');
    } else {
      const liMatches = [...ulMatch[1].matchAll(/<li>([\s\S]*?)<\/li>/g)];
      articleCount = liMatches.length;
      if (!articleCount || !html.includes('dizini · '+articleCount+' yazı')) fail('Dizin sayısı yanlış');
      for (const [,body] of liMatches) {
        const title = body.match(/<strong>(.*?)<\/strong>/)?.[1]?.replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').trim();
        if (!title) fail('Başlıksız yayın');
        articleTitles.add(title);
        const links = new Map([...body.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map(([,url,label])=>[label,url.replaceAll('&amp;','&')]));
        for (const [label,url] of links) {
          if (!validLink(url)) fail('Geçersiz adres: '+title);
          expected.delete(url);
          if (seen.has(url)) fail('Tekrarlanan bağlantı: '+url);
          seen.add(url);
        }
        const atlas = links.get('Atlas');
        const post = links.get('Yazıyı oku');
        if (!post && !atlas) fail('Bağlantısız kayıt: '+title);
        if (post && !/^https:\/\/(www\.)?ustbilinc\.com\/post\//.test(post)) fail('Hatalı yazı adresi: '+title);
        if (atlas) {
          const dest = new URL(atlas);
          if (!dest.searchParams.has('yazi')) fail('Atlas yazısı eksik: '+title);
          dest.searchParams.set('bolum','map');
          if (links.get('Harita') !== dest.href) fail('Harita yanlış: '+title);
        }
      }
      for (const url of expected) fail('Dizinde eksik: '+url);
    }

    const mediaLinks = parsedJson['assets/data/media-links.json'];
    if (mediaLinks && typeof mediaLinks === 'object') {
      for (const [article, entries] of Object.entries(mediaLinks)) {
        if (!articleTitles.has(article)) {
          fail(`media-links.json içinde #yayin-dizini'de bulunmayan yazı: ${article}`);
        }
        if (!Array.isArray(entries)) continue;
        for (const entry of entries) {
          if (!/^[a-zA-Z0-9_-]{11}$/.test(entry?.ytId || '') || !['music','video'].includes(entry.kind) || !entry.title || !validYtIds.has(entry.ytId)) {
            fail(`media-links.json doğrulanmamış ytId (${article}): ${entry?.ytId}`);
          }
        }
      }
    }

    const rotalarMatch = html.match(/<section[^>]*id="rotalar"[\s\S]*?<\/section>/);
    if (rotalarMatch) {
      for (const m of rotalarMatch[0].matchAll(/data-yt="([^"]+)"/g)) {
        if (!validYtIds.has(m[1])) {
          fail(`#rotalar doğrulanmamış data-yt: ${m[1]}`);
        }
      }
    }
  }
}

// 4. JSON brand check
for (const rel of ['assets/data/latest.json', 'assets/data/search-index.json']) {
  const txt = readFileSync(join(ROOT, rel), 'utf8');
  if (/"(?:source|category)"\s*:\s*"Üstbilinç"/.test(txt)) {
    fail(`Standart dışı 'Üstbilinç' etiketi bulundu (${rel})`);
  }
}

// 5. External JS syntax check
for (const jsRel of ['scripts/sync-feed.mjs','scripts/directory.mjs','sw.js']) {
  const full = join(ROOT, jsRel);
  if (!existsSync(full)) {
    fail(`Eksik JS dosyası: ${jsRel}`);
    continue;
  }
  try {
    execFileSync(process.execPath, ['--check', full], { stdio: 'pipe' });
  } catch (err) {
    fail(`JS sözdizimi hatası (${jsRel}): ${err.stderr?.toString() || err.message}`);
  }
}

if (errors.length) {
  console.error('Doğrulama başarısız:');
  errors.forEach((e) => console.error(`  - ${e}`));
  process.exit(1);
}

console.log(`Doğrulama başarılı. Dizin: ${articleCount} yazı. JSON, bağlantı yapısı, dosyalar, marka ve sözdizimi denetlendi.`);
