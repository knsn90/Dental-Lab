// ─────────────────────────────────────────────────────────────────────────
//  Fatura / Tahsilat modülü — TypeScript tipleri
//  Migration 021 şemasıyla 1-1 eşleşir.
// ─────────────────────────────────────────────────────────────────────────

export type InvoiceStatus =
  | 'taslak'          // henüz kesilmedi, lab düzenliyor
  | 'kesildi'         // kliniğe gönderildi, ödeme bekliyor
  | 'kismi_odendi'    // kısmi ödeme alındı
  | 'odendi'          // tamamı tahsil edildi
  | 'iptal';          // iptal edildi

export type PaymentMethod =
  | 'nakit'
  | 'kart'
  | 'havale'
  | 'cek'
  | 'diger'
  | 'indirim';

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  taslak:       'Taslak',
  kesildi:      'Kesinleşti',
  kismi_odendi: 'Kısmi Ödendi',
  odendi:       'Ödendi',
  iptal:        'İptal',
};

export const INVOICE_STATUS_COLORS: Record<InvoiceStatus, { fg: string; bg: string }> = {
  taslak:       { fg: '#64748B', bg: '#F1F5F9' },
  kesildi:      { fg: '#1D4ED8', bg: '#DBEAFE' },
  kismi_odendi: { fg: '#B45309', bg: '#FEF3C7' },
  odendi:       { fg: '#047857', bg: '#D1FAE5' },
  iptal:        { fg: '#991B1B', bg: '#FEE2E2' },
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  nakit:   'Nakit',
  kart:    'Kredi Kartı',
  havale:  'Havale / EFT',
  cek:     'Çek',
  diger:   'Diğer',
  indirim: 'Ekstre indirimi',
};

// ─── Tablolar ──────────────────────────────────────────────────────────────

export interface Invoice {
  id: string;
  lab_id: string | null;
  invoice_number: string;            // FTR-YYYY-NNNNN
  doctor_id: string | null;
  clinic_id: string | null;
  work_order_id: string | null;
  status: InvoiceStatus;
  issue_date: string;                // YYYY-MM-DD
  due_date: string | null;
  subtotal: number;
  tax_rate: number;                  // %20 vb.
  tax_amount: number;
  total: number;
  paid_amount: number;
  currency: string;                  // faturanın kendi para birimi (TRY/EUR/USD/…)
  rate_at_time: number | null;       // işlem anı kuru (1 birim currency = X baz para)
  amount_base: number | null;        // total × rate_at_time (baz para karşılığı)
  base_currency_at_time: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  // e-Fatura (migration 067)
  efatura_uuid?:     string | null;
  efatura_etag?:     string | null;
  efatura_type?:     'e_fatura' | 'e_arsiv' | null;
  efatura_status?:   'pending' | 'queued' | 'sent' | 'accepted' | 'rejected' | 'cancelled' | 'error' | null;
  efatura_sent_at?:  string | null;
  efatura_error?:    string | null;
  efatura_provider?: string | null;
  /** Entegratörün resmi fatura numarası (Luca) */
  efatura_number?:   string | null;
  // Fatura altı indirim (20261105110000). discount_amount sunucuda hesaplanır (Σ net_total üzerinden).
  discount_type:   'percent' | 'fixed' | null;
  discount_value:  number;
  discount_amount: number;
  // Joined (optional)
  doctor?:  { id: string; full_name: string; phone?: string | null; clinic_id?: string | null } | null;
  clinic?:  { id: string; name: string; address?: string | null; phone?: string | null; email?: string | null; vkn?: string | null; tax_office?: string | null } | null;
  work_order?: {
    id: string; order_number: string; patient_name: string | null; delivery_date: string | null;
    /** İş emri durumu — ekstre "Üretimde / Teslim edildi" ibaresi (yalnız ekstre sorgusu doldurur) */
    status?: string | null;
    /** Revizyon siparişi: asıl sipariş + sorumlu (ekstre notu) — yalnız ekstre sorgusu doldurur */
    revision_responsible?: string | null;
    revision_of?: { order_number: string } | null;
  } | null;
  items?:    InvoiceItem[];
  payments?: Payment[];
  // Toplu fatura: birden fazla iş emri (migration 022 junction'ından)
  linked_orders?: LinkedWorkOrder[];
}

export interface LinkedWorkOrder {
  work_order_id: string;
  invoice_id: string;
  work_order: {
    id: string;
    order_number: string;
    patient_name: string | null;
    work_type: string | null;
    delivery_date: string | null;
  } | null;
}

/**
 * Henüz faturalanmamış teslim edilmiş sipariş
 * (v_unbilled_work_orders view'i)
 */
