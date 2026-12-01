/**
 * Klinik özel fiyat listesi — "Dente" kart tasarımı (A4).
 *
 * Kaynak tasarım: Design canvas https://claude.ai/artifact/97cq7SxwHFJYoiyVygqCjG
 * ("D · Dente": DentevimS1/S2). Standart ve boş fiyat listeleri bu dosyayı
 * KULLANMAZ — yalnız klinik özel liste dalı (PriceListScreen →
 * buildPriceListPdfHtml, clinic verildiğinde).
 *
 * Neden sayfalar burada bölünüyor: üç PDF motoru var — masaüstü web
 * window.print, dar web/PWA html2canvas+jsPDF, native expo-print
 * (WKWebView). Native'de baskıdan önce ölçülecek bir DOM yok, html2canvas da
 * sayfa kırma bilmiyor. Bu yüzden HTML, açık A4 `.page` bloklarına bölünmüş
 * olarak üretilir: her motor yalnızca bu blokları sırayla basar/çizer.
 * Yükseklikler sabit ölçülü kromdan + satır başına tahmini satır sayısından
 * hesaplanır (tahmin bilerek biraz cömerttir; sayfa taşmaz).
 *
 * Saf modül: React Native / i18n import etmez (çeviri ve tarih dili
 * dışarıdan verilir) → node'dan da çalıştırılıp test edilebilir.
 */

export type ClinicPdfService = {
  id: string;
  name: string;
  price: number;
  currency: string;
  price_type?: string | null;
  unit?: string | null;
};

export type ClinicPdfOverride = {
  customPrice: number | null;
  discountPercent: number | null;
  currency?: string | null;
};

export type ClinicPdfClinic = {
  name: string;
  address?: string | null;
  phone?: string | null;
  vkn?: string | null;
  tax_office?: string | null;
};

export interface ClinicPriceListInput {
  labName: string;
  labLogoUrl?: string | null;
  clinic: ClinicPdfClinic;
  /** Kategori sırasıyla, her biri kendi içinde sıralı hizmetler. */
  groups: { category: string; services: ClinicPdfService[] }[];
  showPrices: boolean;
  /** Belgede basılan tek para birimi ('' = karışık). */
  docCurrency: string;
  /** Basılan tüm para birimleri (referans şeridi için). */
  usedCurrencies: string[];
  overrides?: Record<string, ClinicPdfOverride>;
  accent?: string;
  accentSoft?: string;
  title?: string;
  subtitle?: string;
  eyebrow?: string;
  footerText?: string;
  blankNote?: string;
  hideUnit?: boolean;
  /** Çeviri (autoT). Verilmezse metin olduğu gibi. */
  t?: (s: string) => string;
  /** Tarih dili (localeTag()). */
  locale?: string;
  /** Test için sabit tarih. */
  now?: Date;
  /** `<html>` lang + dir öznitelikleri (printLocale.htmlAttrs()). Varsayılan Türkçe/LTR. */
  htmlAttrs?: string;
}

/** Üretilen HTML'in sayfa bloklu (bu tasarım) olduğunu söyleyen işaret — PDF motorları buna bakar. */
export const PAGED_DOC_MARKER = 'data-paged-doc="1"';
export const isPagedDoc = (html: string) => html.includes(PAGED_DOC_MARKER);

// ── Ölçüler (CSS px, 96dpi) ─────────────────────────────────────────────
// Sayfa 210mm × 296mm: 297mm'lik tam sayfa yuvarlamada (1122.5px / 841.9pt)
// motorlarda boş bir son sayfa doğurabiliyor; 1mm pay bırakılır.
const PAGE_H = 1118;
const PAD_T = 48, PAD_B = 40, PAD_X = 48;
const INNER_W = 794 - PAD_X * 2;          // 698
const COL_GAP = 20;
const COL_W = (INNER_W - COL_GAP) / 2;    // 339
const ROW_GAP = 20;
const FOOTER_RESERVE = 28 + 10;           // çizgi + metin + asgari boşluk
const BODY_H = PAGE_H - PAD_T - PAD_B - FOOTER_RESERVE;

