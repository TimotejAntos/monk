// Monk browser rules: the Chrome and Edge policies Monk needs, a check (diff) and a repair.
// LIVE root = HKLM\SOFTWARE\Policies (needs admin). TEST root = HKCU\Software\Monk\TestPolicies.
// The writer refuses the live root unless the caller passes allowLive: true.
//
// Tim loads the Monk shield by hand ("Load unpacked"), so there is no force-install by default.
// The guard closes Chrome/Edge when the shield is off (no heartbeat), so removing it does not help.
import { readTree, writeValue, deleteValue } from './reg.mjs';

export const LIVE_ROOT = 'HKLM\\SOFTWARE\\Policies';
export const TEST_ROOT = 'HKCU\\Software\\Monk\\TestPolicies';
// Free family DNS from Cloudflare: blocks adult sites and malware. No account, no cost.
export const FAMILY_DOH = 'https://family.cloudflare-dns.com/dns-query';
const CWS_UPDATE = 'https://clients2.google.com/service/update2/crx';

const D = (key, name, value) => ({ key, name, type: 'REG_DWORD', value });
const S = (key, name, value) => ({ key, name, type: 'REG_SZ', value: String(value) });
const ID_RE = /^[a-p]{32}$/;

// opts: { extensionId, dohTemplate?, forceInstall?: bool (Web Store copy only), strictExtensions?: bool, keepExtensions?: [ids] }
export function expectedPolicies(opts) {
  const id = String(opts?.extensionId || '');
  if (!ID_RE.test(id)) throw new Error('extensionId must be a 32-letter Chrome extension id');
  const keep = (opts.keepExtensions || []).filter((x) => ID_RE.test(x));
  const doh = opts.dohTemplate === undefined ? FAMILY_DOH : opts.dohTemplate;
  const out = [];
  for (const [browser, key] of [['chrome', 'Google\\Chrome'], ['edge', 'Microsoft\\Edge']]) {
    // 1. the shield (only for a Web Store copy; a hand-loaded copy cannot be force-installed)
    if (opts.forceInstall) out.push(S(`${key}\\ExtensionInstallForcelist`, '1', `${id};${CWS_UPDATE}`));
    if (opts.strictExtensions) {
      const settings = { '*': { installation_mode: 'blocked' }, [id]: { installation_mode: opts.forceInstall ? 'force_installed' : 'allowed', ...(opts.forceInstall ? { update_url: CWS_UPDATE } : {}) } };
      for (const k of keep) settings[k] = { installation_mode: 'allowed' };
      out.push(S(key, 'ExtensionSettings', JSON.stringify(settings)));
    }
    // 2. no private windows, no guest, no new profiles (they would skip the shield)
    out.push(D(key, browser === 'chrome' ? 'IncognitoModeAvailability' : 'InPrivateModeAvailability', 1));
    out.push(D(key, 'BrowserGuestModeEnabled', 0));
    out.push(D(key, 'BrowserAddPersonEnabled', 0));
    // no hidden browser left running in the background without the shield
    out.push(D(key, 'BackgroundModeEnabled', 0));
    if (browser === 'edge') out.push(D(key, 'StartupBoostEnabled', 0));
    // 3. no proxy; DNS through the free family filter, even if Windows DNS is changed
    out.push(S(key, 'ProxySettings', JSON.stringify({ ProxyMode: 'direct' })));
    if (doh) {
      out.push(S(key, 'DnsOverHttpsMode', 'secure'));
      out.push(S(key, 'DnsOverHttpsTemplates', doh));
    }
    // 4. safe search
    out.push(D(key, 'ForceGoogleSafeSearch', 1));
    out.push(D(key, 'ForceYouTubeRestrict', 1));
    if (browser === 'chrome') out.push(D(key, 'SafeSitesFilterBehavior', 1));
    else out.push(D(key, 'ForceBingSafeSearch', 2));
  }
  return out;
}

const same = (a, b) => a && a.type === b.type && String(a.value) === String(b.value);

// What is missing or changed. tree = readTree(root) output.
export function diffPolicies(tree, expected) {
  const bad = [];
  for (const p of expected) {
    const got = tree[p.key]?.[p.name];
    if (!same(got, p)) bad.push({ ...p, found: got ? got.value : null });
  }
  // extra force-install entries could install a hostile extension list; report them
  for (const key of ['Google\\Chrome\\ExtensionInstallForcelist', 'Microsoft\\Edge\\ExtensionInstallForcelist']) {
    const mine = expected.find((x) => x.key === key);
    for (const [name, v] of Object.entries(tree[key] || {})) {
      if (!mine || name !== mine.name) bad.push({ key, name, type: v.type, value: null, found: v.value, extra: true });
    }
  }
  return bad;
}

export async function checkPolicies(root, expected) {
  return diffPolicies(await readTree(root), expected);
}

// Puts every bad value back. Returns what it fixed.
export async function repairPolicies(root, expected, { allowLive = false } = {}) {
  if (root.toUpperCase().startsWith('HKLM') && !allowLive) throw new Error('Refused: live policies need allowLive');
  const bad = await checkPolicies(root, expected);
  for (const b of bad) {
    if (b.extra) await deleteValue(`${root}\\${b.key}`, b.name);
    else await writeValue(`${root}\\${b.key}`, b.name, b.type, b.value);
  }
  return bad;
}
