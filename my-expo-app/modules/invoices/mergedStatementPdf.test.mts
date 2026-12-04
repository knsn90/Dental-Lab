// node --test modules/invoices/mergedStatementPdf.test.mts
// Birleşik ekstre (kullanıcı 2026-12-03): üretimdeki/teslim edilen işler fatura satırlarıyla TEK tabloda,
// rozetli; KDV dökümü ve bakiye HEPSİ DAHİL. `merged` verilmezse ön ekstre eskisi gibi (rozet yok).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const stub = (src: string) => 'data:text/javascript,' + encodeURIComponent(src);
const STUBS: Record<string, string> = {
  autoTranslate: stub('export const autoT = (s) => s;'),
  printLocale: stub("export const htmlAttrs = () => 'lang=\"tr\" dir=\"ltr\"'; export const printLocale = () => 'tr-TR'; export const printNum = (s) => s;"),
  currency: stub("export const formatMoney = (n, c) => c + ' ' + Number(n).toFixed(2);"),
  baseCurrency: stub("export const getBaseCurrency = () => 'TRY'; export const baseSymbol = () => '₺'; export const fmtBase = (n) => String(n);"),
};
registerHooks({
  resolve(spec, ctx, next) {
    for (const [k, url] of Object.entries(STUBS)) if (spec.endsWith('/' + k)) return { url, shortCircuit: true };
    if ((spec.startsWith('.') || spec.startsWith('/')) && !/\.[mc]?[jt]sx?$/.test(spec) && ctx.parentURL?.startsWith('file:')) {
      const base = new URL(spec, ctx.parentURL);
      for (const ext of ['.ts', '.tsx', '/index.ts']) {
        const u = new URL(base.href + ext);
        if (existsSync(fileURLToPath(u))) return { url: u.href, shortCircuit: true };
      }
    }
    return next(spec, ctx);
  },
});

const { openOrderLines, mergePendingLines } = await import('./lib/statementProductionLines.ts');
const { preStatementLines } = await import('./lib/preStatementPdf.ts');
const { buildPreStatementSummaryHtml, buildPreStatementDetailHtml } = await import('./buildPreStatementHtml.ts');
const { buildStatementHtml } = await import('./buildStatementHtml.ts');

const lab = { name: 'Nexadent', logo_url: null, address: null, phone: null, email: null, tax_number: null };
const item = (id: string, desc: string, q: number, p: number, patient: string, no: string) => ({
  id, description: desc, quantity: q, unit_price: p, total: q * p, gross_total: q * p, order_no: no,
  patient_initials: null, patient_name: patient, doctor_name: 'Dt. Esra Güllüoğlu', dispute_status: null, notes: [],
});
const inv = (id: string, no: string, date: string, it: ReturnType<typeof item>) => ({
  id, subtotal: it.total, tax: it.total * 0.1, invoice_number: no, currency: 'TRY', issue_date: date,
  created_at: date, updated_at: date, total: it.total * 1.1, items: [it],
});
const data = {
  enabled: true, actor: 'lab', can_manage: true, scope: 'full',
  summary: [{ currency: 'TRY', finalized_balance: 0, overdue: 0, pending: 12980 }],
  invoices: [
    inv('i1', 'F-NEX-2026-0242', '2026-11-27', item('a', 'Metal Üstü Porselen', 6, 1500, 'Ferda İnci', 'NEX-2026-0242')),
    inv('i2', 'F-NEX-2026-0251', '2026-12-02', item('b', 'Zirkon Kron / Köprü', 2, 1400, 'Suzan Can', 'NEX-2026-0251')),
  ],
} as never;
const orders = [
  { workOrderId: 'w1', orderNo: 'NEX-2026-0258', patientName: 'Gülümser Yıldız', doctorName: 'Dt. Esra Güllüoğlu', date: '2026-12-01', production: 'production' as const, items: [{ name: 'Ti-Base Zirkon Kron / Köprü', qty: 1, price: 3300 }] },
  { workOrderId: 'w2', orderNo: 'NEX-2026-0249', patientName: 'Aynaz Tahirhan', doctorName: 'Dt. Esra Güllüoğlu', date: '2026-11-27', production: 'production' as const, items: [{ name: 'Screw Retained Kron', qty: 2, price: 3300 }] },
  { workOrderId: 'w3', orderNo: 'NEX-2026-0246', patientName: 'Kader Yücel', doctorName: 'Dt. Esra Güllüoğlu', date: '2026-11-24', production: 'production' as const, items: [{ name: 'Metal Üstü Porselen', qty: 11, price: 1500 }] },
];
const money = (n: number) => '₺' + n.toFixed(2);

test('iş satırı: tutar adet × fiyat, KDV lab oranıyla, rozet production', () => {
  const [l] = openOrderLines([orders[0]], 10, 'ozet', money);
  assert.equal(l.tax, 330);
  assert.equal(l.debit, 3630);
  assert.equal(l.taxRate, 10);
  assert.equal(l.production, 'production');
  assert.equal(l.items?.[0].qty, 1);
  // ayrıntılı: kalem başına satır
  assert.equal(openOrderLines([orders[1]], 10, 'ayrintili', money).length, 1);
  // kalemsiz iş satır üretmez
  assert.equal(openOrderLines([{ ...orders[0], items: [] }], 10, 'ozet').length, 0);
});

