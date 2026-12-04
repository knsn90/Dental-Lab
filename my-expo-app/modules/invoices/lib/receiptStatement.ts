// Tahsilat fişinin cari ekstredeki alacağı — kullanıcı: "fatura tutarları borç, ödeme alınınca toplam borçtan
// düşsün; faturalara bölmek mantıklı değil". Fiş ekstrede TEK satırdır; faturalara dağıtım arka planda kalır.
// Saf yardımcı — içe aktarma yok (node --test doğrudan çalıştırır).
//
// Ekstre para birimi başına yürür. Fişin o paradaki alacağı:
//   • bu paradaki faturalara dağıtılan tutar (faturanın KENDİ parasıyla — TL borcu TL ödeme düşer), +
//   • dağıtılmamış kalan alacak, PARANIN ALINDIĞI para biriminde (fiş satırı − bu paradaki ödemeler,
//     fişin kendi kuruyla; SQL _receipt_open_lines ile aynı kural). Satırla açıklanamayan artık (satırsız
//     eski fiş) baz para biriminde. Kullanıcı 2026-12-04: 42.000 TL fiş → TL ekstresinde ₺42.000.
// Fişten gelen fatura-başı ödemeler ekstrede ayrıca yazılmaz (buildStatementLines receipt_id'lileri atlar).

