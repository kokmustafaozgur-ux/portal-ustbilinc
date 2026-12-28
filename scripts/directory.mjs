// Only pair an Atlas article with a Wix URL supplied by its feed or an existing editorial link.
const titleKey = s => s.normalize('NFC').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();
const wix = url => /^https:\/\/(?:www\.)?ustbilinc\.com\/post\/[^\s"<>]+$/.test(url);
export function renderDirectory(html, pool, escape, decode) {
  const block = /<ul id="yayin-dizini-list">([\s\S]*?)<\/ul>/;
  const current = html.match(block)?.[1];
  if (!current) throw new Error('Yayın dizini bulunamadı');
  const bySlug = new Map(), articles = new Map();
  for (const [,row] of current.matchAll(/<li>([\s\S]*?)<\/li>/g)) {
    const href = label => decode(row.match(new RegExp('<a href="([^"]+)">'+label+'</a>'))?.[1] || '');
    const slug = href('Atlas') && new URL(href('Atlas')).searchParams.get('yazi');
    const read = href('Yazıyı oku');
    if (slug && wix(read)) bySlug.set(slug, read);
    if (wix(read)) articles.set(titleKey(decode(row.match(/<strong>(.*?)<\/strong>/)[1])), read);
  }
  for (const item of pool) if (item.source === 'Üst Bilinç' && wix(item.link)) articles.set(titleKey(item.title),item.link);
  const rows = [], used = new Set();
  const link = (url,label) => '<a href="'+escape(url)+'">'+label+'</a>';
  const add = (title,links) => rows.push('<li><strong>'+escape(title)+'</strong><span>'+links+'</span></li>');
  for (const item of pool.filter(x => x.source === 'Yazı Atlası')) {
    const url = new URL(item.link);
    const read = bySlug.get(url.searchParams.get('yazi')) || articles.get(titleKey(item.title));
    if (read) used.add(read);
    url.searchParams.set('bolum','map');
    add(item.title,(read ? link(read,'Yazıyı oku') : '') + link(item.link,'Atlas') + link(url.href,'Harita'));
  }
  for (const item of pool.filter(x => x.source === 'Üst Bilinç')) {
    if (!used.has(item.link) && wix(item.link)) add(item.title,link(item.link,'Yazıyı oku'));
  }
  if (!rows.length) throw new Error('Boş yayın dizini');
  return html.replace(block, () => '<ul id="yayin-dizini-list">'+rows.join('\n')+'</ul>')
    .replace(/(<details id="yayin-dizini">[\s\S]*?<\/details>)/, section =>
      section.replace(/\b\d+ yazı/g, rows.length+' yazı'));
}
