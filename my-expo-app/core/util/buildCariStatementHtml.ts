/**
 * Cari Hesap Ekstresi — paylaşılan HTML builder.
 * Hem klinik (ClinicStatementScreen) hem tedarikçi (SupplierDetailScreen) tarafından kullanılır.
 *
 * Tasarım kaynağı: Dribbble bank-statement layout
 *   - Üstte açık-gri yuvarlatılmış header kartı
 *     · Sol: Statement Period
 *     · Sağ: LOGO (lab adı)
 *     · İkinci satır: Holder bilgisi · Hesap Özeti · Hesap Detayları (3 kolon)
 *   - Tablo: T_ID solda, renkli sol-border (yeşil/kırmızı), tarih, karşı taraf, +/− tutar, kapanış bakiyesi
 *   - Footer: Copyright sol · Page right
 */

import { autoT } from '../i18n/autoTranslate';
import { htmlAttrs, printLocale } from '../i18n/printLocale';
import { cariDiscountTh, cariDiscountTd, cariDiscountSummaryRow } from './cariDiscountColumn';
import { buildAppleStatementHtml } from './buildAppleStatementHtml';

export interface CariLine {
  /** Ayrıntılı PDF: satırın iş kalemleri (açıklama · adet × fiyat; alt: hasta · sipariş). Tutar sütunları değişmez. */
  items?: CariItem[] | null;
  /** Belge no / referans (T_ID) */
  refNo?: string | null;
  /** Açıklama / not (Reference altında) */
  reference?: string | null;
  /** ISO tarih (YYYY-MM-DD veya tam ISO) */
  date: string;
  /** Saat opsiyonel (HH:mm) */
  time?: string | null;
  /** Karşı taraf adı (üst satır) */
  counterparty?: string | null;
  /** Karşı taraf alt bilgi (parantez içinde, IBAN/ref vb.) */
  counterpartySub?: string | null;
  /** Pozitif tutar — type ile birlikte yorumlanır */
  amount: number;
  /** Para birimi sembolü/kod (örn 'TRY', 'EUR') */
  currency: string;
  /** debit = borç (kırmızı −) · credit = alacak (yeşil +) */
  type: 'debit' | 'credit';
  /** Kümülatif bakiye (mutlak değer + ba ayrı) */
  balance: number;
  /** Borç satırı (fatura): tutarın içindeki KDV — verilirse KDV sütunu açılır */
  tax?: number | null;
  /** KDV oranı (%) — KDV hücresinin altında */
  taxRate?: number | null;
  /** İndirim sütunu metni (showDiscount iken; "−10,00 TRY" ya da "%5,0") */
  discountText?: string;
  /** 'discount' = ekstre indirimi satırı: tutar yalnız İndirim sütununda, toplam alacağa girmez */
  kind?: 'discount';
  /** Borç satırının fatura indirimi (tutar, layout 'apple' hesap satırı için) */
  discountAmount?: number | null;
  /** İş durumu rozeti ('apple'): "Üretimde" / "Teslim edildi" — verilirse belge türü etiketinin yerine çizilir */
  production?: 'production' | 'delivered' | null;
}

/** İş kalemi. qty/unitPrice/amount verilirse 'apple' düzeni adet × fiyat ve kalem tutarını ayrı sütunda çizer. */
export interface CariItem {
  text: string;
  sub?: string | null;
  qty?: number | null;
  unitPrice?: number | null;
  /** Kalemin indirimsiz, KDV hariç tutarı */
  amount?: number | null;
}

