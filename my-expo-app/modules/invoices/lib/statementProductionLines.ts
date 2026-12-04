// Birleşik ekstre (kullanıcı 2026-12-03): "iki tabloyu birleştir … üretimde olanlara Üretimde, teslim
// edilenlere Teslim edildi … hepsi olarak ön ekstre ya da tam ekstre alınca hepsini tek yerde yazsın …
// KDV'ler vs. aynı şekilde". Kullanıcı kararı: bakiye sütunu ve kapanış bakiyesi HEPSİ DAHİL.
//
// Faturası olmayan iş (sipariş) satırları: tutar = Σ adet × fiyat (KDV hariç; v_statement_open_orders ile
// aynı); KDV = labın varsayılan oranıyla TAHMİN (fatura kesilince DB aynı oranı yazar —
// invoices_default_tax_rate). Saf yardımcı — node --test doğrudan çalıştırır (yalnız `import type`).
import type { StatementLine } from '../buildStatementHtml';
import type { ProductionState } from './statementJobFilter';

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (n: unknown): number => Number(n) || 0;

export type OpenOrderItem = { name: string | null; qty: number; price: number };
export type OpenOrderForLines = {
  workOrderId: string;
  orderNo: string | null;
  patientName: string | null;
  doctorName: string | null;
  /** YYYY-MM-DD */
  date: string | null;
  production: ProductionState;
  items: OpenOrderItem[];
};
export type PendingLine = Omit<StatementLine, 'balance'>;

/**
 * Sipariş → ekstre satırı. özet: sipariş başına satır (altında kalemler); ayrıntılı: kalem başına satır.
 * Satır borcu KDV dahil (ön ekstre/ekstre satırlarıyla aynı tanım), `tax` içindeki KDV payı.
 */
export function openOrderLines(
  orders: OpenOrderForLines[],
  taxRate: number,
  mode: 'ozet' | 'ayrintili',
  money: (n: number) => string = (n) => num(n).toFixed(2),
): PendingLine[] {
  const rate = Math.max(0, num(taxRate));
  const out: PendingLine[] = [];
  for (const o of orders) {
    const items = o.items.filter((it) => num(it.qty) * num(it.price) > 0);
    if (items.length === 0) continue;
    const common = {
      date: o.date ?? '',
      type: 'invoice' as const,
      orderNo: o.orderNo,
      patientName: o.patientName,
      doctorName: o.doctorName,
      credit: 0,
      production: o.production,
      ...(rate > 0 ? { taxRate: rate } : {}),
    };
    const lineOf = (net: number) => { const tax = r2((net * rate) / 100); return { debit: r2(net + tax), tax }; };
    if (mode === 'ozet') {
      const net = r2(items.reduce((s, it) => s + num(it.qty) * num(it.price), 0));
      const names: string[] = [];
      for (const it of items) { const n = (it.name ?? '').trim(); if (n && !names.includes(n)) names.push(n); }
      out.push({
        ...common,
        id: `wo:${o.workOrderId}`,
        description: names.join(', ') || (o.orderNo ?? ''),
        ...lineOf(net),
        items: items.map((it) => ({
          text: (it.name ?? '').trim() || (o.orderNo ?? ''),
          qty: num(it.qty),
          unitPrice: num(it.price),
          amount: r2(num(it.qty) * num(it.price)),
          sub: `${num(it.qty)} × ${money(num(it.price))}`,
        })),
      });
    } else {
      items.forEach((it, k) => {
        out.push({
          ...common,
          id: `wo:${o.workOrderId}:${k}`,
          description: `${(it.name ?? '').trim() || '—'} · ${num(it.qty)} × ${money(num(it.price))}`,
          ...lineOf(r2(num(it.qty) * num(it.price))),
        });
      });
    }
  }
  return out;
}

/**
 * Kesinleşmemiş satırları yürüyen bakiyeli ekstreye tarih sırasıyla katar (kullanıcı: bakiye hepsi dahil).
 * `base` kendi sırasında kalır (bakiyesi hazır, tahsilatlar gizli olabilir → yeniden hesaplanmaz); her satırın
 * bakiyesine o ana kadarki kesinleşmemiş toplam eklenir. Aynı gün: önce kesinleşmiş, sonra kesinleşmemiş.
 */
export function mergePendingLines(base: StatementLine[], extra: PendingLine[], opening: number): StatementLine[] {
  const ex = extra
    .map((l, i) => ({ l, i }))
    .sort((a, b) => String(a.l.date).slice(0, 10).localeCompare(String(b.l.date).slice(0, 10)) || a.i - b.i)
    .map((x) => x.l);
  const out: StatementLine[] = [];
  let cum = 0;        // kuruş: o ana kadarki kesinleşmemiş toplam
  let last = Math.round(num(opening) * 100); // son kesinleşmiş bakiye (kuruş)
  let j = 0;
  const day = (d: string) => String(d ?? '').slice(0, 10);
  const pushExtra = () => {
    const l = ex[j++];
    cum += Math.round(num(l.debit) * 100);
    out.push({ ...l, balance: (last + cum) / 100 });
  };
  for (const b of base) {
    while (j < ex.length && day(ex[j].date) < day(b.date)) pushExtra();
    last = Math.round(num(b.balance) * 100);
    out.push({ ...b, balance: (last + cum) / 100 });
  }
  while (j < ex.length) pushExtra();
  return out;
}

/** Satırların KDV dahil borç toplamı (kuruşla). */
export function linesDebit(lines: { debit: number }[]): number {
  return lines.reduce((s, l) => s + Math.round(num(l.debit) * 100), 0) / 100;
}