export interface UnbilledWorkOrder {
  work_order_id: string;
  lab_id: string | null;
  order_number: string;
  patient_name: string | null;
  work_type: string | null;
  tooth_numbers: number[] | null;
  delivery_date: string | null;
  delivered_at: string | null;
  created_at: string;
  doctor_id: string | null;
  doctor_name: string | null;
  clinic_id: string | null;
  clinic_name: string | null;
  /** DİKKAT: para biriminden bağımsız ham toplam (geriye dönük uyum).
   *  Çok dövizli siparişte anlamsızdır — gösterimde totals_by_currency kullan. */
  estimated_total: number;
  item_count: number;
  /** Para birimi → tutar, ör. { "EUR": 7, "TRY": 1250 }. Migration
   *  20260721100000 öncesi kayıtlarda undefined olabilir. */
  totals_by_currency?: Record<string, number>;
  /** İş emri durumu — yalnız v_statement_open_orders doldurur (ekstre "Üretimde / Teslim edildi") */
  status?: string | null;
}

export interface InvoiceItem {
  id: string;
  invoice_id: string;
  order_item_id: string | null;
  description: string;
  quantity: number;
  unit_price: number;
  total: number;                     // generated = qty * unit_price (BRÜT)
  discount_type?: 'percent' | 'fixed';
  discount_value?: number;
  net_total?: number;                // generated = brüt - indirim
  /** Gösterim (20261105120000): kliniğin genel oranından gelen kalemde liste birim fiyatı ve oran.
   *  unit_price net kalır; formül tutmazsa tetikleyici ikisini de siler. Okuma: lib/invoiceDiscount listPriceInfo. */
  list_unit_price?: number | null;
  list_discount_pct?: number | null;
  sort_order: number;
  created_at: string;
}

export interface Payment {
  id: string;
  lab_id: string | null;
  invoice_id: string;
  amount: number;
  payment_date: string;              // YYYY-MM-DD
  payment_method: PaymentMethod;
  reference_no: string | null;
  notes: string | null;
  received_by: string | null;
  created_at: string;
  currency?: string | null;
  /** Dolu = sistemin yazdığı tahsilat (ör. online ödeme `intent:<id>`); boş = elle girilmiş. */
  idempotency_key?: string | null;
  /** Dolu = ekstre indiriminin bu faturaya düşen payı (payment_method='indirim'). */
  statement_discount_id?: string | null;
  // Joined
  receiver?: { id: string; full_name: string } | null;
}

// ─── View ──────────────────────────────────────────────────────────────────

export interface ClinicBalance {
  clinic_id: string;
  clinic_name: string;
  lab_id: string | null;
  invoice_count: number;
  total_billed: number;
  total_paid: number;
  balance: number;                   // = total_billed - total_paid
  overdue_amount: number;
  oldest_overdue_date: string | null;
  // Aging buckets (migration 063) — null geriye uyumlu
  aging_current?: number;            // vadesi gelmemiş
  aging_30?: number;                 // 1–30 gün gecikmiş
  aging_60?: number;                 // 31–60 gün gecikmiş
  aging_90?: number;                 // 61+ gün gecikmiş
  // Orijinal döviz (₺ yanında €/$ gösterimi) — tek TL dışı para birimi varsa
  currency?: string | null;
  total_billed_original?: number;
  total_paid_original?: number;
  balance_original?: number;
}

// Cari bakiye — KATI per-currency: her (klinik, para birimi) için bir satır,
// tüm tutarlar ORİJİNAL para biriminde (v_clinic_balance_ccy view).
export interface ClinicBalanceCcy {
  clinic_id: string;
  clinic_name: string;
  lab_id: string | null;
  currency: string;
  invoice_count: number;
  total_billed: number;
  total_paid: number;
  balance: number;
  overdue_amount: number;
  aging_current: number;
  aging_30: number;
  aging_60: number;
  aging_90: number;
  oldest_overdue_date: string | null;
  /** Faturaya bağlanmamış tahsilat (baz para biriminde). Bakiyeden düşülür. */
  unallocated_credit?: number;
  /** Ekstre indirimi toplamı (v_clinic_balance_ccy). Tahsilat DEĞİL: "Tahsil Edilen"den düşülür. */
  statement_discount_total?: number;
}

// ─── Form / Create parametreleri ───────────────────────────────────────────

export interface CreateInvoiceParams {
  doctor_id: string;
  clinic_id?: string | null;
  work_order_id?: string | null;
  issue_date?: string;               // YYYY-MM-DD (default: today)
  due_date?: string | null;          // YYYY-MM-DD
  tax_rate?: number;                 // default 20
  notes?: string;
  items: Array<Omit<InvoiceItemInput, 'sort_order'>>;
}

export interface InvoiceItemInput {
  description: string;
  quantity: number;
  unit_price: number;
  order_item_id?: string | null;
  sort_order?: number;
}

