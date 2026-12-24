// 资讯快报：拉取 RSS / Atom 订阅源，解析、分类、去重后写入 news_items
const db = require('./db');

const NEWS_CATEGORIES = ['news', 'industry', 'event'];
const MAX_ITEMS_PER_FEED = 25;
const MAX_FEED_BYTES = 6 * 1024 * 1024;
const MAX_AGE_DAYS = 60;
const FETCH_TIMEOUT = 15000;
const REFRESH_INTERVAL_MS = 30 * 60 * 1000;

// 活动资讯：标题同时出现「活动类型词 + 报名/举办等动作词」，减少产品发布稿误判
const EVENT_TOPIC_RE = /(大会|峰会|论坛|沙龙|活动|大赛|挑战赛|黑客松|hackathon|meetup|开发者日|开放日|训练营|公开课|分享会|讲座|工作坊|workshop|直播课|研讨会|嘉年华|展会|展览会|路演)/i;
const EVENT_STRONG_RE = /(报名开启|报名中|活动预告|招募令|开始报名|限时报名|活动报名)/i;
const EVENT_NOTICE_RE = /(报名开启|报名通道|报名链接|扫码报名|报名方式|开放报名|报名中|活动时间|活动地点|活动预告|免费报名|招募令|征文)/i;
const EVENT_CUE_RE = /(报名|开启|启动|举办|举行|召开|开幕|预告|议程|日程|招募|来袭|邀请|参会|门票|直播|规划|巡回|开放|线上|线下)/i;
const EVENT_LAUNCH_RE = /(发布会.*(报名|预告|直播|召开|举行|举办|议程|邀请|线上|线下)|(报名|预告|直播|召开|举行|举办|议程|邀请|线上|线下).*发布会)/i;
function isEventTitle(t) {
  return EVENT_STRONG_RE.test(t) || (EVENT_TOPIC_RE.test(t) && EVENT_CUE_RE.test(t)) || EVENT_LAUNCH_RE.test(t);
}
// 行业关键词：普通资讯源命中后归入「行业快报」
const INDUSTRY_RE = /(报告|白皮书|研报|研究|洞察|趋势|市场|融资|财报|营收|估值|调研|榜单|份额|规模|预测|政策|监管|标准|指数|行业|投融资|IPO|上市|并购|渗透率|出货量)/i;

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

// 去 CDATA、去 HTML 标签、解实体，得到纯文本
function cleanText(s) {
  let t = String(s || '');
  t = t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  t = decodeEntities(t);
  t = t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
  t = decodeEntities(t);
  return t.replace(/\s+/g, ' ').trim();
}

const pad = n => String(n).padStart(2, '0');
function fmtLocal(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// 仅按标题做关键词归类，避免正文摘要里顺带出现的「发布会/活动」造成误判
function classifyCategory(title, defaultCat, summary) {
  const t = String(title || '');
  const sm = String(summary || '');
  if (isEventTitle(t) || EVENT_NOTICE_RE.test(sm) || defaultCat === 'event') return 'event';
  if (defaultCat === 'industry' || INDUSTRY_RE.test(t)) return 'industry';
  return 'news';
}

function pickTag(block, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(re);
  return m ? m[1] : '';
}

function cleanLink(raw) {
  let t = String(raw || '').trim();
  t = t.replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '').trim();
  t = decodeEntities(t).trim();
  return t;
}

// 解析 RSS 2.0 / Atom，返回 { title, items }
function parseFeed(xml, baseUrl) {
  const text = String(xml || '');
  const feedTitle = cleanText((text.match(/<(?:channel|feed)(?:\s[^>]*)?>[\s\S]*?<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i) || [])[1] || '').slice(0, 60);

  let blocks = [...text.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].map(m => m[1]);
  if (!blocks.length) {
    blocks = [...text.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi)].map(m => m[1]);
  }

  const cutoff = Date.now() - MAX_AGE_DAYS * 86400000;
  const items = [];
  for (const b of blocks) {
    if (items.length >= MAX_ITEMS_PER_FEED) break;
    const title = cleanText(pickTag(b, 'title')).slice(0, 200);
    if (!title) continue;

    let link = cleanLink(pickTag(b, 'link'));
    if (!link) {
      const m = b.match(/<link[^>]+href\s*=\s*["']([^"']+)["']/i);
      if (m) link = cleanLink(m[1]);
    }
    if (!link) continue;
    let url;
    try { url = new URL(link, baseUrl).href; } catch { continue; }
    if (!/^https?:\/\//i.test(url)) continue;

    let summary = '';
    for (const tag of ['description', 'summary', 'content:encoded', 'content']) {
      summary = cleanText(pickTag(b, tag));
      summary = summary.replace(/(查看全文|点击查看原文|阅读原文|查看原文)\s*[>»]?\s*$/g, '').trim();
      if (summary && !/^(查看全文|点击查看原文|阅读原文|查看原文)$/.test(summary)) break;
      summary = '';
    }
    if (summary.length > 220) summary = summary.slice(0, 220).trim() + '…';

    const dateRaw = cleanText(
      pickTag(b, 'pubDate') || pickTag(b, 'published') || pickTag(b, 'updated') || pickTag(b, 'dc:date')
    );
    let d = dateRaw ? new Date(dateRaw) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    // 个别中文源把北京时间标成 GMT，解析后落到未来；超过当前 30 分钟则按本地时差回退
    if (d.getTime() > Date.now() + 30 * 60000) {
      const shifted = new Date(d.getTime() + new Date().getTimezoneOffset() * 60000);
      d = shifted.getTime() <= Date.now() + 30 * 60000 ? shifted : new Date();
    }
    if (d.getTime() < cutoff) continue;

    items.push({
      title,
      url,
      summary,
      published_at: fmtLocal(d)
    });
  }
  return { title: feedTitle, items };
}

