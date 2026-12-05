// DNS wall: pure checks only. Nothing here changes the PC's DNS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { badAdapters, FAMILY_V4, FAMILY_V6 } from '../guard/dns.mjs';

test('family servers pass, anything else fails', () => {
  const good = [
    { Index: 1, Alias: 'Ethernet', Family: 'v4', Servers: FAMILY_V4 },
    { Index: 1, Alias: 'Ethernet', Family: 'v6', Servers: FAMILY_V6 },
  ];
  assert.deepEqual(badAdapters(good), []);
  const bad = badAdapters([
    { Index: 1, Alias: 'Ethernet', Family: 'v4', Servers: ['192.168.100.1'] },
    { Index: 1, Alias: 'Ethernet', Family: 'v6', Servers: ['fe80::1'] },
    { Index: 2, Alias: 'Wi-Fi', Family: 'v4', Servers: ['1.1.1.3', '8.8.8.8'] },
    { Index: 3, Alias: 'USB', Family: 'v4', Servers: [] },
  ]);
  assert.equal(bad.length, 4);
  assert.match(bad[3], /automatic/);
});

test('Windows IPv6 placeholders count as "no IPv6 DNS"', () => {
  assert.deepEqual(badAdapters([{ Alias: 'Ethernet', Family: 'v6', Servers: ['fec0:0:0:ffff::1', 'fec0:0:0:ffff::2', 'fec0:0:0:ffff::3'] }]), []);
});