export interface CariStatementInput {
  /** Belge başlığı: "Cari Hesap Ekstresi" gibi (header logo sağındaki yerde de yazar) */
  documentTitle?: string;
  /** Dönem başı / sonu (ISO YYYY-MM-DD), null → "Tüm dönem" */
  periodFrom?: string | null;
  periodTo?: string | null;
  /** Lab bilgisi — sağ üst logo + alt metinler */
  lab: {
    name: string;
    logoUrl?: string | null;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    taxNo?: string | null;
  };
  /** Cari sahibi (klinik / tedarikçi) — sol kart */
  holder: {
    name: string;
    addressLines?: (string | null | undefined)[];
    taxNo?: string | null;
    taxOffice?: string | null;
    phone?: string | null;
    email?: string | null;
    iban?: string | null;
  };
  /** Açılış bakiyesi — varsa Hesap Özeti'nde gösterilir (genelde 0) */
  openingBalance?: number;
  /** Kapanış bakiyesi — net cari */
  closingBalance: number;
  /** Para birimi (genelde TRY) */
  currency: string;
  /** Hareketler — eskiden yeniye, balance running */
  lines: CariLine[];
  /** Footer copyright metni (default: lab.name + yıl) */
  copyright?: string;
  /**
   * Belge cari hesap DEĞİLSE (ör. personel hesap dökümü) borç/alacak dili
   * yanıltıcı olur — lab çalışana "borçlu" değildir, ödemiştir. Bu alanlar
   * verilmezse klinik/tedarikçi ekstresi olduğu gibi kalır.
   */
  labels?: {
    opening?: string;
    debit?:   string;
    credit?:  string;
    closing?: string;
    /** Kapanış altındaki açıklama; boş string verilirse hiç yazılmaz. */
    closingHint?: string;
    /**
     * Üçüncü sütunun başlığı. Verilmezse "Karşı Taraf" (tedarikçi/personel).
     * Klinik ekstresi "Açıklama" verir: o sütunda hasta + sipariş no ya da
     * tahsilat yöntemi yazar, karşı taraf zaten klinik.
     */
    party?: string;
  };
  /**
   * Faturaların KDV dökümü (klinik ekstresi). Verilirse tabloda KDV sütunu ve
   * altında "Ara Toplam (KDV hariç) + KDV = Genel Toplam" kutusu çizilir.
   * Verilmezse (tedarikçi/personel/makbuz) belge olduğu gibi kalır.
   */
  vatSummary?: { net: number; tax: number; total: number } | null;
  /** Özet çubuğu toplamları — satırlar süzülmüşse (ör. tahsilat gizli) tüm hareketin toplamı */
  summaryTotals?: { debit: number; credit: number } | null;
  /** İndirim sütunu (klinik ekstresi, yalnız istenince). Verilmezse belge olduğu gibi kalır. */
  showDiscount?: boolean;
  /** Ekstre indirimlerinin toplamı — özet çubuğunda "İndirimler" (showDiscount iken, > 0 ise) */
  discountTotal?: number;
  /** 'ledger' (varsayılan) = pozitif bakiye kırmızı/borç · 'neutral' = nötr ink */
  balanceTone?: 'ledger' | 'neutral';
  /** Borç/Alacak (B/A) rozetlerini ve alt lejantı gizle */
  hideBaBadges?: boolean;
  /**
   * Marka çubuğunun rengi. Verilmezse koyu mürekkep (ink-900) kullanılır.
   * Panel accent'i geçilirken dikkat: lab paneli safran (#F5C24B) ve üzerine
   * beyaz metin okunmaz — açık tonlarda koyu metin gerekir.
   */
  accentColor?: string;
  /**
   * Antetin altında belirgin bant (ör. "Ön ekstre — onay bekliyor"). Verilmezse belge değişmez.
   */
  notice?: { title: string; text?: string } | null;
  /** 'apple': büyük kapanış bakiyesinin altına küçük açıklama (ör. "₺26.400 üretimde, henüz kesinleşmedi") */
  heroNote?: string | null;
  /**
   * Hesap Özeti yanında onay karekodu kutusu (4. sütun). qrSvg güvenilir, yerelde üretilmiş SVG'dir
   * (modules/orders/lib/qrSvg.ts) ve kaçışsız basılır. Verilmezse belge değişmez.
   */
  approve?: { qrSvg?: string; url: string; caption: string } | null;
  /** Hesap Özeti'nde açılış bakiyesi satırını gizle (ör. hekime özel kapsamda açılış yok). */
  hideOpening?: boolean;
  /**
   * Kâğıt görünümü: araç çubuğu yok, sayfa çerçevesiz/beyaz ve yazdırma sıkılaştırmaları ekranda da
   * geçerli. html2canvas dosya yolu (core/print/exportHtmlPdf) @media print uygulamaz; bu olmadan
   * araç çubuğu ve gri zemin PDF'e girer. Ayrıca satır şeridi inset box-shadow yerine kenarlıkla
   * çizilir (html2canvas inset gölgeyi bazı dilimlerde tüm hücreyi boyayarak çiziyor).
   * Verilmezse belge değişmez.
   */
  paper?: boolean;
  /**
   * İş dökümü (tek, kesinleşmiş faturanın dökümü): açık cari bakiye gibi okunmasın diye kapanış kartı,
   * Bakiye sütunu, B/A işaretleri ve lejantı, "Toplam Alacak" ve "Kapanış bakiyesi" çizilmez; özet başlığı
   * "Fatura Özeti" olur; periodFrom = periodTo ise dönem tek gün yazılır. Verilmezse belge değişmez.
   */
  workBreakdown?: boolean;
  /**
   * 'apple' = kompakt, sade düzen (buildAppleStatementHtml): fatura başına tek satır, kalemler satır
   * içinde, toplamın altında "tutar − indirim + KDV" hesabı. Verilmezse klasik belge bit bit aynı kalır.
   */
  layout?: 'classic' | 'apple';
}

/** Bir hex rengin üzerine beyaz mı siyah mı metin geleceğini luminance ile seçer. */
function readableOn(hex: string): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return lum > 0.45 ? '#0A0A0A' : '#FFFFFF';
}