async function fetchFeedText(url) {
  const res = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT),
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      'Accept': 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*'
    }
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const ct = res.headers.get('content-type') || '';
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_FEED_BYTES) throw new Error('响应内容过大，已跳过');
  let charset = (ct.match(/charset=["']?([\w-]+)/i) || [])[1] || '';
  if (!charset) {
    const head = buf.slice(0, 600).toString('latin1');
    charset = (head.match(/encoding=["']([\w-]+)["']/i) || [])[1] || 'utf-8';
  }
  try {
    return new TextDecoder(charset.toLowerCase()).decode(buf);
  } catch {
    return buf.toString('utf8');
  }
}

const inFlight = new Map();

// 活动行搜索页：HTML 解析活动卡片（标题、时间、城市、主办方），作为 AI 活动来源
function isHdxSearch(url) {
  try {
    const u = new URL(url);
    return /(^|\.)huodongxing\.com$/i.test(u.hostname) && u.pathname.startsWith('/search');
  } catch { return false; }
}

const pad2 = n => String(n).padStart(2, '0');

function pickEventYear(month, day) {
  const now = new Date();
  const candidates = [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1];
  let best = null;
  for (const y of candidates) {
    const d = new Date(y, month - 1, day, 12, 0, 0);
    if (d.getMonth() !== month - 1 || d.getDate() !== day) continue; // 处理 2 月 29 日之类
    const diff = Math.abs(d.getTime() - now.getTime());
    if (!best || diff < best.diff) best = { y, diff };
  }
  return best ? best.y : now.getFullYear();
}

function parseHdxEvents(html, baseUrl) {
  const blocks = String(html || '').split('search-tab-content-item-mesh').slice(1);
  const now = new Date();
  const minTime = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const maxTime = now.getTime() + 180 * 86400000;
  const items = [];
  const seen = new Set();

  for (const b of blocks) {
    const tm = b.match(/class="item-title"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!tm) continue;
    const title = cleanText(tm[2]).slice(0, 200);
    if (!title) continue;

    let url;
    try { url = new URL(tm[1], baseUrl); } catch { continue; }
    if (!/^https?:\/\//i.test(url.href)) continue;
    url.search = '';
    url.hash = '';
    const link = url.href.replace(/\/+$/, '');
    if (seen.has(link)) continue;

    const dm = b.match(/class="date-pp">\s*(\d{1,2})月(\d{1,2})日\s*<span>\s*(\d{1,2}:\d{2})?/);
    if (!dm) continue;
    const month = Number(dm[1]);
    const day = Number(dm[2]);
    const timeStr = dm[3] || '09:00';
    const [hh, mm] = timeStr.split(':').map(Number);
    const year = pickEventYear(month, day);
    const d = new Date(year, month - 1, day, hh || 0, mm || 0, 0);
    if (isNaN(d.getTime())) continue;
    if (d.getTime() < minTime || d.getTime() > maxTime) continue; // 只要今天起 180 天内的活动

    const city = decodeEntities((b.match(/class="item-dress-pp">([\s\S]*?)<\/p>/) || [])[1] || '').replace(/\s+/g, ' ').trim();
    const org = decodeEntities((b.match(/class="user-name"[^>]*>([\s\S]*?)<\/p>/) || [])[1] || '').replace(/\s+/g, ' ').trim();

    const dateText = `${year}-${pad2(month)}-${pad2(day)} ${pad2(hh || 0)}:${pad2(mm || 0)}`;
    const parts = [`活动时间：${dateText}`];
    if (city) parts.push(`地点：${city}`);
    if (org) parts.push(`主办方：${org}`);

    seen.add(link);
    items.push({
      title,
      url: link,
      summary: parts.join(' ｜ '),
      published_at: fmtLocal(d)
    });
  }
  return { title: '活动行 · AI 活动', items };
}

async function fetchSource(source) {
  try {
    let feedTitle = '';
    let items;
    if (isHdxSearch(source.url)) {
      const html = await fetchFeedText(source.url);
      const parsed = parseHdxEvents(html, source.url);
      feedTitle = parsed.title;
      items = parsed.items;
      if (!items.length) throw new Error('未解析到近期活动（页面可能改版或暂无结果）');
    } else {
      const xml = await fetchFeedText(source.url);
      if (!/<(rss|feed|rdf:RDF|item|entry)[\s>]/i.test(xml.slice(0, 4000))) {
        throw new Error('返回内容不是 RSS/Atom（可能需要登录或站点已改版）');
      }
      const parsed = parseFeed(xml, source.url);
      feedTitle = parsed.title;
      items = parsed.items;
      if (!items.length) throw new Error(`未解析到 ${MAX_AGE_DAYS} 天内的新条目`);
    }

    const find = db.prepare('SELECT id FROM news_items WHERE url = ?');
    const upd = db.prepare('UPDATE news_items SET source_id = ?, source = ?, title = ?, summary = ?, published_at = ?, category = ? WHERE id = ?');
    const ins = db.prepare('INSERT INTO news_items (source_id, source, category, title, url, summary, published_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    let added = 0, updated = 0;
    for (const it of items) {
      const cat = classifyCategory(it.title, source.category, it.summary);
      const row = find.get(it.url);
      if (row) {
        upd.run(source.id, source.name, it.title, it.summary, it.published_at, cat, row.id);
        updated++;
      } else {
        ins.run(source.id, source.name, cat, it.title, it.url, it.summary, it.published_at);
        added++;
      }
    }
    db.prepare("UPDATE news_sources SET last_fetch_at = datetime('now','localtime'), last_status = 'ok', last_error = '', last_count = ? WHERE id = ?")
      .run(items.length, source.id);
    return {
      id: source.id, name: source.name, status: 'ok', added, updated,
      count: items.length, feedTitle, error: ''
    };
  } catch (e) {
    const msg = String(e && e.name === 'TimeoutError' ? '请求超时' : (e.message || e)).slice(0, 180);
    db.prepare("UPDATE news_sources SET last_fetch_at = datetime('now','localtime'), last_status = 'error', last_error = ?, last_count = 0 WHERE id = ?")
      .run(msg, source.id);
    return {
      id: source.id, name: source.name, status: 'error', added: 0, updated: 0,
      count: 0, feedTitle: '', error: msg
    };
  }
}

function fetchSourceSafe(source) {
  if (inFlight.has(source.id)) return inFlight.get(source.id);
  const p = fetchSource(source).finally(() => inFlight.delete(source.id));
  inFlight.set(source.id, p);
  return p;
}

async function refreshSources(sourceId) {
  const list = sourceId
    ? db.prepare('SELECT * FROM news_sources WHERE id = ?').all(Number(sourceId))
    : db.prepare('SELECT * FROM news_sources WHERE enabled = 1 ORDER BY sort, id').all();
  const results = await Promise.all(list.map(fetchSourceSafe));
  const added = results.reduce((a, r) => a + r.added, 0);
  const updated = results.reduce((a, r) => a + r.updated, 0);
  const failed = results.filter(r => r.status === 'error').length;
  return { results, total: results.length, added, updated, failed };
}

let started = false;
function startNewsScheduler() {
  if (started) return;
  started = true;
  const tick = () => {
    try {
      const has = db.prepare('SELECT COUNT(*) AS c FROM news_sources WHERE enabled = 1').get().c;
      if (has) {
        refreshSources().then(r => {
          if (r.added) console.log(`资讯自动更新：新增 ${r.added} 条`);
        }).catch(() => { /* 自动刷新失败静默，状态记在源上 */ });
      }
    } catch { /* 忽略 */ }
  };
  try {
    const stale = db.prepare(
      "SELECT COUNT(*) AS c FROM news_sources WHERE enabled = 1 AND (last_fetch_at IS NULL OR last_fetch_at < datetime('now','localtime','-10 minutes'))"
    ).get().c;
    if (stale) setTimeout(tick, 1200).unref();
  } catch { /* 忽略 */ }
  const timer = setInterval(tick, REFRESH_INTERVAL_MS);
  if (timer.unref) timer.unref();
}

module.exports = {
  NEWS_CATEGORIES,
  fmtLocal,
  classifyCategory,
  parseFeed,
  parseHdxEvents,
  refreshSources,
  fetchSourceSafe,
  startNewsScheduler
};