test('birleşik ön ekstre: tarih sırası, bakiye hepsi dahil, kapanış = son satır bakiyesi', () => {
  const extra = openOrderLines(orders, 10, 'ozet', money);
  const r = preStatementLines(data, 'TRY', 'ozet', { extra, productionOf: () => 'delivered' });
  assert.deepEqual(r.lines.map(l => l.date.slice(0, 10)), ['2026-11-24', '2026-11-27', '2026-11-27', '2026-12-01', '2026-12-02']);
  // aynı gün: önce fatura
  assert.equal(r.lines[1].invoiceNo, 'F-NEX-2026-0242');
  assert.equal(r.closing, 12980 + 29040);
  assert.equal(r.lines[r.lines.length - 1].balance, r.closing);
  assert.equal(r.lines.filter(l => l.production === 'delivered').length, 2);
  // verilmezse eskisi gibi
  const plain = preStatementLines(data, 'TRY', 'ozet');
  assert.equal(plain.closing, 12980);
  assert.ok(plain.lines.every(l => !l.production));
});

test('birleşik ön ekstre HTML: rozetler + KDV hariç + KDV = genel toplam = Σ satır', () => {
  const extra = openOrderLines(orders, 10, 'ozet', money);
  const html = buildPreStatementSummaryHtml({ clinicName: 'Dt. Esra Güllüoğlu', lab: lab as never, data, currency: 'TRY',
    merged: { extra, productionOf: () => 'delivered', fmt: money } });
  assert.equal((html.match(/class="pp-p"/g) ?? []).length, 3);
  assert.equal((html.match(/class="pp-d"/g) ?? []).length, 2);
  assert.ok(html.includes('üretimde, henüz kesinleşmedi'));
  assert.ok(!html.includes('production-appendix'));
  const amt = (k: string) => { const m = html.match(new RegExp(`${k}</span><span class="sv">₺([\\d.,]+)`)); return m ? Number(m[1].replace(/\./g, '').replace(',', '.')) : NaN; };
  const net = amt('KDV hariç toplam'), tax = amt('KDV'), tot = amt('Genel toplam \\(KDV dahil\\)');
  assert.equal(Math.round((net + tax) * 100), Math.round(tot * 100));
  assert.equal(tot, 42020);
  writeFileSync(process.env.OUT_DIR ? `${process.env.OUT_DIR}/on-ozet.html` : '/dev/null', html);
  const det = buildPreStatementDetailHtml({ clinicName: 'Dt. Esra Güllüoğlu', lab: lab as never, data, currency: 'TRY',
    merged: { extra: openOrderLines(orders, 10, 'ayrintili', money), productionOf: () => 'delivered', fmt: money } });
  assert.equal((det.match(/class="pp-p"/g) ?? []).length, 3);
  writeFileSync(process.env.OUT_DIR ? `${process.env.OUT_DIR}/on-ayrintili.html` : '/dev/null', det);
});

test('merged yoksa ön ekstrede rozet/not yok', () => {
  const html = buildPreStatementSummaryHtml({ clinicName: 'K', lab: lab as never, data, currency: 'TRY' });
  assert.ok(!html.includes('class="pp'));
  assert.ok(!html.includes('class="hn"'));
});

test('tam ekstre: kesinleşmiş bakiyeye kesinleşmemiş kümülatif eklenir, kesinleşmiş sıra korunur', () => {
  const base = [
    { date: '2026-11-01', type: 'invoice', description: 'A', invoiceNo: 'F-1', debit: 1000, credit: 0, balance: 1500, tax: 0 },
    { date: '2026-11-20', type: 'payment', description: 'T', debit: 0, credit: 500, balance: 1000 },
  ] as never[];
  const extra = openOrderLines(orders, 10, 'ozet', money);
  const out = mergePendingLines(base as never, extra, 500);
  assert.deepEqual(out.map(l => l.date.slice(0, 10)), ['2026-11-01', '2026-11-20', '2026-11-24', '2026-11-27', '2026-12-01']);
  assert.equal(out[1].balance, 1000);
  assert.equal(out[out.length - 1].balance, 1000 + 29040);
  const html = buildStatementHtml('Klinik', out as never, lab as never, {}, 'TRY', { opening: 500, closing: 1000 + 29040 },
    { vat: true, sums: { debit: 1000 + 29040, credit: 500 }, paper: true, heroNote: '₺29.040,00 üretimde, henüz kesinleşmedi' });
  assert.equal((html.match(/class="pp-p"/g) ?? []).length, 3);
  writeFileSync(process.env.OUT_DIR ? `${process.env.OUT_DIR}/tam.html` : '/dev/null', html);
});
