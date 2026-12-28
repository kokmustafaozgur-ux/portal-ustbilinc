import { renderDirectory } from './directory.mjs';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const FEED_URL = 'https://www.ustbilinc.com/blog-feed.xml';
const ATLAS_URL = process.env.ATLAS_URL || 'https://yazi-atlasi.ozgurkok.chatgpt.site/';
const FETCH_TIMEOUT_MS = 15000;

const fetchWithTimeout = (url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) => fetch(url, {
  ...options,
  signal: options.signal || AbortSignal.timeout(timeoutMs),
});
const YT_MUSIC_CHANNEL = 'UCAtbXM3EoV5FvA06Y3TrHdQ';
const YT_MAIN_CHANNEL = 'UCwO3S4qUQTkqRu7siFxqSlw';
const DATA_PATH = join(ROOT, 'assets/data/latest.json');
const APHORISMS_PATH = join(ROOT, 'assets/data/aphorisms.json');
const YOUTUBE_PATH = join(ROOT, 'assets/data/youtube.json');
const SEARCH_INDEX_PATH = join(ROOT, 'assets/data/search-index.json');
const HTML_PATH = join(ROOT, 'index.html');
const SITEMAP_PATH = join(ROOT, 'sitemap.xml');

const normalizeBrand = (s = '') => String(s).replace(/Üstbilinç/g, 'Üst Bilinç');

const MONTHS_TR = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];

const MONTHS_TR_MAP = Object.fromEntries(
  MONTHS_TR.map((m, i) => [m.toLocaleLowerCase('tr-TR'), i]),
);

const normTr = (s = '') => String(s)
  .toLocaleLowerCase('tr-TR')
  .replace(/ğ/g, 'g')
  .replace(/ü/g, 'u')
  .replace(/ş/g, 's')
  .replace(/ı/g, 'i')
  .replace(/ö/g, 'o')
  .replace(/ç/g, 'c')
  .replace(/â/g, 'a')
  .replace(/î/g, 'i')
  .replace(/û/g, 'u');

const TAG_RULES = [
  { tag: 'huzur', label: 'Huzur', words: ['huzur', 'sakin', 'ic dunya', 'dingin', 'firtina', 'sessiz', 'nefes', 'sukur', 'sabir', 'yorgun', 'dinlen', 'mutlu', 'umut'] },
  { tag: 'sinirlar', label: 'Sınırlar', words: ['sinir', 'hayir', 'rol', 'parcalan', 'koru', 'yuk', 'tuket', 'zorla', 'baski', 'ozgur', 'halat', 'kafes', 'yetis'] },
  { tag: 'ozdeger', label: 'Özdeğer', words: ['ozdeger', 'benlik', 'kendin', 'kimlik', 'utanc', 'kabul', 'deger', 'guven', 'ayna', 'maske', 'sac', 'yuz', 'imza', 'yapim asamas'] },
  { tag: 'iliskiler', label: 'İlişkiler', words: ['iliski', 'aile', 'cocuk', 'sevgi', 'kucakla', 'anne', 'baba', 'insan', 'iki ben', 'dinle', 'samim', 'bag', 'aidiyet', 'kalabalik', 'dost', 'yalniz'] },
  { tag: 'felsefe', label: 'Felsefe', words: ['felsefe', 'duzen', 'anlam', 'sorgu', 'dusunce', 'hakikat', 'yasam', 'hayat', 'zaman', 'onyargi', 'vicdan', 'adalet', 'zulum', 'tohum', 'agac', 'dunya', 'anlatilan'] },
  { tag: 'siir', label: 'Şiir', words: ['siir', 'dize', 'sair', 'masal', 'hikaye', 'oyku', 'sesli siir', 'edebiyat'] },
  { tag: 'muzik', label: 'Müzik', words: ['muzik', 'sarki', 'beste', 'enstruman', 'sesli', 'melodi', 'ozgur ruh', 'ritim'] },
];