/**
 * Toplu fatura RPC parametreleri
 * create_bulk_invoice(p_clinic_id, p_work_order_ids[], p_due_days, p_notes, p_discount_type, p_discount_value)
 */
export interface CreateBulkInvoiceParams {
  clinic_id: string;
  work_order_ids: string[];
  due_days?: number;                 // default 30
  notes?: string | null;
  /** Fatura altı indirim (20261105110000); yok → null/0. Değer validateInvoiceDiscount'tan geçmiş olmalı. */
  discount_type?: 'percent' | 'fixed' | null;
  discount_value?: number;
}

export interface RecordPaymentParams {
  invoice_id: string;
  amount: number;
  payment_date?: string;             // default today
  payment_method?: PaymentMethod;    // default nakit
  reference_no?: string;
  notes?: string;
}

// ─── Filtreler (liste ekranı) ──────────────────────────────────────────────

export interface InvoiceListFilters {
  status?: InvoiceStatus | 'all';
  clinic_id?: string;
  doctor_id?: string;
  date_from?: string;                // YYYY-MM-DD
  date_to?: string;
  overdue_only?: boolean;
  search?: string;                   // invoice_number veya hasta adı
}

// ── Klinik toplu tahsilatı (fatura-bağımsız, çoklu döviz) ────────────────
// Fiş satırı kasaya giren GERÇEK parayı tutar (800 USD, 600 TL); faturaya
// yazılan tahsis ayrı bir payments satırıdır ve faturanın para birimindedir.

/** Tahsilat fişinde bir para birimi satırı — 800 USD @34 gibi. */
export type ReceiptLine = {
  currency: 'TRY' | 'EUR' | 'USD' | 'GBP';
  amount: number;
  /** 1 birim `currency`nin baz para birimi karşılığı. */
  rate: number;
};

export type ReceiptAllocation = {
  invoice_id: string;
  invoice_no: string | null;
  amount: number;
  currency: string;
};

/** Önizlemenin döndürdüğü açık fatura (FIFO sırasında). */
export interface OpenInvoice {
  invoice_id: string;
  invoice_no: string | null;
  currency: string;
  open: number;
  issue_date: string | null;
  due_date: string | null;
}

export type ReceiptResult = {
  receipt_id: string;
  total_base: number;
  allocated_base: number;
  credit_base: number;
  allocations: ReceiptAllocation[];
  /** Yalnız önizlemede: elle seçim listesi için açık faturalar (FIFO sırası). */
  open_invoices?: OpenInvoice[];
  /** Aynı idempotency anahtarıyla ikinci çağrı ise true. */
  duplicate?: boolean;
};

export type ClinicReceipt = {
  id: string;
  clinic_id: string;
  receipt_date: string;
  payment_method: string;
  reference_no: string | null;
  notes: string | null;
  base_currency: string;
  total_base: number;
  allocated_base: number;
  lines: { currency: string; amount: number; rate: number; amount_base: number }[];
  /** Yatırıldığı Kasa/Banka hesabı + seçim anındaki adı (ekstre açıklaması) */
  account_id?: string | null;
  account_label?: string | null;
};

// ─── Ekstre indirimi ───────────────────────────────────────────────────────

export interface StatementDiscount {
  id: string; lab_id: string; clinic_id: string; currency: string;
  discount_date: string; period_from: string; period_to: string;
  kind: 'percent' | 'fixed'; value: number; amount: number; base_amount: number;
  doc_no: number; description: string | null; created_at: string;
  doc_type: 'IND' | 'DZ'; invoice_id: string | null; invoice_item_id: string | null;
}

/** Düzeltme belgesi (DZ) — clinic_statement_discounts'ta doc_type='DZ' satırı. */
export type CorrectionDoc = StatementDiscount & { doc_type: 'DZ' };

export interface StatementDiscountInput {
  clinicId: string; currency: string; from: string; to: string;
  kind: 'percent' | 'fixed'; value: number;
}

export interface StatementDiscountQuote {
  ok: boolean; error: string | null;
  period_total: number; prior_discounts: number; base: number; amount: number;
  to_invoices: number; to_credit: number; balance_before: number; balance_after: number;
}

// ─── Ön ekstre (get_pre_statement / onay RPC'leri) ─────────────────────────

export type DisputeStatus = 'acik' | 'yanitlandi' | 'cozuldu';
/** lab = lab tarafı (can_manage ayrı), approver = onaylayabilen klinik/hekim, viewer = yalnız görür */
export type PsActor = 'lab' | 'approver' | 'viewer';

export interface PreStatementNote {
  id: string;
  author_side: 'clinic' | 'lab';
  body: string;
  created_at: string;
}