const CARD_BORDER = 2;
const CARD_HEAD = 50;
const ROW_MIN = 44;
const ROW_LH = 16.25;                      // 12.5px × 1.3
const ROW_PAD_X = 16;
const BAND_GAP = 12;

/** Ortalama karakter genişlikleri (biraz cömert: Inter yerine yedek font da sığsın). */
const CW = { name: 7.2, price: 9.2, unit: 6.8, head: 10, band: 7.6, clinicName: 11.4, clinicSub: 6.6, title: 25, val: 7.6, sub: 7.2 };

const lines = (text: string, charW: number, width: number) =>
  Math.max(1, Math.ceil((text.length * charW) / Math.max(40, width)));

const escape = (s: unknown) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const ccySymbol = (c?: string | null) =>
  c === 'EUR' ? '€' : c === 'USD' ? '$' : c === 'GBP' ? '£' : '₺';

const hexToRgb = (hex: string): [number, number, number] | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a: string, b: string, w: number) => {
  const x = hexToRgb(a), y = hexToRgb(b);
  if (!x || !y) return a;
  const c = x.map((v, i) => Math.round(v * (1 - w) + y[i] * w));
  return `#${c.map(v => v.toString(16).padStart(2, '0')).join('')}`;
};

/** A, B … Z, AA, AB … */
const letterFor = (i: number): string => {
  let s = '';
  let n = i;
  do { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1; } while (n >= 0);
  return s;
};

type PricePieces = { html: string; textLen: number; unitLen: number; extraLen: number };
type Item = { name: string; price: PricePieces; h: number };
type CardPiece = { kind: 'card'; letter: string; title: string; cont: boolean; items: Item[] };
type BandPiece = { kind: 'bands'; names: string[] };
type Piece = CardPiece | BandPiece;
type Row = { cols: Piece[][] };      // 1 veya 2 sütun