const inferTags = (text, extraTags = []) => {
  const haystack = normTr(text);
  const found = new Set(extraTags);
  for (const rule of TAG_RULES) {
    if (rule.words.some((w) => haystack.includes(w))) {
      found.add(rule.tag);
    }
  }
  return [...found];
};

const decodeXml = (str = '') => str
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/&nbsp;/g, ' ')
  .replace(/<[^>]+>/g, '')
  .replace(/\s+/g, ' ')
  .trim();

const formatDateTr = (raw) => {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getUTCDate()} ${MONTHS_TR[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

const parseDateTr = (raw = '') => {
  const m = String(raw).trim().match(/^(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)\s+(\d{4})$/);
  if (!m) return 0;
  const monthIdx = MONTHS_TR_MAP[m[2].toLocaleLowerCase('tr-TR')];
  if (monthIdx === undefined) return 0;
  return Date.UTC(Number(m[3]), monthIdx, Number(m[1]));
};

const clipSummary = (text, max = 118) => {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean || clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 45 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:!?-]+$/, '')}…`;
};

const shortTitle = (text, max = 56) => {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const primary = clean.split('|')[0].trim();
  if (primary.length >= 12 && primary.length <= max) return primary;
  return clipSummary(primary || clean, max);
};

const cleanYtDescription = (raw, fallback) => {
  const cleaned = decodeXml(raw)
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/#[\p{L}\p{N}_-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 24) return fallback;
  return clipSummary(cleaned, 104);
};

const escapeHtml = (s = '') => String(s)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const readJsonSafe = (path) => {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    console.warn(`::warning::Mevcut JSON okunamadı (${path}): ${err.message}`);
    return null;
  }
};

const extractBalancedBracket = (str, openIdx, openChar = '[', closeChar = ']') => {
  if (openIdx < 0 || str[openIdx] !== openChar) return null;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = openIdx; i < str.length; i += 1) {
    const ch = str[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === openChar) depth += 1;
    else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) return str.slice(openIdx, i + 1);
    }
  }
  return null;
};

async function fetchUstbilinc() {
  const res = await fetchWithTimeout(FEED_URL, { headers: { 'User-Agent': 'ustbilinc-portal-sync/1.3' } });
  if (!res.ok) throw new Error(`Üst Bilinç RSS fetch failed: ${res.status}`);
  const xml = await res.text();
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 12).map((m) => {
    const body = m[1];
    const tag = (name) => {
      const match = body.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`));
      return match ? decodeXml(match[1]) : '';
    };
    const title = tag('title');
    const link = tag('link');
    const category = normalizeBrand(tag('category') || 'Üst Bilinç');
    const pubDate = tag('pubDate');
    const dateTr = formatDateTr(pubDate);
    const summary = clipSummary(tag('description'), 118);
    return { title, link, category, pubDate, dateTr, summary };
  }).filter((item) => item.title && /^https:\/\/(?:www\.)?ustbilinc\.com\/post\//.test(item.link));
  if (!items.length) throw new Error('No Üst Bilinç RSS items parsed');
  return items;
}

async function fetchYaziAtlasiCatalog(html) {
  // New external /catalog.js format (Dec 2026+)
  const extMatch = html.match(/src="(\/catalog\.js[^"]*)"/);
  if (extMatch) {
    const catUrl = new URL(extMatch[1], ATLAS_URL).toString();
    const catRes = await fetchWithTimeout(catUrl, { headers: { 'User-Agent': 'ustbilinc-portal-sync/1.3' } });
    if (catRes.ok) {
      const js = await catRes.text();
      const jsonIdx = js.indexOf('{');
      const jsonStr = extractBalancedBracket(js, jsonIdx, '{', '}');
      if (jsonStr) return JSON.parse(jsonStr);
      console.warn(`::warning::Yazı Atlası /catalog.js içinde JSON bulunamadı, satır içi yedeğe geçiliyor.`);
    } else {
      console.warn(`::warning::Yazı Atlası /catalog.js yanıt vermedi (${catRes.status}), satır içi yedeğe geçiliyor.`);
    }
  }
  // Legacy inline <script id="atlasCatalog"> fallback
  const inlineMatch = html.match(/<script id="atlasCatalog" type="application\/json">([\s\S]*?)<\/script>/);
  if (inlineMatch) return JSON.parse(inlineMatch[1]);
  throw new Error('Yazı Atlası catalog not found (/catalog.js or inline atlasCatalog)');
}