export interface PreStatementItem {
  id: string;
  description: string | null;
  quantity: number;
  unit_price: number;
  /** İndirim sonrası net tutar */
  total: number;
  gross_total: number;
  order_no: string | null;
  patient_initials: string | null;
  /** Tam hasta adı — yalnız girişli get_pre_statement verir; onay bağlantısında yok (KVKK) */
  patient_name?: string | null;
  doctor_name: string | null;
  dispute_status: DisputeStatus | null;
  notes: PreStatementNote[];
}

export interface PreStatementInvoice {
  id: string;
  subtotal: number;
  tax: number;
  invoice_number: string | null;
  currency: string;
  issue_date: string | null;
  created_at: string;
  /** Sunucudaki tam zaman damgası (mikrosaniye) — onayda AYNEN geri gönderilir */
  updated_at: string;
  total: number;
  items: PreStatementItem[];
}

export interface PreStatementSummary {
  currency: string;
  /** 'own' kapsamda null */
  finalized_balance: number | null;
  /** 'own' kapsamda null */
  overdue: number | null;
  pending: number;
}

export interface PreStatement {
  enabled: boolean;
  actor: PsActor;
  can_manage: boolean;
  scope: 'full' | 'own';
  summary: PreStatementSummary[];
  invoices: PreStatementInvoice[];
}

export type ApprovalMode = 'all' | 'undisputed';

/** get_pre_statement_by_link — girişsiz onay sayfası (jeton). Kişi adı/iletişim yok; yalnız sayımlar. */
export interface LinkPreStatement extends Omit<PreStatement, 'actor'> {
  actor: 'link';
  /** enabled ve bağlantı kullanılmamış */
  can_approve: boolean;
  /** Bağlantıyla onay verildi (bağlantı "kullanıldı"; sayfa salt okunur) */
  approved: boolean;
  approved_at: string | null;
  /** Yalnız kullanılmış bağlantıda dolu */
  approval: { issued_count: number; skipped_count: number } | null;
  expires_at: string;
  /** Bağlantı oluşturulduktan sonra lab'ın değiştirdiği taslaklar (onaydan atlanır) */
  changed_invoice_ids: string[];
  clinic_name: string | null;
  lab_name: string | null;
}

/** create_statement_link sonucu. token yalnız bu yanıtta bulunur (sunucuda karması saklanır). */
export interface StatementLink {
  token: string;
  link_id: string;
  expires_at: string;
  recipient_name: string | null;
}

/** "Onay iste" kanalları (plan 4 Task 5). */
export type StatementSendChannel = 'email' | 'whatsapp';
export type StatementSendStatus = 'queued' | 'skipped' | 'skipped_probe' | 'unavailable' | 'failed';
export type StatementSendError = 'NO_CONTACT' | 'EMAIL_OPTOUT' | 'WA_TEMPLATE' | 'NO_SECRET' | 'HTTP_ERR';

/** get_statement_request_contacts — alıcının yalnız boolean iletişim durumu (adres/numara dönmez). */
export interface StatementRequestContacts {
  has_recipient: boolean;
  recipient_name: string | null;
  has_email: boolean;
  email_optout: boolean;
  has_phone: boolean;
  whatsapp_available: boolean;
}

export interface StatementSendResult {
  channel: StatementSendChannel;
  status: StatementSendStatus | string;
  error: StatementSendError | string | null;
}

/** request_pre_statement_approval — jeton dönmez. */
export interface StatementRequestResult {
  link_id: string;
  expires_at: string;
  recipient_name: string | null;
  sends: StatementSendResult[];
}

/**
 * get_statement_link_status (lab, finans görme) — kliniğin en yeni etkin bağlantısı ve son gönderimi.
 * Jeton/karma/alıcı dönmez. error yalnız sabit kod.
 */
export interface StatementLinkStatus {
  active_link: { created_at: string; expires_at: string; used: boolean; used_at: string | null } | null;
  last_send: {
    created_at: string; trigger: 'manual' | 'month_end' | string; channel: StatementSendChannel | string;
    status: StatementSendStatus | string; error: StatementSendError | string | null; period: string;
  } | null;
}

export interface ApprovalResult {
  /** Hepsi atlandıysa null */
  approval_id: string | null;
  issued: { invoice_id: string; invoice_number: string | null; currency: string; total: number }[];
  skipped: { invoice_id: string; reason: 'changed' | 'disputed' }[];
}

/** statement_approvals satırı (onay geçmişi — RLS: lab finans görme / kliniğin kendisi) */
export interface StatementApprovalRow {
  id: string;
  /** 'panel' = hekim/klinik panelden · 'link' = bağlantı · 'lab' = lab klinik adına kaydetti */
  via: 'panel' | 'link' | 'lab';
  mode: ApprovalMode;
  reason: string | null;
  created_at: string;
}
