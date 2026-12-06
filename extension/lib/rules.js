// Monk extension rules: pure functions, no chrome.* calls, so Node tests can run them.
// Three kinds of rules:
//   1. Porn shield: a static domain list (rules/porn_seed.json, priority 1) plus a page-text check (scorePorn).
//   2. Focus lock: the sites (whole sites or parts like youtube.com/shorts) and topics Tim picked,
//      only while a lock runs (priority 3, wins over everything). On YouTube, topics are checked per video.
//   3. Allow list: sites the partner approved after a false block (priority 2, beats the porn list, not a focus lock).

export const PRIORITY = { porn: 1, allow: 2, focus: 3 };
export const FOCUS_ID_BASE = 1000;
export const ALLOW_ID_BASE = 5000;
export const MAX_DYNAMIC = 3000;
export const BLOCKED_PAGE = '/blocked.html';

const DOMAIN_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;

// "https://www.YouTube.com/watch?v=1" -> "youtube.com". Returns '' when it is not a domain.
export function normalizeDomain(input) {
  let s = String(input || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.split(/[/?#]/)[0].split('@').pop().split(':')[0].replace(/\.$/, '');
  if (s.startsWith('www.')) s = s.slice(4);
  return DOMAIN_RE.test(s) ? s : '';
}

// A site in a focus lock: a whole site ("youtube.com") or one part of it ("youtube.com/shorts").
// "https://www.YouTube.com/Shorts/?x=1" -> { domain: 'youtube.com', path: '/shorts' }. Returns null when it is not a site.
const PATH_RE = /^(\/[a-z0-9._~%+@!$&'()*,;=:-]+)*$/;
export function parseSite(input) {
  let s = String(input || '').trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[?#]/)[0];
  const slash = s.indexOf('/');
  const domain = normalizeDomain(slash === -1 ? s : s.slice(0, slash));
  if (!domain) return null;
  const path = slash === -1 ? '' : s.slice(slash).replace(/\/+/g, '/').replace(/\/$/, '');
  if (path.length > 100 || !PATH_RE.test(path)) return null;
  return { domain, path };
}
export const siteKey = (site) => (site ? site.domain + site.path : '');

// The lock's sites, cleaned, no doubles.
export function lockSites(lock) {
  const seen = new Map();
  for (const x of lock?.sites || []) { const s = parseSite(x); if (s) seen.set(siteKey(s), s); }
  return [...seen.values()];
}

// true when the address is on the site (and in its part, when the site has one)
export function urlOnSite(url, site) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (!hostMatches(u.hostname, site.domain)) return false;
  if (!site.path) return true;
  const p = u.pathname.toLowerCase();
  return p === site.path || p.startsWith(site.path + '/');
}

// true when host is the domain or one of its subdomains
export function hostMatches(host, domain) {
  const h = String(host || '').toLowerCase().replace(/\.$/, '');
  return h === domain || h.endsWith('.' + domain);
}

export function isLockActive(lock, now) {
  return !!(lock && lock.endsAt > now);
}

// Dynamic rules for one state. Focus rules only while the lock runs.
export function buildDynamicRules(state, now) {
  const rules = [];
  const allow = [...new Set((state?.allow || []).map(normalizeDomain).filter(Boolean))];
  allow.forEach((domain, i) => {
    rules.push({
      id: ALLOW_ID_BASE + i,
      priority: PRIORITY.allow,
      action: { type: 'allow' },
      condition: { requestDomains: [domain], resourceTypes: ['main_frame', 'sub_frame'] },
    });
  });
  const lock = state?.lock;
  if (isLockActive(lock, now)) {
    lockSites(lock).forEach((site, i) => {
      // Whole site: the domain and its subdomains. Part of a site: "||youtube.com/shorts^" (the part and below it).
      const where = site.path ? { urlFilter: `||${site.domain}${site.path}^` } : { requestDomains: [site.domain] };
      rules.push({
        id: FOCUS_ID_BASE + i * 2,
        priority: PRIORITY.focus,
        action: { type: 'redirect', redirect: { extensionPath: `${BLOCKED_PAGE}?why=focus&d=${encodeURIComponent(siteKey(site))}` } },
        condition: { ...where, resourceTypes: ['main_frame'] },
      });
      rules.push({
        id: FOCUS_ID_BASE + i * 2 + 1,
        priority: PRIORITY.focus,
        action: { type: 'block' },
        condition: { ...where, resourceTypes: ['sub_frame'] },
      });
    });
  }
  if (rules.length > MAX_DYNAMIC) throw new Error(`Too many rules: ${rules.length}`);
  return rules;
}

// Static rules from the seed domain list (used by scripts/build-ext.mjs).
export function buildSeedRules(domains) {
  const list = [...new Set(domains.map(normalizeDomain).filter(Boolean))].sort();
  const rules = [];
  // Chrome allows many domains in one rule. 500 per rule keeps each rule small.
  for (let i = 0; i < list.length; i += 500) {
    const chunk = list.slice(i, i + 500);
    rules.push({
      id: rules.length + 1,
      priority: PRIORITY.porn,
      action: { type: 'redirect', redirect: { extensionPath: `${BLOCKED_PAGE}?why=porn` } },
      condition: { requestDomains: chunk, resourceTypes: ['main_frame'] },
    });
    rules.push({
      id: rules.length + 1,
      priority: PRIORITY.porn,
      action: { type: 'block' },
      condition: { requestDomains: chunk, resourceTypes: ['sub_frame', 'image', 'media', 'script', 'xmlhttprequest', 'other'] },
    });
  }
  return rules;
}

// ---------- page-text check (porn sites that are not on any list) ----------
// Strong words count a lot, weak words count a little. Words in the address or the title count 3x.
// English + Slovak/Czech. A page is blocked at PORN_THRESHOLD or more.
export const PORN_THRESHOLD = 12;
const STRONG = [
  'porn', 'porno', 'pornhub', 'xxx', 'xvideos', 'xhamster', 'hentai', 'nsfw', 'camgirl', 'camgirls', 'sexcam', 'livecam',
  'blowjob', 'milf', 'onlyfans leak', 'nudes', 'sex video', 'sex videos', 'free sex', 'adult video', 'adult videos',
  'pornografia', 'pornografie', 'sexvideo', 'sex videá', 'erotické videá', 'nahé ženy', 'nahe zeny', 'sex zadarmo', 'erotika',
];
const WEAK = ['nude', 'naked', 'sexy', 'hot girls', 'erotic', 'escort', 'strip', 'fetish', '18+', 'adult', 'nahá', 'nahé', 'sex'];
// Pages that talk ABOUT the subject (news, health, recovery) are not porn. These pull the score down.
const SAFE = ['addiction', 'recovery', 'study', 'research', 'education', 'health', 'news', 'wikipedia', 'závislosť', 'zdravie', 'výskum', 'nofap', 'reboot'];

function countWord(text, word) {
  if (!text) return 0;
  const esc = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${esc}(?=$|[^\\p{L}\\p{N}])`, 'giu');
  let n = 0;
  while (re.exec(text)) { n += 1; if (n > 20) break; }
  return n;
}

// page = { url, title, description, text }. Returns { score, block, hits }.
export function scorePorn(page) {
  const head = `${decodeSafe(page?.url)} ${page?.title || ''} ${page?.description || ''}`.toLowerCase();
  const body = String(page?.text || '').slice(0, 6000).toLowerCase();
  let score = 0;
  const hits = [];
  for (const w of STRONG) {
    const n = countWord(head, w) * 3 + Math.min(countWord(body, w), 5);
    if (n) { score += n * 3; hits.push(w); }
  }
  for (const w of WEAK) {
    const n = countWord(head, w) * 3 + Math.min(countWord(body, w), 5);
    if (n) { score += n; hits.push(w); }
  }
  for (const w of SAFE) if (countWord(head, w) || countWord(body, w) >= 2) score -= 6;
  // The RTA label is the tag adult sites put in their own pages. It alone is enough.
  if (head.includes('rta-5042-1996-1400-1577-rta')) { score += 100; hits.push('RTA label'); }
  return { score, block: score >= PORN_THRESHOLD, hits };
}

// YouTube is checked per video, so the rest of YouTube stays open.
export const isYouTube = (host) => ['youtube.com', 'youtube-nocookie.com'].some((d) => hostMatches(host, d));

// Focus topics: block a page that is clearly about a topic Tim picked ("football").
// Most sites: clearly = in the address or title, or 4+ times in the text.
// YouTube: only the playing video counts (address, title, channel, tags, category; 2+ times in its description).
// The page text is not used there, because the list of other videos is full of words from other topics.
// A topic can also be a YouTube category: "entertainment", "sports", "gaming", "music", "comedy".
export function matchTopic(page, topics) {
  let host = '';
  try { host = new URL(page?.url).hostname; } catch { /* no address */ }
  const yt = isYouTube(host) ? page?.youtube || null : null;
  const head = [decodeSafe(page?.url), page?.title || '', yt?.title, yt?.channel, (yt?.keywords || []).join(' | ')]
    .filter(Boolean).join(' ').toLowerCase();
  const category = String(yt?.category || '').toLowerCase();
  const body = isYouTube(host) ? String(yt?.description || '').slice(0, 3000).toLowerCase() : String(page?.text || '').slice(0, 6000).toLowerCase();
  const need = isYouTube(host) ? 2 : 4;
  for (const raw of topics || []) {
    const t = String(raw || '').trim().toLowerCase();
    if (t.length < 3) continue;
    if (category && category.includes(t)) return t;
    if (countWord(head, t) || countWord(body, t) >= need) return t;
  }
  return null;
}

// What to do with a page. state = the verified state from the guard.
// Returns null (let it be) or { why: 'porn' | 'focus', detail }.
export function decidePage(page, state, now) {
  let host = '';
  try { host = new URL(page.url).hostname; } catch { return null; }
  if (!/^https?:$/.test(new URL(page.url).protocol)) return null;
  const allowed = (state?.allow || []).some((d) => hostMatches(host, normalizeDomain(d)));
  const lock = state?.lock;
  if (isLockActive(lock, now)) {
    const site = lockSites(lock).find((x) => urlOnSite(page.url, x));
    if (site) return { why: 'focus', detail: siteKey(site) };
    const topic = matchTopic(page, lock.topics);
    if (topic) return { why: 'focus', detail: topic };
  }
  if (!allowed && scorePorn(page).block) return { why: 'porn', detail: host };
  return null;
}

export function blockedUrl(why, detail) {
  return `${BLOCKED_PAGE}?why=${encodeURIComponent(why)}&d=${encodeURIComponent(detail || '')}`;
}

function decodeSafe(u) {
  try { return decodeURIComponent(String(u || '')); } catch { return String(u || ''); }
}