async function fetchYaziAtlasi() {
  const res = await fetchWithTimeout(ATLAS_URL, { headers: { 'User-Agent': 'ustbilinc-portal-sync/1.3' } });
  if (!res.ok) throw new Error(`Yazı Atlası fetch failed: ${res.status}`);
  const html = await res.text();
  const catalog = await fetchYaziAtlasiCatalog(html);

  const sorted = Object.entries(catalog)
    .map(([slug, entry], idx) => ({
      slug,
      entry,
      idx,
      ts: parseDateTr(entry.date),
    }))
    .filter((x) => x.entry?.title)
    .sort((a, b) => (b.ts - a.ts) || (a.idx - b.idx));

  const atlasAllItems = sorted.map(({ slug, entry }) => ({
    slug,
    title: entry.title,
    link: `${ATLAS_URL}?yazi=${encodeURIComponent(slug)}`,
    category: entry.type || 'Yazı Atlası',
    dateTr: entry.date || '',
    summary: clipSummary(entry.summary || entry.subtitle || '', 118),
    quote: typeof entry.quote === 'string' ? entry.quote : (entry.quote?.text || ''),
  }));

  const atlasItems = atlasAllItems.slice(0, 4);
  if (!atlasItems.length) throw new Error('No Yazı Atlası articles parsed');

  const aphorisms = [];
  const seenQuotes = new Set();
  const addQuote = (quote, entry, slug) => {
    const value = typeof quote === 'string' ? quote : quote?.text ?? quote?.quote ?? quote?.content;
    if (typeof value !== 'string' || value.includes('[object Object]')) return;
    const clean = value.replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 12 || seenQuotes.has(clean)) return;
    seenQuotes.add(clean);
    aphorisms.push({
      quote: clean,
      article: entry.title,
      slug,
      url: `${ATLAS_URL}?yazi=${encodeURIComponent(slug)}&bolum=aphorisms`,
    });
  };

  try {
    const newestSlug = sorted[0].slug;
    const readerRes = await fetchWithTimeout(
      `${ATLAS_URL}?yazi=${encodeURIComponent(newestSlug)}&bolum=aphorisms`,
      { headers: { 'User-Agent': 'ustbilinc-portal-sync/1.3' } },
    );
    if (readerRes.ok) {
      const readerHtml = await readerRes.text();
      const titleToSlug = new Map(sorted.map((x) => [x.entry.title.trim(), x.slug]));
      const bySlug = new Map();
      const afMatches = [...readerHtml.matchAll(/"aphorisms"\s*:\s*\[/g)];
      for (const m of afMatches) {
        const arrOpenIdx = readerHtml.indexOf('[', m.index);
        const arrJson = extractBalancedBracket(readerHtml, arrOpenIdx, '[', ']');
        if (!arrJson) continue;
        let parsedList;
        try {
          parsedList = JSON.parse(arrJson);
        } catch {
          continue;
        }
        if (!Array.isArray(parsedList) || !parsedList.length) continue;
        const ctx = readerHtml.slice(Math.max(0, m.index - 45000), m.index);
        const titleMatches = [...ctx.matchAll(/"title"\s*:\s*"((?:\\.|[^"\\])+)"/g)];
        if (!titleMatches.length) continue;
        let rawTitle;
        try {
          rawTitle = JSON.parse(`"${titleMatches.at(-1)[1]}"`).trim();
        } catch {
          rawTitle = titleMatches.at(-1)[1].trim();
        }
        const matchedSlug = titleToSlug.get(rawTitle);
        if (matchedSlug && !bySlug.has(matchedSlug)) {
          bySlug.set(matchedSlug, parsedList);
        }
      }
      for (const { slug, entry } of sorted) {
        const list = bySlug.get(slug);
        if (!list) continue;
        for (const q of list.slice(0, 4)) {
          addQuote(q, entry, slug);
          if (aphorisms.length >= 36) break;
        }
        if (aphorisms.length >= 36) break;
      }
    }
  } catch (err) {
    console.warn('Yazı Atlası reader aphorisms fetch warning:', err.message);
  }

  if (aphorisms.length < 8) {
    for (const { slug, entry } of sorted) {
      addQuote(entry.quote, entry, slug);
      if (aphorisms.length >= 24) break;
    }
  }

  return { atlasItems, atlasAllItems, aphorisms };
}

