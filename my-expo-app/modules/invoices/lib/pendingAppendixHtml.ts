/**
 * Genel ekstre PDF'inin sonuna eklenen "Onay bekleyen ve taslak kalemler" bölümü.
 *
 * Kesinleşmiş ekstre (yürüyen bakiye) DEĞİŞMEZ; bu bölüm onun ALTINDA, açıkça
 * "bakiyeye dahil değil" diye etiketlenmiş ayrı bir tablo olarak durur. Böylece
 * klinik tek belgede hesabının tamamını görür. Yalnız ham HTML üretir → metinler autoT.
 */
import { autoT } from '../../../core/i18n/autoTranslate';
import { printLocale } from '../../../core/i18n/printLocale';
import { formatMoney, type Currency } from '../../../core/money/currency';

export type PendingAppendixRow = {
  ref: string;
  date: string | null;
  description: string;
  /** Ayrıntılı PDF: kalem listesi (açıklama · adet × fiyat; alt: hasta · sipariş) */
  items?: { text: string; sub?: string | null }[] | null;
  /** order: henüz hizmet bedeli oluşmamış iş — yalnız üretim ibaresi görünür */
  status: 'awaiting' | 'draft' | 'order';
  amount: number;
  /** "Üretimde" / "Teslim edildi" ibaresi (verilirse durum hücresinde ikinci rozet) */
  production?: 'production' | 'delivered' | null;
};

