import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const FEED_URL = 'https://www.ustbilinc.com/blog-feed.xml';
const ATLAS_URL = 'https://yazi-atlasi.ozgurkok.chatgpt.site/';
const DATA_PATH = join(ROOT, 'assets/data/latest.json');
const APHORISMS_PATH = join(ROOT, 'assets/data/aphorisms.json');
const HTML_PATH = join(ROOT, 'index.html');

const MONTHS_TR = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];

const MONTHS_TR_MAP = Object.fromEntries(
  MONTHS_TR.map((m, i) => [m.toLocaleLowerCase('tr-TR'), i]),
);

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
  return `${(lastSpace > 60 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:!?-]+$/, '')}…`;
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
  } catch {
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
  const res = await fetch(FEED_URL, { headers: { 'User-Agent': 'ustbilinc-portal-sync/1.1' } });
  if (!res.ok) throw new Error(`Üstbilinç RSS fetch failed: ${res.status}`);
  const xml = await res.text();
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 4).map((m) => {
    const body = m[1];
    const tag = (name) => {
      const match = body.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`));
      return match ? decodeXml(match[1]) : '';
    };
    const title = tag('title');
    const link = tag('link');
    const category = tag('category') || 'Üstbilinç';
    const pubDate = tag('pubDate');
    const dateTr = formatDateTr(pubDate);
    const summary = clipSummary(tag('description'), 118);
    return { title, link, category, pubDate, dateTr, summary };
  }).filter((item) => item.title && item.link);
  if (!items.length) throw new Error('No Üstbilinç RSS items parsed');
  return items;
}

async function fetchYaziAtlasi() {
  const res = await fetch(ATLAS_URL, { headers: { 'User-Agent': 'ustbilinc-portal-sync/1.1' } });
  if (!res.ok) throw new Error(`Yazı Atlası fetch failed: ${res.status}`);
  const html = await res.text();
  const catMatch = html.match(/<script id="atlasCatalog" type="application\/json">([\s\S]*?)<\/script>/);
  if (!catMatch) throw new Error('atlasCatalog JSON not found');
  const catalog = JSON.parse(catMatch[1]);

  const sorted = Object.entries(catalog)
    .map(([slug, entry], idx) => ({
      slug,
      entry,
      idx,
      ts: parseDateTr(entry.date),
    }))
    .filter((x) => x.entry?.title)
    .sort((a, b) => (b.ts - a.ts) || (a.idx - b.idx));

  const atlasItems = sorted.slice(0, 4).map(({ slug, entry }) => ({
    slug,
    title: entry.title,
    link: `${ATLAS_URL}?yazi=${encodeURIComponent(slug)}`,
    category: entry.type || 'Yazı Atlası',
    dateTr: entry.date || '',
    summary: clipSummary(entry.summary || entry.subtitle || '', 118),
    quote: entry.quote || '',
  }));

  if (!atlasItems.length) throw new Error('No Yazı Atlası articles parsed');

  const aphorisms = [];
  const seenQuotes = new Set();
  const addQuote = (quote, entry, slug) => {
    const clean = String(quote || '').replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 12 || seenQuotes.has(clean)) return;
    seenQuotes.add(clean);
    aphorisms.push({
      quote: clean,
      article: entry.title,
      slug,
      url: `${ATLAS_URL}?yazi=${encodeURIComponent(slug)}&bolum=aphorisms`,
    });
  };

  // Load reader view of newest entry to extract embedded "aphorisms" arrays across articles
  try {
    const newestSlug = sorted[0].slug;
    const readerRes = await fetch(
      `${ATLAS_URL}?yazi=${encodeURIComponent(newestSlug)}&bolum=aphorisms`,
      { headers: { 'User-Agent': 'ustbilinc-portal-sync/1.1' } },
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

  // Fallback/supplement with catalog quotes so aphorism pool stays populated
  if (aphorisms.length < 8) {
    for (const { slug, entry } of sorted) {
      addQuote(entry.quote, entry, slug);
      if (aphorisms.length >= 24) break;
    }
  }

  return { atlasItems, aphorisms };
}

const prevLatest = readJsonSafe(DATA_PATH);
const prevAphorisms = readJsonSafe(APHORISMS_PATH);

let ustbilincItems = prevLatest?.items || [];
let atlasItems = prevLatest?.atlasItems || [];
let aphorismsItems = prevAphorisms?.items || [];

let ustbilincOk = false;
let atlasOk = false;

try {
  ustbilincItems = await fetchUstbilinc();
  ustbilincOk = true;
} catch (err) {
  console.warn(err.message);
}

try {
  const atlas = await fetchYaziAtlasi();
  atlasItems = atlas.atlasItems;
  if (atlas.aphorisms.length) aphorismsItems = atlas.aphorisms;
  atlasOk = true;
} catch (err) {
  console.warn(err.message);
}

if (!ustbilincOk && !atlasOk) {
  throw new Error('Both Üstbilinç and Yazı Atlası sync failed');
}

const nowIso = new Date().toISOString();
mkdirSync(dirname(DATA_PATH), { recursive: true });

writeFileSync(DATA_PATH, `${JSON.stringify({
  updatedAt: nowIso,
  source: FEED_URL,
  atlasSource: ATLAS_URL,
  items: ustbilincItems,
  atlasItems,
}, null, 2)}\n`);

if (aphorismsItems.length) {
  writeFileSync(APHORISMS_PATH, `${JSON.stringify({
    updatedAt: nowIso,
    source: ATLAS_URL,
    items: aphorismsItems,
  }, null, 2)}\n`);
}

let html = readFileSync(HTML_PATH, 'utf8');

const renderRowsBlock = (list, offset, ctaLabel) => list.slice(0, 3).map((item, idx) => {
  const num = String(idx + 1 + offset).padStart(2, '0');
  const meta = [item.category, item.dateTr].filter(Boolean).join(' · ');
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
    `${startMark}\n${rendered}\n          ${endMark}`,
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
    renderRowsBlock(atlasItems, 3, "Atlas'ta oku"),
  );
}

writeFileSync(HTML_PATH, html);

console.log(
  `Synced Üstbilinç (${ustbilincItems.length}) + Yazı Atlası (${atlasItems.length}) + Aforizmalar (${aphorismsItems.length})`,
);