async function fetchYoutubeChannel(channelId, fallbackSummary, limit = 10) {
  const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
  const res = await fetchWithTimeout(url, { headers: { 'User-Agent': 'ustbilinc-portal-sync/1.3' } });
  if (!res.ok) throw new Error(`YouTube RSS failed (${channelId}): ${res.status}`);
  const xml = await res.text();
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].slice(0, limit).map((m) => {
    const body = m[1];
    const id = body.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1]?.trim() || '';
    const fullTitle = decodeXml(body.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '');
    const published = body.match(/<published>([^<]+)<\/published>/)?.[1]?.trim() || '';
    const rawDesc = body.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1] || '';
    return {
      id,
      title: fullTitle,
      shortTitle: shortTitle(fullTitle, 38),
      published,
      dateTr: formatDateTr(published),
      link: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`,
      summary: cleanYtDescription(rawDesc, fallbackSummary),
    };
  }).filter((item) => /^[A-Za-z0-9_-]{11}$/.test(item.id) && item.title);
  if (!entries.length) throw new Error(`No YouTube entries parsed (${channelId})`);
  return entries;
}

const prevLatest = readJsonSafe(DATA_PATH);
const prevAphorisms = readJsonSafe(APHORISMS_PATH);
const prevYoutube = readJsonSafe(YOUTUBE_PATH);

let ustbilincAll = prevLatest?.items || [];
let atlasItems = prevLatest?.atlasItems || [];
let atlasAllItems = atlasItems;
let aphorismsItems = prevAphorisms?.items || [];
let ytMusicAll = prevYoutube?.music || [];
let ytMainAll = prevYoutube?.main || [];

const previous = readJsonSafe(SEARCH_INDEX_PATH)?.items || [];
const media = readJsonSafe(join(ROOT,'assets/data/media-links.json'));
const offline = process.argv.includes('--from-cache');
const oldSource = name => previous.filter(item => normalizeBrand(item.source) === name);
aphorismsItems = aphorismsItems.filter(x => typeof x.quote === 'string' && !x.quote.includes('[object Object]'));
let anyOk = false;
const failedSources = [];

if (!offline) {
  try {
    ustbilincAll = await fetchUstbilinc();
    anyOk = true;
  } catch (err) {
    failedSources.push('Üst Bilinç RSS');
    console.warn(`::warning::Kaynak senkronizasyonu başarısız (Üst Bilinç RSS): ${err.message}`);
  }

  try {
    const atlas = await fetchYaziAtlasi();
    if (atlas.atlasAllItems.length < oldSource('Yazı Atlası').length) throw new Error('Katalog küçüldü, önceki Atlas korundu. Silme işlemlerini elle denetleyin.');
    atlasItems = atlas.atlasItems;
    atlasAllItems = atlas.atlasAllItems;
    if (atlas.aphorisms.length) {
      const slugs = new Set(atlasAllItems.map(i => i.slug));
      const seen = new Set(atlas.aphorisms.map(i => i.quote));
      aphorismsItems = [...atlas.aphorisms, ...aphorismsItems.filter(i => slugs.has(i.slug) && !seen.has(i.quote))].slice(0,36);
    }
    anyOk = true;
  } catch (err) {
    failedSources.push('Yazı Atlası');
    console.warn(`::warning::Kaynak senkronizasyonu başarısız (Yazı Atlası): ${err.message}`);
  }

  try {
    ytMusicAll = await fetchYoutubeChannel(
      YT_MUSIC_CHANNEL,
      'Özgür Ruh Müzik kanalından güncel enstrümantal ve sesli kayıt.',
      10,
    );
    anyOk = true;
  } catch (err) {
    failedSources.push('YouTube Müzik');
    console.warn(`::warning::Kaynak senkronizasyonu başarısız (YouTube Müzik): ${err.message}`);
  }

  try {
    ytMainAll = await fetchYoutubeChannel(
      YT_MAIN_CHANNEL,
      'Hayat ve Düşünce kanalından güncel anlatı.',
      10,
    );
    anyOk = true;
  } catch (err) {
    failedSources.push('YouTube Ana');
    console.warn(`::warning::Kaynak senkronizasyonu başarısız (YouTube Ana): ${err.message}`);
  }

  if (!anyOk) {
    throw new Error('All content sources failed');
  }

}
const ustbilincItems = ustbilincAll.slice(0, 4);
const ytMusicItems = ytMusicAll.slice(0, 4);
const ytMainItems = ytMainAll.slice(0, 4);

const nowIso = new Date().toISOString();
let changed = false;
function writeData(path, data) {
  const old = readJsonSafe(path);
  if (old && JSON.stringify({...old,updatedAt:null}) === JSON.stringify({...data,updatedAt:null})) return;
  changed = true;
  writeFileSync(path, JSON.stringify(data,null,2)+'\n');
}
mkdirSync(dirname(DATA_PATH), { recursive: true });

writeData(DATA_PATH, {
  updatedAt: nowIso,
  source: FEED_URL,
  atlasSource: ATLAS_URL,
  items: ustbilincItems,
  atlasItems,
});

if (aphorismsItems.length) {
  writeData(APHORISMS_PATH, {
    updatedAt: nowIso,
    source: ATLAS_URL,
    items: aphorismsItems,
  });
}

if (ytMusicItems.length || ytMainItems.length) {
  writeData(YOUTUBE_PATH, {
    updatedAt: nowIso,
    musicChannel: YT_MUSIC_CHANNEL,
    mainChannel: YT_MAIN_CHANNEL,
    music: ytMusicItems,
    main: ytMainItems,
  });
}

// Build unified search index (Üstbilinç + Yazı Atlası + YouTube + Aphorisms)
const searchItems = [];
const seenLinks = new Set();

const pushSearch = (item) => {
  const key = item.source + '::' + (item.source === 'Aforizma' ? item.title : item.ytId || item.link);
  if (seenLinks.has(key) || !item.title || !item.link) return;
  seenLinks.add(key);
  searchItems.push(item);
};

if ((offline || failedSources.includes('Yazı Atlası')) && oldSource('Yazı Atlası').length) {
  oldSource('Yazı Atlası').forEach(pushSearch);
} else for (const item of atlasAllItems) {
  pushSearch({
    source: 'Yazı Atlası',
    title: item.title,
    link: item.link,
    dateTr: item.dateTr,
    category: item.category,
    summary: item.summary,
    tags: inferTags(`${item.title} ${item.category} ${item.summary} ${item.quote || ''}`),
  });
}

if ((offline || failedSources.includes('Üst Bilinç RSS')) && oldSource('Üst Bilinç').length) {
  oldSource('Üst Bilinç').forEach(pushSearch);
} else for (const item of ustbilincAll) {
  pushSearch({
    source: 'Üst Bilinç',
    title: item.title,
    link: item.link,
    dateTr: item.dateTr,
    category: normalizeBrand(item.category),
    summary: item.summary,
    tags: inferTags(`${item.title} ${item.category} ${item.summary}`),
  });
}

if ((offline || failedSources.includes('YouTube Müzik')) && oldSource('Özgür Ruh Müzik').length) {
  oldSource('Özgür Ruh Müzik').forEach(pushSearch);
} else for (const item of ytMusicAll) {
  pushSearch({
    source: 'Özgür Ruh Müzik',
    title: item.shortTitle || item.title,
    fullTitle: item.title,
    link: item.link,
    ytId: item.id,
    dateTr: item.dateTr,
    category: 'Müzik & Sesli Kayıt',
    summary: item.summary,
    tags: inferTags(`${item.title} ${item.summary}`, ['muzik']),
  });
}

if ((offline || failedSources.includes('YouTube Ana')) && oldSource('Hayat ve Düşünce').length) {
  oldSource('Hayat ve Düşünce').forEach(pushSearch);
} else for (const item of ytMainAll) {
  pushSearch({
    source: 'Hayat ve Düşünce',
    title: item.shortTitle || item.title,
    fullTitle: item.title,
    link: item.link,
    ytId: item.id,
    dateTr: item.dateTr,
    category: 'Video Anlatı',
    summary: item.summary,
    tags: inferTags(`${item.title} ${item.summary}`),
  });
}

// A rolling RSS window must not erase older article URLs.
oldSource('Üst Bilinç').forEach(pushSearch);
// Editorially selected media remain available when they leave the ten most recent videos.
for (const [article, entries] of Object.entries(media)) {
  for (const record of entries) {
    pushSearch({source:record.source,title:record.title,fullTitle:record.title,ytId:record.ytId,
      link:'https://www.youtube.com/watch?v='+record.ytId, dateTr:'',
      category:record.kind === 'music' ? 'Müzik & Sesli Kayıt' : 'Video Anlatı',
      summary:article,tags:inferTags(article+' '+record.title, record.kind === 'music' ? ['muzik'] : [])});
  }
}
for (const item of aphorismsItems.slice(0, 18)) {
  pushSearch({
    source: 'Aforizma',
    title: item.quote,
    link: item.url,
    dateTr: '',
    category: `Kaynak: ${item.article}`,
    summary: '',
    tags: inferTags(`${item.quote} ${item.article}`),
  });
}

writeData(SEARCH_INDEX_PATH, {
  updatedAt: nowIso,
  total: searchItems.length,
  items: searchItems,
});

const original = readFileSync(HTML_PATH, 'utf8');
let html = renderDirectory(original, searchItems, escapeHtml, decodeXml);

const renderRowsBlock = (list, offset, ctaLabel) => list.slice(0, 3).map((item, idx) => {
  const num = String(idx + 1 + offset).padStart(2, '0');
  const meta = [normalizeBrand(item.category), item.dateTr].filter(Boolean).join(' · ');
  return [
    '          <li>',
    `            <span class="rows__name">${num} · ${escapeHtml(item.title)}<small>${escapeHtml(meta)}</small></span>`,
    `            <span class="rows__value"><a class="link" href="${escapeHtml(item.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(ctaLabel)}</a></span>`,
    `            <p>${escapeHtml(item.summary)}</p>`,
    '          </li>',
  ].join('\n');
}).join('\n');

