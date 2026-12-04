// node --test modules/invoices/lib/statementJobFilter.test.mts — ekstre üretim durumu süzgeci
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { productionStateOf, filterByJobState } from './statementJobFilter.ts';

test('yalnız teslim_edildi "delivered"; diğer durumlar "production"', () => {
  assert.equal(productionStateOf('teslim_edildi'), 'delivered');
  for (const s of ['alindi', 'asamada', 'uretimde', 'kalite_kontrol', 'teslimata_hazir', 'kuryede', 'tasarim_onayi_bekleniyor']) {
    assert.equal(productionStateOf(s), 'production', s);
  }
});

test('durum yoksa fallback (varsayılan delivered)', () => {
  assert.equal(productionStateOf(null), 'delivered');
  assert.equal(productionStateOf(undefined, 'production'), 'production');
});

test('süzgeç: all hepsi, diğerleri eşleşenler; durumsuz satır delivered', () => {
  const rows = [{ id: 1, production: 'delivered' as const }, { id: 2, production: 'production' as const }, { id: 3 }];
  assert.deepEqual(filterByJobState(rows, 'all').map(r => r.id), [1, 2, 3]);
  assert.deepEqual(filterByJobState(rows, 'delivered').map(r => r.id), [1, 3]);
  assert.deepEqual(filterByJobState(rows, 'production').map(r => r.id), [2]);
});
