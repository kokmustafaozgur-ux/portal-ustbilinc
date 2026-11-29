import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const FEED_URL = 'https://www.ustbilinc.com/blog-feed.xml';
const DATA_PATH = join(ROOT, 'assets/data/latest.json');
const HTML_PATH = join(ROOT, 'index.html');

const MONTHS_TR = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];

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

const clipSummary = (text, max = 122) => {
  if (!text || text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 60 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:!?-]+$/, '')}…`;
};

const escapeHtml = (s = '') => s
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const res = await fetch(FEED_URL, { headers: { 'User-Agent': 'ustbilinc-portal-sync/1.0' } });
if (!res.ok) throw new Error(`Feed fetch failed: ${res.status}`);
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
  const summary = clipSummary(tag('description'));
  return { title, link, category, pubDate, dateTr, summary };
}).filter((item) => item.title && item.link);

if (!items.length) throw new Error('No RSS items parsed');

mkdirSync(dirname(DATA_PATH), { recursive: true });
const payload = { updatedAt: new Date().toISOString(), source: FEED_URL, items };
writeFileSync(DATA_PATH, `${JSON.stringify(payload, null, 2)}\n`);

const html = readFileSync(HTML_PATH, 'utf8');
const startMark = '<!-- LATEST_POSTS_START -->';
const endMark = '<!-- LATEST_POSTS_END -->';
if (html.includes(startMark) && html.includes(endMark)) {
  const rendered = items.slice(0, 3).map((item, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const meta = [item.category, item.dateTr].filter(Boolean).join(' · ');
    return [
      '          <li>',
      `            <span class="rows__name">${num} · ${escapeHtml(item.title)}<small>${escapeHtml(meta)}</small></span>`,
      `            <span class="rows__value"><a class="link" href="${escapeHtml(item.link)}" target="_blank" rel="noopener noreferrer">Yazıyı oku</a></span>`,
      `            <p>${escapeHtml(item.summary)}</p>`,
      '          </li>',
    ].join('\n');
  }).join('\n');

  const updatedHtml = html.replace(
    new RegExp(`${startMark}[\\s\\S]*?${endMark}`),
    `${startMark}\n${rendered}\n          ${endMark}`,
  );
  writeFileSync(HTML_PATH, updatedHtml);
}

console.log(`Synced ${items.length} posts -> assets/data/latest.json (${items.map((x) => x.title).join(', ')})`);