function esc(v: unknown): string {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function d(iso: string | null): string {
  if (!iso) return '—';
  try {
    const x = iso.includes('T') ? new Date(iso) : new Date(iso + 'T00:00:00');
    return x.toLocaleDateString(printLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch { return '—'; }
}

export function buildPendingAppendixHtml(
  rows: PendingAppendixRow[], currency: string, finalizedBalance: number,
): string {
  if (rows.length === 0) return '';
  const m = (n: number) => formatMoney(Number(n) || 0, (currency || 'TRY') as Currency, { fractionDigits: 2 });
  const total = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const th = 'text-align:left;font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:#6B6B6B;padding:8px 10px;border-bottom:1px solid #E5E0D6;';
  const td = 'font-size:12px;line-height:1.45;color:#1A1A1A;padding:9px 10px;border-bottom:1px solid #F0ECE4;vertical-align:top;';
  // Rozet: html2canvas düz <span>'ın dolgusunu metinden ayrı hizalıyor (metin aşağı kayıp kesiliyordu).
  // Sabit line-height + height'lı inline-block ve her rozet kendi satırında (flex/gap yok) → PDF'te tam oturur.
  const pill = (label: string, bg: string, fg: string) =>
    `<div style="margin:1px 0 3px;"><span style="display:inline-block;height:18px;line-height:18px;padding:0 8px;border-radius:9px;font-size:10.5px;font-weight:600;white-space:nowrap;vertical-align:top;background:${bg};color:${fg};">${esc(label)}</span></div>`;
  const chip = (s: PendingAppendixRow['status']) => s === 'order' ? ''
    : s === 'awaiting' ? pill(autoT('Onay bekliyor'), '#FDF0DC', '#92560E')
      : pill(autoT('Taslak'), '#F1EFE8', '#5F5E5A');
  const prodChip = (p: PendingAppendixRow['production']) => !p ? ''
    : p === 'delivered' ? pill(autoT('Teslim edildi'), '#E3F3EA', '#1F6B47')
      : pill(autoT('Üretimde'), '#E4EEF8', '#1F5689');
  // Özet satırları: ana ekstre şablonunun genel `tbody td` kuralı (dolgu + alt çizgi) buraya da işliyordu,
  // çizgi metnin üstüne biniyordu → kenarlık açıkça sıfırlanır, satır yüksekliği sabitlenir.
  const sumTd = 'line-height:1.45;padding:5px 10px;border:0;vertical-align:middle;';
  const tl = `${sumTd}font-size:12px;color:#6B6B6B;`;
  const tr = `${sumTd}font-size:12px;color:#1A1A1A;text-align:right;white-space:nowrap;`;
  const tlB = `${sumTd}font-size:13px;font-weight:700;color:#1A1A1A;padding-top:9px;border-top:1px solid #E5E0D6;`;
  const trB = `${tlB}text-align:right;white-space:nowrap;`;
  const body = rows.map(r => `<tr>
      <td style="${td}white-space:nowrap;">${esc(r.ref || '—')}</td>
      <td style="${td}white-space:nowrap;">${esc(d(r.date))}</td>
      <td style="${td}">${esc(r.description || '—')}${r.items && r.items.length ? `<div style="margin-top:5px;border-inline-start:2px solid #EAEAEA;padding-inline-start:8px">${r.items.map(it => `<div style="padding:2px 0"><div style="font-size:10.5px;color:#2C2C2C">${esc(it.text)}</div>${it.sub ? `<div style="font-size:9.5px;color:#6B6B6B">${esc(it.sub)}</div>` : ''}</div>`).join('')}</div>` : ''}</td>
      <td style="${td}">${prodChip(r.production)}${chip(r.status)}</td>
      <td style="${td}text-align:right;white-space:nowrap;font-weight:600;">${esc(m(r.amount))}</td>
    </tr>`).join('');

  return `
<section class="pending-appendix" style="margin:28px 0 0;page-break-inside:auto;break-inside:auto;font-family:inherit;">
  <div style="border:1.5px dashed #E89B2A;border-radius:14px;padding:16px 18px;">
    <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:12px;margin-bottom:10px;">
      <div>
        <div style="font-size:14px;font-weight:700;color:#1A1A1A;">${esc(autoT('Onay bekleyen ve taslak kalemler'))}</div>
        <div style="font-size:11px;color:#6B6B6B;margin-top:2px;">${esc(autoT('Henüz kesinleşmedi; yukarıdaki bakiyeye dahil değildir'))}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:#92560E;">${esc(autoT('Bekleyen toplam'))}</div>
        <div style="font-size:16px;font-weight:700;color:#92560E;">${esc(m(total))}</div>
      </div>
    </div>
    <table style="width:100%;border-collapse:collapse;">
      <thead><tr>
        <th style="${th}">${esc(autoT('Belge No'))}</th>
        <th style="${th}">${esc(autoT('Tarih'))}</th>
        <th style="${th}">${esc(autoT('Açıklama'))}</th>
        <th style="${th}">${esc(autoT('Durum'))}</th>
        <th style="${th}text-align:right;">${esc(autoT('Tutar'))}</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
    <table style="width:100%;border-collapse:collapse;margin-top:12px;">
      <tr><td style="${tl}">${esc(autoT('Kesinleşmiş bakiye'))}</td><td style="${tr}">${esc(m(finalizedBalance))}</td></tr>
      <tr><td style="${tl}">${esc(autoT('Onay bekleyen ve taslak'))}</td><td style="${tr}">${esc(m(total))}</td></tr>
      <tr><td style="${tlB}">${esc(autoT('Bekleyenlerle birlikte toplam bakiye'))}</td><td style="${trB}">${esc(m(finalizedBalance + total))}</td></tr>
    </table>
  </div>
</section>`;
}

/** Eki belge sayfasının içine, alt bilginin (footer) hemen önüne yerleştirir; yoksa </body> öncesine.
 *  Ek boşsa belge aynen döner. */
export function appendBeforeBody(html: string, appendix: string): string {
  if (!appendix) return html;
  const f = html.lastIndexOf('<!-- Footer -->');
  if (f >= 0) return html.slice(0, f) + appendix + '\n  ' + html.slice(f);
  const i = html.lastIndexOf('</body>');
  return i < 0 ? html + appendix : html.slice(0, i) + appendix + html.slice(i);
}

export type ProductionAppendixRow = { ref: string; date: string | null; description: string; amount: number };

/**
 * Ön ekstre PDF'inin sonuna "Üretimde olanlar" bölümü (kullanıcı 2026-12-02: "ön ekstrede üretimde
 * olanları göstersin"). Onaya ve bakiyeye DAHİL DEĞİL — yalnız bilgi; ön ekstrenin tutarları değişmez.
 * Rozet/özet satırları buildPendingAppendixHtml ile aynı html2canvas-güvenli kalıpta.
 */
export function buildProductionAppendixHtml(
  rows: ProductionAppendixRow[], currency: string,
  /** Verilirse sonda: üstteki belgenin bakiyesi + üretimdeki = genel toplam (kullanıcı: "totalde tamamının toplamı") */
  base?: { label: string; amount: number },
): string {
  if (rows.length === 0) return '';
  const m = (n: number) => formatMoney(Number(n) || 0, (currency || 'TRY') as Currency, { fractionDigits: 2 });
  const total = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const th = 'text-align:left;font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:#6B6B6B;padding:8px 10px;border-bottom:1px solid #E5E0D6;';
  const td = 'font-size:12px;line-height:1.45;color:#1A1A1A;padding:9px 10px;border-bottom:1px solid #F0ECE4;vertical-align:top;';
  const pill = `<span style="display:inline-block;height:18px;line-height:18px;padding:0 8px;border-radius:9px;font-size:10.5px;font-weight:600;white-space:nowrap;vertical-align:top;background:#E4EEF8;color:#1F5689;">${esc(autoT('Üretimde'))}</span>`;
  const body = rows.map(r => `<tr>
      <td style="${td}white-space:nowrap;">${esc(r.ref || '—')}</td>
      <td style="${td}white-space:nowrap;">${esc(d(r.date))}</td>
      <td style="${td}">${esc(r.description || '—')}</td>
      <td style="${td}">${pill}</td>
      <td style="${td}text-align:right;white-space:nowrap;font-weight:600;">${esc(m(r.amount))}</td>
    </tr>`).join('');
  // Özet satırları: genel `tbody td` kuralı buraya da işler → kenarlık açıkça sıfır (bkz. buildPendingAppendixHtml)
  const sumBase = 'line-height:1.45;padding:5px 10px;border:0;vertical-align:middle;';
  const tl = `${sumBase}font-size:12px;color:#6B6B6B;`;
  const tr = `${sumBase}font-size:12px;color:#1A1A1A;text-align:right;white-space:nowrap;`;
  const tlB = `${sumBase}font-size:13px;font-weight:700;color:#1A1A1A;padding-top:9px;border-top:1px solid #E5E0D6;`;
  const trB = `${tlB}text-align:right;white-space:nowrap;`;
  const baseAmt = base ? Number(base.amount) || 0 : 0;
  const summary = base
    ? `<tr><td style="${tl}">${esc(base.label)}</td><td style="${tr}">${esc(m(baseAmt))}</td></tr>
      <tr><td style="${tl}">${esc(autoT('Üretimdeki toplam'))}</td><td style="${tr}">${esc(m(total))}</td></tr>
      <tr><td style="${tlB}">${esc(autoT('Genel toplam (üretimdekiler dahil)'))}</td><td style="${trB}">${esc(m(baseAmt + total))}</td></tr>`
    : `<tr><td style="${tlB}">${esc(autoT('Üretimdeki toplam'))}</td><td style="${trB}">${esc(m(total))}</td></tr>`;
  return `
<section class="production-appendix" style="margin:28px 0 0;page-break-inside:auto;break-inside:auto;font-family:inherit;">
  <div style="border:1.5px dashed #4A8FC9;border-radius:14px;padding:16px 18px;">
    <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:12px;margin-bottom:10px;">
      <div>
        <div style="font-size:14px;font-weight:700;color:#1A1A1A;">${esc(autoT('Üretimde olanlar'))}</div>
        <div style="font-size:11px;color:#6B6B6B;margin-top:2px;">${esc(autoT('Henüz tamamlanmadı; onaya ve bakiyeye dahil değildir'))}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:#1F5689;">${esc(autoT('Üretimdeki toplam'))}</div>
        <div style="font-size:16px;font-weight:700;color:#1F5689;">${esc(m(total))}</div>
      </div>
    </div>
    <table style="width:100%;border-collapse:collapse;">
      <thead><tr>
        <th style="${th}">${esc(autoT('Sipariş No'))}</th>
        <th style="${th}">${esc(autoT('Tarih'))}</th>
        <th style="${th}">${esc(autoT('Açıklama'))}</th>
        <th style="${th}">${esc(autoT('Durum'))}</th>
        <th style="${th}text-align:right;">${esc(autoT('Tutar'))}</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
    <table style="width:100%;border-collapse:collapse;margin-top:12px;">
      ${summary}
    </table>
  </div>
</section>`;
}
