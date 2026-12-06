// Own lock length: what a person can type, and how a length is shown.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMinutes, fmtMinutes } from '../core/duration.js';

test('parseMinutes reads plain minutes, comma or dot, h:mm and units', () => {
  const ok = {
    '5': 5, '55': 55, '55,7': 55.7, '55.7': 55.7, ' 25 ': 25, '1:30': 90, '0:45': 45, '12:00': 720,
    '1h': 60, '1h30m': 90, '1h 30m': 90, '1 h 30 min': 90, '45m': 45, '45 min': 45, '2 hours': 120, '10m 30s': 10.5, '90s': 1.5,
    '1,5h': 90,
  };
  for (const [s, want] of Object.entries(ok)) assert.equal(parseMinutes(s), want, s);
  for (const s of ['', 'abc', '0', '0.5', '30s', '721', '13h', '1:75', '5 apples', '-5', '1h x']) assert.equal(parseMinutes(s), null, s);
});

test('fmtMinutes shows hours, minutes and seconds', () => {
  assert.equal(fmtMinutes(5), '5 min');
  assert.equal(fmtMinutes(50), '50 min');
  assert.equal(fmtMinutes(90), '1 h 30 min');
  assert.equal(fmtMinutes(120), '2 h');
  assert.equal(fmtMinutes(55.7), '55 min 42 s');
});