export function buildClinicPriceListHtml(input: ClinicPriceListInput): string {
  const t = input.t ?? ((s: string) => s);
  const locale = input.locale || 'tr-TR';
  const now = input.now ?? new Date();
  const { labName, labLogoUrl, clinic, groups, showPrices, overrides, hideUnit } = input;

  const accent = input.accent && hexToRgb(input.accent) ? input.accent : '#1F3F95';
  const isNavy = accent.toLowerCase() === '#1f3f95';
  // Lacivert paletinde tasarımın birebir tonları; diğer paletlerde accent'ten türetilir.
  const deep = isNavy ? '#1E2B57' : mix(accent, '#0B1020', 0.45);
  const soft = input.accentSoft && hexToRgb(input.accentSoft) ? input.accentSoft : mix(accent, '#FFFFFF', 0.9);

  const num = (n: number) => (Number(n) || 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 });
  const unitHtml = (u?: string | null) => (!hideUnit && u) ? ` <span class="u">/ ${escape(t(u))}</span>` : '';
  const unitLen = (u?: string | null) => (!hideUnit && u) ? t(u).length + 3 : 0;

  // ── Fiyat hücresi — eski builder'ın mantığıyla birebir ────────────────
  const priceOf = (sv: ClinicPdfService): PricePieces => {
    if (!showPrices) return { html: '<span class="ph">__________</span>', textLen: 10, unitLen: 0, extraLen: 0 };
    if (sv.price_type === 'percent') {
      const main = `%${num(sv.price)}`;
      return { html: `${escape(main)}${unitHtml(sv.unit)}`, textLen: main.length, unitLen: unitLen(sv.unit), extraLen: 0 };
    }
    const ov = overrides?.[sv.id];
    const base = Number(sv.price) || 0;
    let effective = base;
    let isCustom = false;
    if (ov) {
      if (ov.customPrice != null) { effective = Number(ov.customPrice) || 0; isCustom = true; }
      else if (ov.discountPercent != null) { effective = base * (1 - ov.discountPercent / 100); isCustom = true; }
    }
    if ((Number(effective) || 0) === 0) return { html: '—', textLen: 1, unitLen: 0, extraLen: 0 };
    // Para birimi override'ın kendi para biriminden gelir.
    const sym = ccySymbol(isCustom ? (ov?.currency || sv.currency) : sv.currency);
    const baseSym = ccySymbol(sv.currency);
    const main = `${sym}${num(effective)}`;
    // Üstü çizili standart fiyat YALNIZ indirimde ve aynı para biriminde.
    const struckTxt = isCustom && sym === baseSym && (Number(effective) || 0) < base ? `${baseSym}${num(base)}` : '';
    const badgeTxt = isCustom && ov?.discountPercent != null ? `-%${ov.discountPercent}` : '';
    return {
      html: `${escape(main)}${unitHtml(sv.unit)}`
        + (struckTxt ? `<span class="o">${escape(struckTxt)}</span>` : '')
        + (badgeTxt ? `<span class="d">${escape(badgeTxt)}</span>` : ''),
      textLen: main.length,
      unitLen: unitLen(sv.unit),
      extraLen: (struckTxt ? struckTxt.length + 1 : 0) + (badgeTxt ? badgeTxt.length + 1 : 0),
    };
  };

  const rowH = (name: string, p: PricePieces) => {
    const priceW = p.textLen * CW.price + (p.unitLen + p.extraLen) * CW.unit + 8;
    const nameW = COL_W - CARD_BORDER - ROW_PAD_X * 2 - 12 - priceW;
    const n = lines(name, CW.name, nameW);
    return 1 + Math.max(ROW_MIN, n * ROW_LH + 12);
  };
  const cardTitle = (p: CardPiece) => p.title + (p.cont ? ` · ${t('devam')}` : '');
  const headH = (title: string) => {
    const n = lines(title, CW.head, COL_W - CARD_BORDER - ROW_PAD_X * 2 - 34);
    return n <= 1 ? CARD_HEAD : 16 + n * 14;
  };
  const bandH = (name: string) => 32 + Math.max(26, lines(name, CW.band, COL_W - 40 - 22 - 28 - 92) * 17);
  const pieceH = (p: Piece): number => p.kind === 'card'
    ? CARD_BORDER + headH(cardTitle(p)) + p.items.reduce((s, it) => s + it.h, 0)
    : p.names.reduce((s, n, i) => s + bandH(n) + (i ? BAND_GAP : 0), 0);
  const colH = (c: Piece[]) => c.reduce((s, p, i) => s + pieceH(p) + (i ? ROW_GAP : 0), 0);
  const rowHeight = (r: Row) => Math.max(0, ...r.cols.map(colH));

  // ── Kartlar + ücretsiz bantları ───────────────────────────────────────
  const freeNames: string[] = [];
  const cards: CardPiece[] = [];
  groups.forEach((g) => {
    const items: Item[] = [];
    g.services.forEach((sv) => {
      if (showPrices && sv.price_type === 'free') { freeNames.push(sv.name); return; }
      const price = priceOf(sv);
      items.push({ name: sv.name, price, h: rowH(sv.name, price) });
    });
    if (!items.length) return;
    cards.push({ kind: 'card', letter: letterFor(cards.length), title: g.category.toLocaleUpperCase('tr-TR'), cont: false, items });
  });

  const rows: Row[] = [];
  for (let i = 0; i < cards.length; i += 2) {
    rows.push({ cols: cards[i + 1] ? [[cards[i]], [cards[i + 1]]] : [[cards[i]]] });
  }
  if (freeNames.length) {
    const bands: BandPiece = { kind: 'bands', names: freeNames };
    const last = rows[rows.length - 1];
    if (!last) rows.push({ cols: [[bands]] });
    else if (last.cols.length === 1) last.cols.push([bands]);
    else {
      // Tasarımdaki gibi: kısa kartın altına yığ (bant kalan yüksekliği doldurur)
      const k = colH(last.cols[0]) <= colH(last.cols[1]) ? 0 : 1;
      last.cols[k].push(bands);
    }
  }

  // ── Krom yükseklikleri ────────────────────────────────────────────────
  const titleText = input.title != null && input.title.trim() ? input.title : null;
  const titleLines = titleText
    ? titleText.split('\n').reduce((s, l) => s + lines(l, CW.title, INNER_W), 0)
    : 1;
  const subtitle = input.subtitle ?? '';
  const note = !showPrices ? (input.blankNote ?? '') : '';
  const clinicSub = (clinic.address ?? '').trim();
  const page1Chrome =
    60                                                              // logo satırı
    + 28 + titleLines * 44                                          // başlık
    + (subtitle.trim() ? 8 + lines(subtitle, CW.sub, INNER_W) * 16.25 : 0)
    + (note.trim() ? 10 + 16 + lines(note, CW.sub, INNER_W - 24) * 15 : 0)
    + 20 + 32 + 12.5 + 4 + lines(clinic.name, CW.clinicName, INNER_W - 44) * 23
    + (clinicSub ? 6 + lines(clinicSub, CW.clinicSub, INNER_W - 44) * 15 : 0)
    + 22;                                                           // ızgara üst boşluğu
  const pageNChrome = 44 + 16 + 1 + 24;
  const capFor = (pageIdx: number) => BODY_H - (pageIdx === 0 ? page1Chrome : pageNChrome);

  // ── Sayfalama ─────────────────────────────────────────────────────────
  type PageBlock = { kind: 'row'; row: Row } | { kind: 'meta' } | { kind: 'firm' };
  const pages: PageBlock[][] = [[]];
  let used = 0;
  const cur = () => pages[pages.length - 1];
  const newPage = () => { pages.push([]); used = 0; };
  const gapIfAny = () => (cur().length ? ROW_GAP : 0);

  /** Sütunu `space` yüksekliğe sığacak kadarına böler. */
  const splitCol = (col: Piece[], space: number, force: boolean): [Piece[], Piece[]] => {
    const fit: Piece[] = [];
    const rest: Piece[] = [];
    let h = 0;
    for (const p of col) {
      if (rest.length) { rest.push(p); continue; }
      const g = fit.length ? ROW_GAP : 0;
      const ph = pieceH(p);
      if (h + g + ph <= space) { fit.push(p); h += g + ph; continue; }
      if (p.kind === 'card') {
        let hh = h + g + CARD_BORDER + headH(cardTitle(p));
        let k = 0;
        while (k < p.items.length && hh + p.items[k].h <= space) { hh += p.items[k].h; k++; }
        if (k === 0 && force && !fit.length) { k = 1; hh += p.items[0].h; }   // sonsuz döngü kalkanı
        if (k > 0) {
          fit.push({ ...p, items: p.items.slice(0, k) });
          if (k < p.items.length) rest.push({ ...p, cont: true, items: p.items.slice(k) });
          h = hh;
          continue;
        }
      }
      if (force && !fit.length) { fit.push(p); h += ph; continue; }
      rest.push(p);
    }
    return [fit, rest];
  };

  const queue: Row[] = rows.slice();
  while (queue.length) {
    const row = queue.shift()!;
    const h = rowHeight(row);
    const cap = capFor(pages.length - 1);
    if (used + gapIfAny() + h <= cap) { used += gapIfAny() + h; cur().push({ kind: 'row', row }); continue; }
    if (cur().length && h <= capFor(1)) { newPage(); used = h; cur().push({ kind: 'row', row }); continue; }
    // Satır tek başına sayfaya sığmıyor → kartları sayfa sınırında böl.
    let space = cap - used - gapIfAny();
    if (cur().length && space < CARD_HEAD + 2 * 45 + CARD_BORDER) { newPage(); space = capFor(pages.length - 1); }
    const force = !cur().length;
    const parts = row.cols.map(c => splitCol(c, space, force));
    const fitRow: Row = { cols: parts.map(p => p[0]) };
    const restRow: Row = { cols: parts.map(p => p[1]) };
    if (fitRow.cols.some(c => c.length)) {
      used += gapIfAny() + rowHeight(fitRow);
      cur().push({ kind: 'row', row: fitRow });
    }
    if (restRow.cols.some(c => c.length)) {
      newPage();
      // Bölünen satırın yalnız bir sütunu devam ediyorsa yeni sayfada yarısı boş
      // kalmasın: kalan sütunlar sırayla yeniden ikişerli eşlenir
      // (devam eden kart + sıradaki kart yan yana).
      const flat = [restRow, ...queue.splice(0)].flatMap(r => r.cols.filter(c => c.length));
      for (let i = 0; i < flat.length; i += 2) queue.push({ cols: flat[i + 1] ? [flat[i], flat[i + 1]] : [flat[i]] });
    }
  }

  // Referans şeridi + firma kartı — bölünmez bloklar
  const metaH = 28 + 76;
  const firmFields: { k: string; v: string; span: boolean }[] = [];
  const pushField = (k: string, v: string | null | undefined, span: boolean) => {
    const s = (v ?? '').trim();
    if (s) firmFields.push({ k, v: s, span });
  };
  pushField(t('KLİNİK'), clinic.name, true);
  pushField(t('ADRES'), clinic.address, true);
  const tax = [clinic.tax_office, clinic.vkn].map(x => (x ?? '').trim()).filter(Boolean).join(' · ');
  pushField(t('VERGİ DAİRESİ / NO'), tax, false);
  pushField(t('TELEFON'), clinic.phone, false);
  const fieldH = (f: { v: string; span: boolean }) =>
    12.5 + 5 + lines(f.v, CW.val, f.span ? INNER_W - 44 : (INNER_W - 44 - 24) / 2) * 16.25;
  const firmRowsH: number[] = [];
  {
    let half: number | null = null;
    firmFields.forEach((f) => {
      if (f.span) { if (half != null) { firmRowsH.push(half); half = null; } firmRowsH.push(fieldH(f)); }
      else if (half == null) half = fieldH(f);
      else { firmRowsH.push(Math.max(half, fieldH(f))); half = null; }
    });
    if (half != null) firmRowsH.push(half);
  }
  const firmH = 20 + 2 + 50 + 40 + firmRowsH.reduce((s, h, i) => s + h + (i ? 18 : 0), 0);

  const placeBlock = (kind: 'meta' | 'firm', h: number) => {
    if (used + h > capFor(pages.length - 1) && cur().length) newPage();
    used += h;
    cur().push({ kind });
  };
  placeBlock('meta', metaH);
  placeBlock('firm', firmH);

  // ── HTML ──────────────────────────────────────────────────────────────
  const monthYear = now.toLocaleDateString(locale, { year: 'numeric', month: 'long' });
  const ref = `FL-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const dateStr = now.toLocaleDateString(locale);
  const eyebrow = input.eyebrow != null && input.eyebrow.trim() ? input.eyebrow : t('KLİNİK ÖZEL LİSTE');
  const titlePlain = titleText ? titleText.replace(/\s*\n\s*/g, ' ') : t('Klinik özel fiyat teklifi');
  const footerLeft = input.footerText != null && input.footerText.trim()
    ? escape(input.footerText)
    : (() => {
        const [first, ...rest] = labName.trim().split(/\s+/);
        return `${escape((first ?? '').toLocaleUpperCase('tr-TR'))}${rest.length ? ' ' + escape(rest.join(' ')) : ''} · ${escape(t('Gelişmiş CAD/CAM İş Akışı'))}`;
      })();
  const ccyText = (input.usedCurrencies.length ? input.usedCurrencies : [input.docCurrency]).filter(Boolean)
    .map(c => `${c} (${ccySymbol(c)})`).join(' · ');

  const logo = (h: number, w: number) => labLogoUrl
    ? `<img class="logo" src="${escape(labLogoUrl)}" alt="${escape(labName)}" style="max-height:${h}px;max-width:${w}px" />`
    : `<div class="logoFallback"><span class="lfMark" style="width:${h}px;height:${h}px;font-size:${Math.round(h * 0.45)}px">${escape((labName.trim()[0] ?? 'L').toLocaleUpperCase('tr-TR'))}</span><span class="lfName">${escape(labName)}</span></div>`;

  const renderCard = (p: CardPiece, grow: boolean) => `
      <div class="c"${grow ? ' style="flex:1"' : ''}>
        <div class="h"><div class="b">${escape(p.letter)}</div><div class="t">${escape(cardTitle(p))}</div></div>
        ${p.items.map(it => `<div class="r"><span class="n">${escape(it.name)}</span><span class="p">${it.price.html}</span></div>`).join('')}
      </div>`;
  const truck = `<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${accent}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 3h15v13H1z"></path><path d="M16 8h4l3 3v5h-7z"></path><circle cx="5.5" cy="18.5" r="2.5"></circle><circle cx="18.5" cy="18.5" r="2.5"></circle></svg>`;
  const renderBands = (p: BandPiece, grow: boolean) => `
      <div class="bands"${grow ? ' style="flex:1"' : ''}>
        ${p.names.map(n => `<div class="band">${truck}<div class="bn">${escape(n)}</div><div class="pill">${escape(t('ÜCRETSİZ'))}</div></div>`).join('')}
      </div>`;
  // Sütunun son parçası kalan yüksekliği doldurur (komşu kartla eş boy)
  const renderCol = (c: Piece[]) => `
    <div class="col">${c.map((p, i) => (p.kind === 'card' ? renderCard(p, i === c.length - 1) : renderBands(p, i === c.length - 1))).join('')}</div>`;
  const renderRow = (r: Row, first: boolean, pageIdx: number) => `
    <div class="grid" style="margin-top:${first ? (pageIdx === 0 ? 22 : 24) : ROW_GAP}px">
      ${renderCol(r.cols[0] ?? [])}${renderCol(r.cols[1] ?? [])}
    </div>`;
  const kv = (k: string, v: string, span = false) =>
    `<div class="f"${span ? ' style="grid-column:span 2"' : ''}><div class="k">${escape(k)}</div><div class="v">${escape(v)}</div></div>`;
  const renderMeta = (first: boolean) => `
    <div class="meta" style="margin-top:${first ? 24 : 28}px">
      ${kv(t('REFERANS'), ref)}${kv(t('TARİH'), dateStr)}${kv(t('PARA BİRİMİ'), ccyText || '—')}
    </div>`;
  const renderFirm = (first: boolean) => `
    <div class="firm" style="margin-top:${first ? 24 : 20}px">
      <div class="fh">${escape(t('KLİNİK FİRMA BİLGİLERİ'))}</div>
      <div class="fg">${firmFields.map(f => kv(f.k, f.v, f.span)).join('')}</div>
    </div>`;

  const total = pages.length;
  const pageHtml = pages.map((blocks, idx) => {
    const head = idx === 0
      ? `
    <div class="top">
      <div class="logoBox" style="height:60px">${logo(60, 220)}</div>
      <div class="topR">
        <div class="eb">${escape(eyebrow)}</div>
        <div class="cy">${input.docCurrency ? `${escape(input.docCurrency)} · ` : ''}${escape(monthYear)}</div>
        <div class="rf">${escape(t('Ref'))}: ${escape(ref)}</div>
      </div>
    </div>
    <div class="title">${titleText
        ? escape(titleText).replace(/\n/g, '<br/>')
        : `${escape(t('Klinik özel'))} <span class="ta">${escape(t('fiyat teklifi'))}</span>`}</div>
    ${subtitle.trim() ? `<div class="sub">${escape(subtitle)}</div>` : ''}
    ${note.trim() ? `<div class="note">${escape(note)}</div>` : ''}
    <div class="clinic">
      <div class="cl">${escape(t('HAZIRLANAN KLİNİK'))}</div>
      <div class="cn">${escape(clinic.name)}</div>
      ${clinicSub ? `<div class="cs">${escape(clinicSub)}</div>` : ''}
    </div>`
      : `
    <div class="top topN">
      <div class="logoBox" style="height:44px">${logo(44, 160)}</div>
      <div class="topRN">${escape(clinic.name)}<br/>${escape(titlePlain)} · ${escape(monthYear)}</div>
    </div>`;
    let firstBlock = true;
    const body = blocks.map((b) => {
      const first = firstBlock;
      firstBlock = false;
      if (b.kind === 'row') return renderRow(b.row, first, idx);
      if (b.kind === 'meta') return renderMeta(first);
      return renderFirm(first);
    }).join('');
    return `
  <section class="page">
    <div class="strip"></div>
    ${head}
    ${body}
    <div class="foot"><span>${footerLeft}</span><span class="pn">${escape(t('Sayfa'))} ${idx + 1} / ${total}</span></div>
  </section>`;
  }).join('');

  return `<!doctype html><html ${input.htmlAttrs || 'lang="tr" dir="ltr"'} ${PAGED_DOC_MARKER}><head><meta charset="utf-8" />
<title>${escape(labName)} · ${escape(clinic.name)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
@page { size: A4 portrait; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { background: #FFFFFF; font-family: 'Inter','Helvetica Neue',Helvetica,Arial,sans-serif; color: #0F172A; -webkit-font-smoothing: antialiased; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
.page { width: 210mm; height: 296mm; position: relative; overflow: hidden; display: flex; flex-direction: column; padding: ${PAD_T}px ${PAD_X}px ${PAD_B}px; background: #FFFFFF; break-after: page; page-break-after: always; }
.page:last-child { break-after: auto; page-break-after: auto; }
.page > * { flex-shrink: 0; }
.strip { position: absolute; top: 0; left: 0; right: 0; height: 6px; background: ${accent}; }
.top { display: flex; justify-content: space-between; align-items: center; gap: 16px; height: 60px; flex-shrink: 0; }
.topN { height: auto; padding-bottom: 16px; border-bottom: 1px solid #E2E8F0; }
.logoBox { display: flex; align-items: center; }
.logo { display: block; width: auto; height: auto; }
.logoFallback { display: flex; align-items: center; gap: 12px; }
.lfMark { display: flex; align-items: center; justify-content: center; border-radius: 12px; background: ${deep}; color: #FFFFFF; font-weight: 800; }
.lfName { font-size: 15px; font-weight: 700; color: ${deep}; line-height: 1.2; max-width: 220px; }
.topR { text-align: end; display: flex; flex-direction: column; gap: 4px; }
.eb { font-size: 10px; line-height: 1.25; font-weight: 700; letter-spacing: .18em; color: ${accent}; }
.cy { font-size: 13px; line-height: 1.25; font-weight: 600; color: ${deep}; }
.rf { font-size: 10.5px; line-height: 1.25; color: #5B6478; }
.topRN { text-align: end; font-size: 11px; color: #5B6478; line-height: 1.5; max-width: 60%; }
.title { margin-top: 28px; font-size: 40px; line-height: 1.1; font-weight: 800; letter-spacing: -0.02em; color: ${deep}; overflow-wrap: anywhere; }
.ta { color: ${accent}; }
.sub { margin-top: 8px; font-size: 13px; line-height: 1.25; color: #5B6478; }
.note { margin-top: 10px; padding: 8px 12px; border-radius: 10px; background: #F6F8FC; font-size: 11px; line-height: 1.35; color: #5B6478; }
.clinic { margin-top: 20px; padding: 16px 22px; border-radius: 16px; background: ${deep}; color: #FFFFFF; display: flex; flex-direction: column; gap: 4px; }
.cl { font-size: 10px; line-height: 1.25; font-weight: 600; letter-spacing: .16em; color: rgba(255,255,255,0.72); }
.cn { font-size: 19px; line-height: 1.2; font-weight: 700; overflow-wrap: anywhere; }
.cs { margin-top: 2px; font-size: 11.5px; line-height: 1.3; color: rgba(255,255,255,0.84); overflow-wrap: anywhere; }
.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: ${COL_GAP}px; align-items: stretch; }
.col { display: flex; flex-direction: column; gap: ${ROW_GAP}px; min-width: 0; }
.c { border: 1px solid #E2E8F0; border-radius: 14px; overflow: hidden; background: #FFFFFF; display: flex; flex-direction: column; }
.h { display: flex; align-items: center; gap: 10px; min-height: ${CARD_HEAD}px; padding: 8px 16px; background: #F6F8FC; }
.b { flex-shrink: 0; min-width: 24px; height: 24px; padding: 0 5px; border-radius: 7px; background: ${accent}; color: #FFFFFF; font-size: 12px; line-height: 24px; font-weight: 700; display: flex; align-items: center; justify-content: center; }
.t { font-size: 11.5px; line-height: 1.2; font-weight: 700; letter-spacing: .12em; color: ${deep}; min-width: 0; overflow-wrap: anywhere; }
.r { display: flex; justify-content: space-between; align-items: center; gap: 12px; min-height: ${ROW_MIN}px; padding: 6px ${ROW_PAD_X}px; line-height: 1.3; border-top: 1px solid #EEF1F6; font-size: 12.5px; color: #0F172A; }
.n { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.p { flex-shrink: 0; white-space: nowrap; font-weight: 700; color: ${deep}; font-size: 14px; }
.u { font-weight: 500; color: #5B6478; font-size: 11px; }
.o { font-weight: 500; color: #6B7385; font-size: 11px; text-decoration: line-through; margin-left: 6px; }
.d { font-weight: 700; color: ${accent}; font-size: 10.5px; margin-left: 6px; }
.ph { color: #94A3B8; font-weight: 500; letter-spacing: 2px; }
.bands { display: flex; flex-direction: column; gap: ${BAND_GAP}px; }
.band { flex: 1; display: flex; align-items: center; gap: 14px; padding: 16px 20px; border-radius: 14px; background: ${soft}; }
.band svg { flex-shrink: 0; }
.bn { flex: 1; min-width: 0; font-size: 13.5px; line-height: 1.25; font-weight: 600; color: ${deep}; overflow-wrap: anywhere; }
.pill { flex-shrink: 0; padding: 5px 14px; border-radius: 999px; background: ${accent}; color: #FFFFFF; font-size: 12px; line-height: 16px; font-weight: 700; letter-spacing: .04em; }
.meta { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; padding: 20px 22px; border: 1px solid #E2E8F0; border-radius: 14px; }
.f { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.k { font-size: 10px; line-height: 1.25; font-weight: 600; letter-spacing: .14em; color: #5B6478; }
.v { font-size: 13px; line-height: 1.25; font-weight: 600; color: ${deep}; overflow-wrap: anywhere; }
.firm { border: 1px solid #E2E8F0; border-radius: 14px; overflow: hidden; }
.fh { display: flex; align-items: center; height: 50px; padding: 0 22px; background: #F6F8FC; font-size: 11.5px; font-weight: 700; letter-spacing: .12em; color: ${deep}; }
.fg { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 24px; row-gap: 18px; padding: 20px 22px; }
.foot { margin-top: auto; padding-top: 14px; border-top: 1px solid #E2E8F0; display: flex; justify-content: space-between; gap: 16px; font-size: 10.5px; line-height: 1.25; color: #5B6478; flex-shrink: 0; }
.pn { flex-shrink: 0; }
/* Farsça: harf aralığı bitişik yazıyı koparır */
[dir="rtl"] .eb, [dir="rtl"] .cl, [dir="rtl"] .t, [dir="rtl"] .k, [dir="rtl"] .fh, [dir="rtl"] .pill { letter-spacing: 0; }
[dir="rtl"] .o, [dir="rtl"] .d { margin-left: 0; margin-right: 6px; }
@media screen {
  html, body { background: #E5E7EB; }
  .page { margin: 16px auto; box-shadow: 0 4px 24px rgba(15,23,42,0.12); }
}
@media print { * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; } }
</style></head><body>${pageHtml}
</body></html>`;
}