export interface ReceiptForStatement {
  id: string;
  base_currency?: string | null;
  total_base: number | string;
  allocated_base: number | string;
  lines?: { currency: string; amount: number | string; rate: number | string; amount_base?: number | string | null }[] | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface InvoiceForStatement {
  id?: string;
  invoice_number?: string | null;
  issue_date?: string | null;
  currency?: string | null;
  status?: string | null;
  payments?: { receipt_id?: string | null; amount: number | string }[] | null;
}

const sumReceiptPays = (r: ReceiptForStatement, invoices: InvoiceForStatement[], ccy: string): number => {
  let sum = 0;
  for (const inv of invoices) {
    if ((inv.currency || 'TRY') !== ccy || inv.status === 'iptal') continue;
    for (const p of inv.payments ?? []) if (p.receipt_id === r.id) sum += Number(p.amount) || 0;
  }
  return sum;
};

/**
 * Fişin dağıtılmamış alacağı, para birimi başına (o paranın kendi tutarıyla). SQL _receipt_open_lines +
 * v_clinic_balance_ccy ile birebir: satır parası başına kalan = Σsatır − bu fişin o paradaki ödemeleri,
 * fişin kuruyla baza çevrilip para birimi sırasıyla dağıtılmamış baza (tavan) sığdırılır; artık baz parada.
 */
export function receiptUnallocatedByCurrency(
  r: ReceiptForStatement,
  invoices: InvoiceForStatement[],
): Record<string, number> {
  const out: Record<string, number> = {};
  const u = Math.max(0, (Number(r.total_base) || 0) - (Number(r.allocated_base) || 0));
  if (u <= 0.004) return out;
  const groups = new Map<string, { amt: number; base: number }>();
  for (const l of r.lines ?? []) {
    const amt = Number(l.amount) || 0; const rate = Number(l.rate) || 0;
    if (amt <= 0 || rate <= 0) continue;
    const base = l.amount_base != null && l.amount_base !== '' ? Number(l.amount_base) || 0 : r2(amt * rate);
    const g = groups.get(l.currency) ?? { amt: 0, base: 0 };
    g.amt += amt; g.base += base; groups.set(l.currency, g);
  }
  let left = u;
  for (const ccy of [...groups.keys()].sort()) {
    const g = groups.get(ccy)!;
    const rt = g.base / g.amt;
    const remAmt = Math.max(0, g.amt - sumReceiptPays(r, invoices, ccy));
    const rb = r2(remAmt * rt);
    const cb = Math.max(0, Math.min(rb, left));
    if (cb <= 0 || remAmt <= 0) continue;
    out[ccy] = r2((out[ccy] ?? 0) + (cb >= rb ? remAmt : r2(cb / rt)));
    left = r2(left - cb);
  }
  if (left > 0.004) {
    const base = r.base_currency || '';
    out[base] = r2((out[base] ?? 0) + left);
  }
  return out;
}

export function receiptCreditForCurrency(
  r: ReceiptForStatement,
  invoices: InvoiceForStatement[],
  ccy: string,
): number {
  const sum = sumReceiptPays(r, invoices, ccy) + (receiptUnallocatedByCurrency(r, invoices)[ccy] ?? 0);
  return Math.round(sum * 100) / 100;
}

export interface ReceiptCoverageItem { invoiceNo: string; issueDate: string | null; amount: number }
export interface ReceiptCoverage { items: ReceiptCoverageItem[]; credit: number }

/** Fişin "kapattığı": bu paradaki (iptal olmayan) faturalara fatura başına düşen tutar + bu paradaki dağıtılmamış alacak. */
export function receiptCoverage(
  r: ReceiptForStatement,
  invoices: InvoiceForStatement[],
  ccy: string,
): ReceiptCoverage {
  const items: ReceiptCoverageItem[] = [];
  invoices.forEach((inv, idx) => {
    if ((inv.currency || 'TRY') !== ccy || inv.status === 'iptal') return;
    let sum = 0;
    for (const p of inv.payments ?? []) if (p.receipt_id === r.id) sum += Number(p.amount) || 0;
    if (sum > 0) items.push({ invoiceNo: inv.invoice_number || inv.id || String(idx + 1), issueDate: inv.issue_date ?? null, amount: r2(sum) });
  });
  items.sort((a, b) => (a.issueDate ?? '9999').localeCompare(b.issueDate ?? '9999') || a.invoiceNo.localeCompare(b.invoiceNo));
  const credit = receiptUnallocatedByCurrency(r, invoices)[ccy] ?? 0;
  return { items, credit };
}

/** "Kapattığı: F-1212 Eylül 1.600 · F-1240 Ekim 5.900 · Alacağa 1.300"; kapanan ve alacak yoksa null. */
export function formatReceiptCoverage(
  cov: ReceiptCoverage,
  opts: { tr: (s: string) => string; money: (n: number) => string; month: (isoDate: string) => string },
): string | null {
  const parts = cov.items.map((it) =>
    [it.invoiceNo, it.issueDate ? opts.month(it.issueDate) : '', opts.money(it.amount)].filter(Boolean).join(' '));
  const credit = cov.credit > 0 ? `${opts.tr('Alacağa')} ${opts.money(cov.credit)}` : null;
  if (parts.length === 0) return credit;
  const head = `${opts.tr('Kapattığı')}: ${parts.join(' · ')}`;
  return credit ? `${head} · ${credit}` : head;
}

/**
 * Aynı tahsilat fişinden gelen fatura-başı ödemeleri (para birimi başına) tek satıra birleştirir;
 * fişsiz ödemeler olduğu gibi kalır. `merged` = birleşen ödeme sayısı (1 = tek ödeme).
 */
export function mergeReceiptPayments<
  T extends { id: string; receipt_id?: string | null; currency: string; amount: number; payment_date: string },
>(rows: T[]): (T & { merged: number })[] {
  const out: (T & { merged: number })[] = [];
  const byKey = new Map<string, T & { merged: number }>();
  for (const r of rows) {
    if (!r.receipt_id) { out.push({ ...r, merged: 1 }); continue; }
    const key = `${r.receipt_id}|${r.currency}`;
    const cur = byKey.get(key);
    if (cur) {
      cur.amount = Math.round((cur.amount + (Number(r.amount) || 0)) * 100) / 100;
      cur.merged += 1;
      if (r.payment_date < cur.payment_date) cur.payment_date = r.payment_date;
    } else {
      const row = { ...r, amount: Number(r.amount) || 0, merged: 1 };
      byKey.set(key, row);
      out.push(row);
    }
  }
  return out;
}

/** Makbuz numarası — makbuz fişi (buildReceiptVoucherHtml) ve ekstre aynı numarayı gösterir */
export function receiptVoucherNo(id: string): string {
  return String(id ?? '').split('-')[0].toUpperCase();
}

/** Tahsilatın yatırıldığı yer: seçilen Kasa/Banka hesabının adı; nakitte hesap seçilmediyse nakit kasa */
export function receiptDepositLabel(
  r: { payment_method?: string | null; account_label?: string | null },
  tr: (s: string) => string = (s) => s,
): string | null {
  if (r.account_label) return r.account_label;
  return r.payment_method === 'nakit' ? tr('Nakit Kasa') : null;
}