function esc(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtMoney(n: number, currency: string, opts: { sign?: boolean } = {}): string {
  const abs = Math.abs(n).toLocaleString(printLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = opts.sign ? (n > 0 ? '+ ' : n < 0 ? '− ' : '') : '';
  return `${sign}${abs} ${currency}`;
}

function fmtDate(iso: string): string {
  if (!iso) return '—';
  const d = iso.includes('T') ? new Date(iso) : new Date(iso + 'T00:00:00');
  return d.toLocaleDateString(printLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function fmtDateLong(iso?: string | null): string {
  if (!iso) return '—';
  const d = iso.includes('T') ? new Date(iso) : new Date(iso + 'T00:00:00');
  return d.toLocaleDateString(printLocale(), { day: '2-digit', month: 'short', year: 'numeric' });
}

// Eklemeli seçeneklerin stilleri — yalnız seçenek verilince <style> sonuna eklenir.
const PAPER_CSS = `
  /* paper: ekranda da kâğıt (html2canvas @media print uygulamaz) */
  .toolbar { display: none !important; }
  body { background: #FFFFFF; }
  .page { max-width: none; margin: 0; border: none; border-radius: 0; box-shadow: none; }
  .table-wrap { padding: 0 12px; }
  thead th { padding-inline: 8px; }
  tbody td { padding-inline: 8px; }
  td.date-cell { padding-inline-start: 10px; }
  /* A4'te sabit sütunlar dar tutulur ki açıklama sütunu sıkışmasın (2026-11-18: "yazılar
     2.-3. satıra atmış" — eski 128/88/120/92/120px açıklamaya ~60px bırakıyordu). */
  td.t-id { width: 108px; }
  td.date-cell { width: 74px; }
  td.money-cell { width: 100px; font-size: 11px; }
  td.vat-cell { width: 68px; }
  td.balance-cell { width: 98px; }
  thead th { letter-spacing: 0.6px; }
  .party-sub { word-break: normal; overflow-wrap: anywhere; }
`;
const NOTICE_CSS = `
  .notice-band {
    margin: 0; padding: 12px 36px;
    background: #FFF7E0; border-bottom: 1px solid #F1D48A;
  }
  .notice-title { font-size: 12px; font-weight: 700; color: #7A5200; letter-spacing: 0.1px; }
  .notice-text { font-size: 10.5px; color: #7A5200; margin-top: 2px; }
`;
const APPROVE_CSS = `
  /* 4 sütun: kenar boşlukları kısılır ki Hesap Özeti satırları kırılmasın */
  .info-col { padding: 20px 16px; }
  .info-col:first-child { padding-inline-start: 24px; }
  .approve-col { text-align: center; padding-inline: 12px 20px !important; }
  .approve-qr svg { width: 104px; height: 104px; display: block; margin: 0 auto; }
  .approve-caption { font-size: 9.5px; font-weight: 600; color: var(--ink-700); margin-top: 6px; line-height: 1.4; }
  .approve-url { font-size: 8px; color: var(--ink-400); margin-top: 3px; word-break: break-all; line-height: 1.3; }
`;

export function buildCariStatementHtml(input: CariStatementInput): string {
  if (input.layout === 'apple') return buildAppleStatementHtml(input);
  const docTitle = input.documentTitle ?? 'Cari Hesap Ekstresi';
  const opening = input.openingBalance ?? 0;
  const closing = input.closingBalance;
  const currency = input.currency || 'TRY';
  const wb = input.workBreakdown === true;
  const period =
    wb && input.periodFrom && input.periodFrom === input.periodTo
      ? fmtDateLong(input.periodFrom)
      : input.periodFrom && input.periodTo
      ? `${fmtDateLong(input.periodFrom)} – ${fmtDateLong(input.periodTo)}`
      : input.periodFrom
        ? `${fmtDateLong(input.periodFrom)} ve sonrası`
        : input.periodTo
          ? `${fmtDateLong(input.periodTo)} ve öncesi`
          : 'Tüm dönem';

  const L = input.labels ?? {};
  const neutralTone = input.balanceTone === 'neutral';
  const hideBa = input.hideBaBadges === true || wb;
  // KDV sütunu yalnız KDV dökümü verilen belgede (müşteri ekstresi)
  const showVat = !!input.vatSummary;
  // İndirim sütunu yalnız istenince (klinik ekstresi); kapalıyken bütün parçalar ''
  const showDiscount = input.showDiscount === true;
  const discSum = Number(input.discountTotal) || 0;
  const showDiscSum = showDiscount && discSum > 0.004;
  const addressLines = (input.holder.addressLines ?? []).filter(Boolean) as string[];
  const yearNow = new Date().getFullYear();
  const copyrightText = input.copyright ?? `© ${esc(input.lab.name)} ${yearNow}`;
  // Eklemeli seçenekler: verilmezse her parça '' → mevcut belgeler bit bit aynı.
  const notice = input.notice ?? null;
  const approve = input.approve ?? null;
  const hideOpening = input.hideOpening === true;
  const paper = input.paper === true;
  const extraCss = (paper ? PAPER_CSS : '') + (notice ? NOTICE_CSS : '') + (approve ? APPROVE_CSS : '');

  // Toplam Borç / Alacak (mali müşavir özet kutusu için)
  const totalDebit  = input.summaryTotals?.debit  ?? input.lines.reduce((s, l) => s + (l.type === 'debit'  ? l.amount : 0), 0);
  const totalCredit = input.summaryTotals?.credit ?? input.lines.reduce((s, l) => s + (l.type === 'credit' && l.kind !== 'discount' ? l.amount : 0), 0);
  const closingBa   = closing > 0.01 ? 'B' : closing < -0.01 ? 'A' : '—';

  const rowsHtml = input.lines
    .map((l) => {
      const isCredit = l.type === 'credit';
      const borderColor = isCredit ? '#2D9A6B' : '#D94B4B';
      const moneyColor = isCredit ? '#2D9A6B' : '#D94B4B';
      const moneyText = fmtMoney(isCredit ? l.amount : -l.amount, l.currency || currency, { sign: true });
      const balText = fmtMoney(Math.abs(l.balance), l.currency || currency);
      const baFlag = hideBa ? '' : (l.balance > 0.01 ? 'B' : l.balance < -0.01 ? 'A' : '—');
      return `<tr>
        <td class="t-id">
          ${l.refNo ? `<div class="t-id-row"><strong>${esc(l.refNo)}</strong></div>` : ''}
          ${l.reference ? `<div class="ref-row"><span class="ref-tag">${esc(l.reference)}</span></div>` : ''}
        </td>
        <td class="date-cell" style="${paper ? `border-inline-start:3px solid ${borderColor}` : `box-shadow:inset 3px 0 0 ${borderColor}`}">
          <div class="date-text">${fmtDate(l.date)}</div>
          ${l.time ? `<div class="time-text">${esc(l.time)}</div>` : ''}
        </td>
        <td class="party-cell">
          <div class="party-name">${esc(l.counterparty ?? '')}</div>
          ${l.counterpartySub ? `<div class="party-sub">${esc(l.counterpartySub)}</div>` : ''}
          ${l.items && l.items.length ? `<div class="item-list">${l.items.map(it => `<div class="item"><div class="item-text">${esc(it.text)}</div>${it.sub ? `<div class="item-sub">${esc(it.sub)}</div>` : ''}</div>`).join('')}</div>` : ''}
        </td>
        <td class="money-cell" style="color:${moneyColor}">${l.kind === 'discount' ? '' : esc(moneyText)}</td>
        ${showVat ? `<td class="vat-cell">${(l.tax ?? 0) > 0
          ? `<div class="vat-num">${esc(fmtMoney(l.tax ?? 0, l.currency || currency))}</div>${(l.taxRate ?? 0) > 0 ? `<div class="vat-rate">%${esc(l.taxRate)}</div>` : ''}`
          : '<span class="vat-none">—</span>'}</td>` : ''}${cariDiscountTd(showDiscount, l.discountText)}
${wb ? '' : `        <td class="balance-cell">
          <div class="balance-num">${esc(balText)}</div>
          <div class="ba-flag">${baFlag}</div>
        </td>
`}      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html ${htmlAttrs()}>
<head>
<meta charset="utf-8">
<!-- Pop-up penceresi uygulamanın CSS'ini miras almaz; tasarım dilinin display
     fontu (Inter Tight 300) burada ayrıca yüklenmeli. Font gelmezse Inter'e,
     o da yoksa sistem fontuna düşer — belge yine okunur kalır. -->
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Inter+Tight:wght@300;400;500&display=swap" rel="stylesheet">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(docTitle)} — ${esc(input.holder.name)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  :root {
    --ink-900: #0B1220;
    /* DS ink skalasi (core/theme/dsTokens.ts) */
    --ink-700: #2C2C2C;
    --ink-500: #6B6B6B;
    --ink-400: #9A9A9A;
    --ink-300: #D4D4D4;
    --line:    #EAEAEA;
    --line-2:  #F5F5F5;
    --bg:      #F8F9FB;
    --paper:   #FFFFFF;
    --accent:  #0B1220;
    --debit:   #D94B4B;
    --credit:  #2D9A6B;
  }
  body {
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
    background: var(--bg);
    color: var(--ink-900);
    font-size: 11px;
    /* Apple tipografi: kucuk metinde leading genis, tracking hafif pozitif */
    line-height: 1.55;
    letter-spacing: 0.08px;
    -webkit-font-smoothing: antialiased;
    font-optical-sizing: auto;
  }

  /* Tasarim dili: display baslıklar Inter Tight Light (300) + negatif tracking.
     Tracking boyuta gore degisir — buyudukce daha negatif (Apple §15). */
  .display {
    font-family: 'Inter Tight', 'Inter', -apple-system, system-ui, sans-serif;
    font-weight: 300;
    letter-spacing: -0.02em;
    line-height: 1.1;
  }

  /* Pop-up toolbar */
  .toolbar {
    position: fixed; top: 0; left: 0; right: 0; z-index: 100;
    display: flex; align-items: center; gap: 12px;
    padding: 10px 20px; background: var(--ink-900); color: #fff;
    border-bottom: 1px solid rgba(255,255,255,0.08);
  }
  .toolbar .title { flex: 1; font-size: 13px; font-weight: 500; letter-spacing: -0.1px; }
  .toolbar button {
    padding: 7px 18px; border-radius: 6px; border: none; cursor: pointer;
    font-size: 12px; font-weight: 600; letter-spacing: -0.1px;
  }
  .toolbar .btn-print { background: #FFFFFF; color: var(--ink-900); }
  .toolbar .btn-close { background: rgba(255,255,255,0.10); color: #FFFFFF; }

  @media print {
    .toolbar { display: none !important; }
    body { background: #FFFFFF; }
    .page { box-shadow: none !important; margin: 0 !important; border: none !important; }
  }

  .page {
    max-width: 880px;
    margin: 64px auto 32px;
    background: var(--paper);
    padding: 0;
    border-radius: 18px;
    overflow: hidden;
    box-shadow: 0 1px 0 rgba(10,10,10,0.03), 0 12px 32px rgba(10,10,10,0.06);
    border: 1px solid var(--line);
  }

  /* ───── Brand bar (top, accent strip) ───── */
  /* Logo KENDİ renkleriyle basılır. Önce brightness(0)+invert(1) ile tek renge
     zorlanıyordu; çok renkli logolarda (lacivert işaret + gri yazı) her şey düz
     beyaz siluete dönüp marka tanınmaz oluyordu. Bunun yerine logo beyaz bir
     çipin üzerine oturur — böylece marka çubuğu hangi renk olursa olsun okunur. */

  /* ───── Document title ───── */
  /* Siyah marka seridi kaldirildi: belgenin en ustunde genis bir renk
     bandi, antetli kagit gelenegine uymuyordu ve logonun kendi renklerini
     bogayordu. Logo artik dogrudan kagit uzerinde ve BUYUK. */
  .brand-head { margin-bottom: 18px; }
  .brand-head img { height: 46px; max-width: 280px; object-fit: contain; display: block; }
  .brand-head .brand-text { font-size: 17px; font-weight: 700; letter-spacing: -0.2px; }
  .brand-head .brand-sub { font-size: 9.5px; color: var(--ink-400);
                           letter-spacing: 0.6px; margin-top: 5px; }
  .title-block {
    padding: 32px 36px 20px;
    display: flex; justify-content: space-between; align-items: flex-end;
    border-bottom: 1px solid var(--line);
  }
  .doc-name {
    font-size: 9.5px; font-weight: 700; letter-spacing: 1.4px;
    text-transform: uppercase; color: var(--ink-500);
    margin-bottom: 6px;
  }
  .doc-title-main {
    font-family: 'Inter Tight', 'Inter', -apple-system, system-ui, sans-serif;
    font-size: 26px; font-weight: 300; letter-spacing: -0.6px; line-height: 1.15;
    color: var(--ink-900); line-height: 1.2;
  }
  .doc-meta {
    text-align: end;
    font-size: 10px; color: var(--ink-400); line-height: 1.6;
  }
  .doc-meta .lbl {
    font-size: 9px; font-weight: 700; letter-spacing: 0.8px;
    text-transform: uppercase; color: var(--ink-500);
  }
  .doc-meta .val { font-size: 11px; color: var(--ink-900); font-weight: 500; }

  /* ───── Info grid (3 columns) ───── */
  .info-grid {
    display: grid; grid-template-columns: 1.2fr 1fr 1fr;
    border-bottom: 1px solid var(--line);
  }
  .info-col {
    padding: 22px 24px;
    border-inline-end: 1px solid var(--line);
  }
  .info-col:last-child { border-inline-end: none; }
  .info-col:first-child { padding-inline-start: 36px; }
  .info-col:last-child  { padding-inline-end: 36px; }

  .info-eyebrow {
    font-size: 9px; font-weight: 700; letter-spacing: 1.2px;
    text-transform: uppercase; color: var(--ink-500);
    margin-bottom: 10px;
  }
  .holder-name {
    font-size: 14px; font-weight: 600; color: var(--ink-900);
    letter-spacing: -0.2px; margin-bottom: 6px;
  }
  .muted-line { font-size: 10.5px; color: var(--ink-500); line-height: 1.6; }

  .kv-row {
    display: flex; justify-content: space-between; align-items: baseline;
    font-size: 10.5px; padding: 4px 0;
    border-bottom: 1px dashed var(--line-2);
  }
  .kv-row:last-child { border-bottom: none; }
  .kv-label { color: var(--ink-500); }
  .kv-value { color: var(--ink-900); font-weight: 500; font-variant-numeric: tabular-nums; }
  .kv-value.lg { font-size: 13px; font-weight: 700; }
  .kv-value.credit { color: var(--credit); }
  .kv-value.debit  { color: var(--debit); }

  /* ───── Transactions table ───── */
  .table-wrap { padding: 0 36px; }

  table { width: 100%; border-collapse: collapse; margin-top: 4px; }

  thead th {
    text-align: start;
    font-size: 9px; font-weight: 700; color: var(--ink-500);
    letter-spacing: 1.2px; text-transform: uppercase;
    padding: 18px 12px 10px;
    border-bottom: 2px solid var(--ink-900);
  }
  thead th.num { text-align: end; }
  thead th .pos { color: var(--credit); }
  thead th .neg { color: var(--debit); }

  tbody td {
    padding: 14px 12px;
    border-bottom: 1px solid var(--line-2);
    vertical-align: top;
    font-size: 11px; color: var(--ink-700);
  }
  tbody tr:last-child td { border-bottom: 1px solid var(--line); }

  /* Belge sütunu dar (kullanıcı: "belge sütununun eni azalsın, diğer sütunlar sığsın")
     ama numara ve etiket TEK SATIR: en uzunlar ölçüldü — "Makbuz #7FA25EF7" 98px,
     "Tahsilat (Havale / EFT)" etiketi 106px; 128px sütun ikisini de sığdırır. */
  td.t-id { width: 128px; padding-inline-end: 8px; }
  .t-id-row {
    display: flex; gap: 10px; align-items: baseline;
    font-size: 11px; color: var(--ink-900); margin-bottom: 4px;
  }
  .t-id-label {
    font-size: 9px; font-weight: 700; letter-spacing: 0.8px;
    text-transform: uppercase; color: var(--ink-400);
    min-width: 60px;
  }
  .t-id-row strong { font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .ref-row { margin-top: 4px; }
  .ref-tag {
    display: inline-block; padding: 2px 8px; white-space: nowrap;
    background: var(--line-2); border-radius: 3px;
    font-size: 9.5px; font-weight: 500; color: var(--ink-700);
    letter-spacing: 0.1px;
  }

  td.date-cell {
    width: 88px; padding-inline-start: 14px;
    font-size: 11px; color: var(--ink-700);
  }
  .date-text { font-weight: 600; color: var(--ink-900); font-variant-numeric: tabular-nums; }
  .time-text { color: var(--ink-400); margin-top: 2px; font-size: 10px; }

  td.party-cell { font-size: 11px; color: var(--ink-900); }
  /* Ayrıntılı PDF: fatura altındaki iş kalemleri */
  .item-list { margin-top: 6px; border-inline-start: 2px solid var(--line); padding-inline-start: 8px; }
  .item-list .item { padding: 2px 0; }
  .item-list .item + .item { border-top: 1px dashed var(--line-2); margin-top: 2px; padding-top: 4px; }
  .item-text { font-size: 10.5px; color: var(--ink-700); }
  .item-sub { font-size: 9.5px; color: var(--ink-500); margin-top: 1px; }
  .party-name { font-weight: 500; }
  .party-sub {
    color: var(--ink-400); margin-top: 2px;
    font-size: 10px; word-break: break-all;
    font-variant-numeric: tabular-nums;
  }

  td.money-cell {
    width: 120px; text-align: end;
    font-variant-numeric: tabular-nums;
    font-weight: 600; font-size: 12px;
    letter-spacing: -0.1px;
  }
  td.vat-cell {
    width: 92px; text-align: end;
    font-variant-numeric: tabular-nums; color: var(--ink-700);
  }
  .vat-num { font-size: 11px; font-weight: 500; }
  .vat-rate { font-size: 9px; color: var(--ink-400); margin-top: 2px; }
  .vat-none { color: var(--ink-300); }
  .vat-summary {
    margin: 18px 36px 0 auto; width: 320px;
    border: 1px solid var(--line); border-radius: 6px;
    padding: 12px 14px; background: var(--paper);
  }
  .vat-summary .vat-title {
    font-size: 9px; font-weight: 700; letter-spacing: 1.2px;
    text-transform: uppercase; color: var(--ink-500); margin-bottom: 8px;
  }
  .vat-summary .vat-row {
    display: flex; justify-content: space-between; align-items: baseline;
    font-size: 11px; color: var(--ink-700); padding: 3px 0;
    font-variant-numeric: tabular-nums;
  }
  .vat-summary .vat-row.total {
    border-top: 1px solid var(--line); margin-top: 4px; padding-top: 7px;
    font-size: 12.5px; font-weight: 700; color: var(--ink-900);
  }
  td.balance-cell {
    width: 120px; text-align: end;
    font-variant-numeric: tabular-nums; color: var(--ink-900);
  }
  /* A4 yazdırılabilir alanı (~182mm) ekrandaki 880px sayfadan dar: kenar ve hücre
     boşlukları kısılır ki KDV sütunuyla birlikte tüm sütunlar sığsın. (Tablo
     kurallarından SONRA durmalı — öncesindeki @media print bloğu bunları ezemez.) */
  @media print {
    .table-wrap { padding: 0 12px; }
    thead th { padding-inline: 8px; }
    tbody td { padding-inline: 8px; }
    td.date-cell { padding-inline-start: 10px; }
    /* A4'te sabit sütunlar dar tutulur ki açıklama sütunu sıkışmasın (2026-11-18: "yazılar
       2.-3. satıra atmış" — eski 128/88/120/92/120px açıklamaya ~60px bırakıyordu). */
    td.t-id { width: 108px; }
    td.date-cell { width: 74px; }
    td.money-cell { width: 100px; font-size: 11px; }
    td.vat-cell { width: 68px; }
    td.balance-cell { width: 98px; }
    thead th { letter-spacing: 0.6px; }
    .party-sub { word-break: normal; overflow-wrap: anywhere; }
  }
  .balance-num { font-size: 12px; font-weight: 600; }
  .ba-flag {
    display: inline-block; margin-top: 4px;
    padding: 1px 6px; border-radius: 2px;
    font-size: 9px; font-weight: 700; letter-spacing: 0.4px;
    background: var(--line-2); color: var(--ink-500);
  }

  /* ───── Summary footer row ───── */
  .summary-bar {
    margin: 0 36px;
    border-top: 2px solid var(--ink-900);
    padding: 16px 0 0;
    display: grid;
    grid-template-columns: 1fr auto auto auto;
    gap: 32px; align-items: baseline;
  }
  .summary-bar .lbl {
    font-size: 9px; font-weight: 700; letter-spacing: 1.2px;
    text-transform: uppercase; color: var(--ink-500);
  }
  .summary-bar .num {
    font-size: 14px; font-weight: 700; color: var(--ink-900);
    font-variant-numeric: tabular-nums; margin-top: 4px;
  }
  .summary-bar .num.credit { color: var(--credit); }
  .summary-bar .num.debit  { color: var(--debit); }

  /* ───── Footer ───── */
  .footer {
    padding: 22px 36px 28px;
    display: flex; justify-content: space-between; align-items: center;
    font-size: 9.5px; color: var(--ink-400);
    letter-spacing: 0.2px;
    border-top: 1px solid var(--line);
    margin-top: 24px;
  }
  .footer .legend { color: var(--ink-500); }
  .footer strong { color: var(--ink-900); font-weight: 600; }
${extraCss}</style>
</head>
<body>

${paper ? '' : `<div class="toolbar">
  <span class="title">${esc(docTitle)} · ${esc(input.holder.name)}</span>
  <button class="btn-print" onclick="window.print()">${autoT('Yazdır / PDF Kaydet')}</button>
  <button class="btn-close" onclick="window.close()">${autoT('Kapat')}</button>
</div>
`}
<div class="page">
  <!-- Brand strip -->
  <!-- Document title block -->
  <div class="title-block">
    <div>
      <div class="brand-head">
        ${input.lab.logoUrl
          ? `<img src="${esc(input.lab.logoUrl)}" alt="${esc(input.lab.name)}" />`
          : `<div class="brand-text">${esc(input.lab.name)}</div>`}
        ${input.lab.taxNo ? `<div class="brand-sub">VKN ${esc(input.lab.taxNo)}</div>` : ''}
      </div>
      <div class="doc-name">${esc(docTitle)}</div>
      <div class="doc-title-main">${esc(input.holder.name)}</div>
    </div>
    <div class="doc-meta">
      <div class="lbl">${autoT('Dönem')}</div>
      <div class="val">${esc(period)}</div>
      <div class="lbl" style="margin-top:8px">${autoT('Düzenlenme')}</div>
      <div class="val">${new Date().toLocaleDateString(printLocale(), { day: '2-digit', month: 'long', year: 'numeric' })}</div>
    </div>
  </div>

${notice ? `  <div class="notice-band">
    <div class="notice-title">${esc(notice.title)}</div>
    ${notice.text ? `<div class="notice-text">${esc(notice.text)}</div>` : ''}
  </div>
` : ''}  <!-- Info grid (3 columns) -->
  <div class="info-grid"${approve ? ' style="grid-template-columns:1fr 1.15fr 1fr 136px"' : wb ? ' style="grid-template-columns:1.2fr 1fr"' : ''}>
    <div class="info-col">
      <div class="info-eyebrow">Cari Bilgileri</div>
      <div class="holder-name">${esc(input.holder.name)}</div>
      ${addressLines.map(l => `<div class="muted-line">${esc(l)}</div>`).join('')}
      ${input.holder.phone ? `<div class="muted-line">${esc(input.holder.phone)}</div>` : ''}
      ${input.holder.email ? `<div class="muted-line">${esc(input.holder.email)}</div>` : ''}
      ${input.holder.taxNo ? `<div class="muted-line" style="margin-top:6px"><strong style="color:var(--ink-700)">VKN</strong> ${esc(input.holder.taxNo)}</div>` : ''}
      ${input.holder.taxOffice ? `<div class="muted-line"><strong style="color:var(--ink-700)">V.D.</strong> ${esc(input.holder.taxOffice)}</div>` : ''}
      ${input.holder.iban ? `<div class="muted-line"><strong style="color:var(--ink-700)">IBAN</strong> ${esc(input.holder.iban)}</div>` : ''}
    </div>

    <div class="info-col">
      <div class="info-eyebrow">${wb ? autoT('Fatura Özeti') : autoT('Hesap Özeti')}</div>
${hideOpening ? '' : `      <div class="kv-row"><span class="kv-label">${esc(L.opening ?? 'Açılış Bakiyesi')}</span><span class="kv-value">${fmtMoney(opening, currency)}</span></div>
`}      <div class="kv-row"><span class="kv-label">${esc(L.debit ?? 'Toplam Borç')}</span><span class="kv-value debit">${fmtMoney(totalDebit, currency)}</span></div>
${wb ? '' : `      <div class="kv-row"><span class="kv-label">${esc(L.credit ?? 'Toplam Alacak')}</span><span class="kv-value credit">${fmtMoney(totalCredit, currency)}</span></div>
`}      <div class="kv-row"><span class="kv-label">Hareket</span><span class="kv-value">${input.lines.length}</span></div>
    </div>

${wb ? '' : `    <div class="info-col">
      <div class="info-eyebrow">${esc(L.closing ?? 'Kapanış Bakiyesi')}</div>
      <div class="kv-value lg ${neutralTone ? '' : (closing > 0.01 ? 'debit' : closing < -0.01 ? 'credit' : '')}" style="font-family:'Inter Tight','Inter',system-ui,sans-serif; font-weight:300; font-size:30px; letter-spacing:-0.9px; line-height:1.1;">${fmtMoney(Math.abs(closing), currency)}</div>
      <div class="muted-line" style="margin-top:4px">
        ${L.closingHint !== undefined ? esc(L.closingHint) : (closing > 0.01 ? autoT('Borç bakiyesi (B)') : closing < -0.01 ? autoT('Alacak bakiyesi (A)') : autoT('Hesap eşit'))}
      </div>
      <div class="muted-line" style="margin-top:10px"><strong style="color:var(--ink-700)">Para Birimi</strong> ${esc(currency)}</div>
    </div>
`}${approve ? `
    <div class="info-col approve-col">
      ${approve.qrSvg ? `<div class="approve-qr">${approve.qrSvg}</div>` : ''}
      <div class="approve-caption">${esc(approve.caption)}</div>
      <div class="approve-url">${esc(approve.url)}</div>
    </div>
` : ''}  </div>

  <!-- Transactions -->
  <div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th>${autoT('Belge / Referans')}</th>
          <th>${autoT('Tarih')}</th>
          <th>${L.party !== undefined ? esc(L.party) : autoT('Karşı Taraf')}</th>
          <th class="num">${showVat ? autoT('Tutar (KDV hariç)') : autoT('Tutar')} <span class="pos">(+)</span> <span class="neg">(−)</span></th>
          ${showVat ? `<th class="num">${autoT('KDV')}</th>` : ''}${cariDiscountTh(showDiscount, autoT('İndirim'))}
${wb ? '' : `          <th class="num">${autoT('Bakiye')}</th>
`}        </tr>
      </thead>
      <tbody>
        ${rowsHtml || `<tr><td colspan="${(showVat ? 6 : 5) + (showDiscount ? 1 : 0) - (wb ? 1 : 0)}" style="text-align:center;color:var(--ink-400);padding:40px;font-style:italic">${autoT('Bu dönemde hareket bulunmuyor.')}</td></tr>`}
      </tbody>
    </table>
  </div>

  ${input.vatSummary ? `<!-- KDV dökümü: KDV hariç + KDV = genel toplam -->
  <div class="vat-summary">
    <div class="vat-title">${autoT('Faturaların KDV dökümü')}</div>
    <div class="vat-row"><span>${autoT('Ara Toplam (KDV hariç)')}</span><span>${fmtMoney(input.vatSummary.net, currency)}</span></div>
    <div class="vat-row"><span>${autoT('KDV Toplamı')}</span><span>${fmtMoney(input.vatSummary.tax, currency)}</span></div>
    <div class="vat-row total"><span>${autoT('Genel Toplam (KDV dahil)')}</span><span>${fmtMoney(input.vatSummary.total, currency)}</span></div>
  </div>` : ''}

  <!-- Summary bar -->
  <div class="summary-bar"${wb ? ` style="grid-template-columns:1fr auto${showDiscSum ? ' auto' : ''}"` : showDiscSum ? ' style="grid-template-columns:1fr auto auto auto auto"' : ''}>
    <div>
      <div class="lbl">${autoT('Toplam')}</div>
      <div class="num" style="font-size:11px;font-weight:600;color:var(--ink-500);">${input.lines.length} hareket</div>
    </div>
    <div>
      <div class="lbl">${esc(L.debit ?? 'Toplam Borç')}</div>
      <div class="num debit">${fmtMoney(totalDebit, currency)}</div>
    </div>${wb ? '' : `
    <div>
      <div class="lbl">${esc(L.credit ?? 'Toplam Alacak')}</div>
      <div class="num credit">${fmtMoney(totalCredit, currency)}</div>
    </div>`}${cariDiscountSummaryRow(showDiscSum, autoT('İndirimler'), esc(fmtMoney(-discSum, currency, { sign: true })))}${wb ? '' : `
    <div>
      <div class="lbl">${esc(L.closing ?? 'Kapanış Bakiyesi')}${hideBa ? '' : ` (${closingBa})`}</div>
      <div class="num ${closing > 0.01 ? 'debit' : closing < -0.01 ? 'credit' : ''}">${fmtMoney(Math.abs(closing), currency)}</div>
    </div>`}
  </div>

  <!-- Footer -->
  <div class="footer">
    <div class="legend">${hideBa ? '' : `<strong>B</strong> ${autoT('Borç bakiyesi')} · <strong>A</strong> ${autoT('Alacak bakiyesi')}`}</div>
    <div>${copyrightText} · Sayfa 1</div>
  </div>
</div>

</body>
</html>`;
}
