// Browser rules writer. Unit checks, then a real write/read/repair on the TEST key only:
// HKCU\Software\Monk\TestPolicies\run-<random>. The test deletes the key at the end. It never touches HKLM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { expectedPolicies, diffPolicies, checkPolicies, repairPolicies, TEST_ROOT, LIVE_ROOT, FAMILY_DOH } from '../guard/policy.mjs';
import { readTree, writeValue, deleteTree } from '../guard/reg.mjs';

const EXT = 'abcdefghijklmnopabcdefghijklmnop';
const OTHER = 'ponmlkjihgfedcbaponmlkjihgfedcba';

test('expected set covers both browsers, uses the free family DNS, refuses a bad id', () => {
  const p = expectedPolicies({ extensionId: EXT });
  const names = (k) => p.filter((x) => x.key.startsWith(k)).map((x) => x.name);
  for (const k of ['Google\\Chrome', 'Microsoft\\Edge']) {
    assert.ok(names(k).includes('BrowserGuestModeEnabled'), k);
    assert.ok(names(k).includes('BrowserAddPersonEnabled'), k);
    assert.ok(names(k).includes('ForceGoogleSafeSearch'), k);
    assert.equal(p.find((x) => x.key === k && x.name === 'DnsOverHttpsTemplates').value, FAMILY_DOH, k);
    assert.equal(p.find((x) => x.key === k && x.name === 'DnsOverHttpsMode').value, 'secure', k);
    assert.ok(!names(k).includes('1'), `${k}: no force-install for a hand-loaded shield`);
  }
  assert.ok(names('Google\\Chrome').includes('IncognitoModeAvailability'));
  assert.ok(names('Microsoft\\Edge').includes('InPrivateModeAvailability'));
  assert.throws(() => expectedPolicies({ extensionId: 'nope' }));
  assert.equal(expectedPolicies({ extensionId: EXT, dohTemplate: '' }).some((x) => x.name === 'DnsOverHttpsMode'), false, 'DNS rule can be turned off');
  assert.ok(expectedPolicies({ extensionId: EXT, forceInstall: true }).some((x) => x.name === '1'), 'Web Store copy can be forced');
});

test('strict mode keeps only Monk and the extensions Tim keeps', () => {
  const p = expectedPolicies({ extensionId: EXT, strictExtensions: true, keepExtensions: [OTHER, 'bad'] });
  const s = JSON.parse(p.find((x) => x.key === 'Google\\Chrome' && x.name === 'ExtensionSettings').value);
  assert.equal(s['*'].installation_mode, 'blocked');
  assert.equal(s[EXT].installation_mode, 'allowed');
  assert.equal(s[OTHER].installation_mode, 'allowed');
  assert.equal(Object.keys(s).length, 3);
});

test('diff finds missing, changed and extra values', () => {
  const exp = expectedPolicies({ extensionId: EXT });
  const tree = {};
  for (const p of exp) (tree[p.key] ||= {})[p.name] = { type: p.type, value: p.value };
  assert.deepEqual(diffPolicies(tree, exp), []);
  tree['Google\\Chrome'].IncognitoModeAvailability.value = 0;
  delete tree['Microsoft\\Edge'].BrowserGuestModeEnabled;
  tree['Google\\Chrome\\ExtensionInstallForcelist'] = { 2: { type: 'REG_SZ', value: 'evil' } };
  const bad = diffPolicies(tree, exp);
  assert.equal(bad.length, 3);
  assert.ok(bad.some((b) => b.extra && b.name === '2'));
});

test('repair refuses the live root without allowLive', async () => {
  await assert.rejects(repairPolicies(LIVE_ROOT, expectedPolicies({ extensionId: EXT })), /Refused/);
});

test('real registry, TEST key only: write, read back, spot a change, put it back', async () => {
  const root = `${TEST_ROOT}\\run-${Math.random().toString(36).slice(2, 8)}`;
  const exp = expectedPolicies({ extensionId: EXT, strictExtensions: true, keepExtensions: [OTHER] });
  try {
    assert.ok((await checkPolicies(root, exp)).length === exp.length, 'empty key: all missing');
    const fixed = await repairPolicies(root, exp);
    assert.equal(fixed.length, exp.length);
    assert.deepEqual(await checkPolicies(root, exp), [], 'all good after repair');
    // someone changes a rule, turns DNS off and adds a force-installed extension
    await writeValue(`${root}\\Google\\Chrome`, 'IncognitoModeAvailability', 'REG_DWORD', 0);
    await writeValue(`${root}\\Microsoft\\Edge`, 'DnsOverHttpsMode', 'REG_SZ', 'off');
    await writeValue(`${root}\\Google\\Chrome\\ExtensionInstallForcelist`, '2', 'REG_SZ', `${OTHER};https://example.test/x`);
    const bad = await checkPolicies(root, exp);
    assert.equal(bad.length, 3);
    await repairPolicies(root, exp);
    assert.deepEqual(await checkPolicies(root, exp), []);
    const tree = await readTree(root);
    assert.equal(tree['Google\\Chrome\\ExtensionInstallForcelist']?.['2'], undefined);
    assert.equal(tree['Microsoft\\Edge'].DnsOverHttpsMode.value, 'secure');
    assert.match(tree['Google\\Chrome'].ExtensionSettings.value, /"blocked"/);
  } finally {
    await deleteTree(root);
    await deleteTree(TEST_ROOT);
    // remove the empty parent key the test made, only when nothing else is in it
    const parent = await readTree('HKCU\\Software\\Monk');
    if (Object.values(parent).every((vals) => Object.keys(vals).length === 0)) await deleteTree('HKCU\\Software\\Monk');
  }
  assert.deepEqual(await readTree(root), {}, 'test key removed');
});