const replaceMarkerBlock = (doc, startMark, endMark, rendered) => {
  if (!doc.includes(startMark) || !doc.includes(endMark)) return doc;
  return doc.replace(
    new RegExp(`${startMark}[\\s\\S]*?${endMark}`),
    () => `${startMark}\n${rendered}\n          ${endMark}`,
  );
};

if (ustbilincItems.length) {
  html = replaceMarkerBlock(
    html,
    '<!-- LATEST_POSTS_START -->',
    '<!-- LATEST_POSTS_END -->',
    renderRowsBlock(ustbilincItems, 0, 'Yazıyı oku'),
  );
}

if (atlasItems.length) {
  html = replaceMarkerBlock(
    html,
    '<!-- ATLAS_POSTS_START -->',
    '<!-- ATLAS_POSTS_END -->',
    renderRowsBlock(atlasItems.map(i => ({...i,link:i.link+'&bolum=map'})), 3, 'Haritayı aç'),
  );
}

if (ytMusicItems.length) {
  const muzikRendered = ytMusicItems.slice(0, 3).map((item, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const activeAttr = idx === 0 ? ' data-active="true"' : '';
    const meta = ['Özgür Ruh Müzik', item.dateTr].filter(Boolean).join(' · ');
    return [
      `          <li${activeAttr}>`,
      `            <span class="rows__name">${num} · ${escapeHtml(item.shortTitle)}<small>${escapeHtml(meta)}</small></span>`,
      `            <span class="rows__value"><a class="link" href="${escapeHtml(item.link)}" target="_blank" rel="noopener noreferrer" data-yt="${escapeHtml(item.id)}" data-title="${escapeHtml(item.title)}">Dinle</a></span>`,
      `            <p>${escapeHtml(item.summary)}</p>`,
      '          </li>',
    ].join('\n');
  }).join('\n');

  html = replaceMarkerBlock(
    html,
    '<!-- MUZIK_POSTS_START -->',
    '<!-- MUZIK_POSTS_END -->',
    muzikRendered,
  );

  const firstMusic = ytMusicItems[0];
  html = html.replace(
    /id="muzik-play-btn" data-yt="[^"]*" data-title="[^"]*"/,
    () => `id="muzik-play-btn" data-yt="${escapeHtml(firstMusic.id)}" data-title="${escapeHtml(firstMusic.title)}"`,
  );
}

