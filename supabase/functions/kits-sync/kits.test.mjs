import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameScore, pair, row, shirtOf, kmTime } from './kits.js';

test('team names', () => {
  assert.ok(nameScore('Лудогорец', 'Лудогорец') === 1);
  assert.ok(nameScore('Черно море', 'Черно море Варна') >= 0.5);
  assert.equal(nameScore('ЦСКА 1948', 'ЦСКА София'), 0);
  assert.equal(nameScore('ЦСКА', 'ЦСКА 1948'), 0);
  assert.equal(nameScore('Локомотив Пловдив', 'Ботев Пловдив'), 0);
  assert.ok(nameScore('Локомотив София', 'Локомотив София 1929') >= 0.5);
  assert.equal(nameScore('Лудогорец II', 'Лудогорец'), 0);
  assert.ok(nameScore('ПФК Левски София', 'Левски София') === 1);
});

test('shirt colour', () => {
  assert.equal(shirtOf({ colors: { shirt: 'Зелено' } }), 'Зелено');
  assert.equal(shirtOf({ name: 'Бяло – Зелено – Бяло' }), 'Бяло');
  assert.equal(shirtOf(null), '');
});

test('pairing by day and both names', () => {
  const ours = [
    { id: 'a', kickoff: '2026-12-07T16:00:00Z', home_name: 'Лудогорец', away_name: 'Черно море Варна' },
    { id: 'b', kickoff: '2026-12-05T13:00:00Z', home_name: 'ЦСКА 1948', away_name: 'Локомотив София 1929' },
    { id: 'c', kickoff: '2026-12-05T15:30:00Z', home_name: 'ЦСКА София', away_name: 'Септември София' }];
  const km = [
    { id: 1, date_time: '2026-12-05 17:30', home: { name: 'ЦСКА' }, away: { name: 'Септември' }, kits: { home_outfield: { colors: { shirt: 'Червено' } }, away_outfield: { name: 'Бяло – Бяло – Бяло' } } },
    { id: 2, date_time: '2026-12-07T18:00:00+02:00', home: { name: 'Лудогорец' }, away: { name: 'Черно море' }, kits: { home_outfield: { colors: { shirt: 'Зелено' } }, away_outfield: { colors: { shirt: 'Бяло' } } } },
    { id: 3, date_time: '2026-12-05 15:00', home: { name: 'ЦСКА 1948' }, away: { name: 'Локомотив София' }, kits: {} }];
  const p = pair(km, ours);
  const by = Object.fromEntries(p.map(x => [x.km.id, x.match.id]));
  assert.equal(by[1], 'c'); assert.equal(by[2], 'a');
  assert.equal(row(p.find(x => x.km.id === 1), 'efbet').away_shirt, 'Бяло');
  assert.equal(row(p.find(x => x.km.id === 3) || { km: km[2], match: ours[1] }, 'efbet'), null);
  assert.ok(isFinite(kmTime('2026-12-05 17:30')));
});