if (ytMainItems.length) {
  const latestVideo = ytMainItems[0];
  const ytLatestRendered = [
    '          <div>',
    `            <span class="yt-latest-bar__kicker">Hayat ve Düşünce · Son yayın${latestVideo.dateTr ? ` · ${escapeHtml(latestVideo.dateTr)}` : ''}</span>`,
    `            <span class="yt-latest-bar__title">${escapeHtml(latestVideo.shortTitle)}</span>`,
    '          </div>',
    `          <a class="link" href="${escapeHtml(latestVideo.link)}" target="_blank" rel="noopener noreferrer" data-yt="${escapeHtml(latestVideo.id)}" data-title="${escapeHtml(latestVideo.title)}">İzle</a>`,
  ].join('\n');

  html = replaceMarkerBlock(
    html,
    '<!-- YT_MAIN_LATEST_START -->',
    '<!-- YT_MAIN_LATEST_END -->',
    ytLatestRendered,
  );
}

if (html !== original) { changed = true; writeFileSync(HTML_PATH, html); }

if (changed && existsSync(SITEMAP_PATH)) {
  const today = nowIso.slice(0, 10);
  const sitemap = readFileSync(SITEMAP_PATH, 'utf8');
  const nextSitemap = sitemap.includes('<lastmod>')
    ? sitemap.replace(/<lastmod>[^<]*<\/lastmod>/, `<lastmod>${today}</lastmod>`)
    : sitemap.replace(/(<loc>[^<]*<\/loc>)/, `$1\n    <lastmod>${today}</lastmod>`);
  if (nextSitemap !== sitemap) writeFileSync(SITEMAP_PATH, nextSitemap);
}

console.log(
  `Synced Üst Bilinç (${ustbilincItems.length}) + Yazı Atlası (${atlasAllItems.length}) + Aforizmalar (${aphorismsItems.length}) + YT Müzik (${ytMusicAll.length}) + YT Ana (${ytMainAll.length}) + Arama Dizini (${searchItems.length})${failedSources.length ? ` | Başarısız kaynak (${failedSources.length}): ${failedSources.join(', ')}` : ' | Hata yok'}`,
);
