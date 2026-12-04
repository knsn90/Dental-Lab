/**
 * labSettingsStore — Lab-wide settings (Zustand)
 * ────────────────────────────────────────────────
 * Supabase lab_settings tablosunu okur/yazar.
 * Tüm panellerde paylaşılan genel + lab ayarları.
 */
import { create } from 'zustand';
import type { Currency } from '../money/currency';
import { supabase } from '../api/supabase';
import { applyLabRegionDefaults, setLabWeekStart } from '../i18n';

// ── Types ───────────────────────────────────────────────────────────────
export type CurrencyCode = Currency;
export type WeekStart = 'auto' | 'monday' | 'saturday' | 'sunday';
export type ThemeMode = 'light' | 'dark' | 'system';

/**
 * Lab mevzuat bölgesi. Mevzuata bağlı özellikler tek yerden buradan çözülür:
 *   TR → e-Fatura + iyzico açık, %20 KDV
 *   IR → ikisi de kapalı (Türkiye'ye özgü), %10 KDV
 * Para biriminden TÜRETİLMEZ: Tümen kullanan Türk lab ya da EUR ile çalışan
 * İran labı mümkün; iki kavram ayrı tutulur.
 */
export type LabRegion = 'TR' | 'IR';

export interface LabSettings {
  id: string;
  lab_id: string;

  // Genel
  region: LabRegion;
  default_currency: CurrencyCode;
  week_start: WeekStart;
  theme_mode: ThemeMode;

  // Lab'a özel
  order_prefix: string;
  default_tax_rate: number;
  working_hours_start: string;
  working_hours_end: string;
  auto_logout_minutes: number;
  items_per_page: number;

  // Ödeme hatırlatma politikası (lab geneli)
  payment_reminder_auto: boolean;
  payment_reminder_frequency_days: number;
  payment_reminder_channels: PaymentReminderChannel[];
  payment_reminder_tone: PaymentReminderTone;
  payment_reminder_min_days_overdue: number;

  // Gizlilik: hekim/kliniklere teknisyen adı nasıl görünsün
  technician_name_visibility: TechNameVisibility;

  // Varsayılan teslim süresi (İŞ GÜNÜ) — yeni sipariş sihirbazının en erken
  // teslim tarihi. Hizmette production_days doluysa o kullanılır.
  default_lead_days?: number;
  urgent_lead_days?: number;

  // Ön ekstre: açıkken taslaklar klinik onayına kadar kesinleşmez (taslak→kesildi sunucuda kapalı)
  invoice_approval_enabled?: boolean;
  // Ön ekstre PDF'inin varsayılan biçimi (R4; DB varsayılanı 'ozet')
  pre_statement_pdf_format?: 'ozet' | 'ayrintili';
  // e-Fatura (Luca) satır biçimi: her kalem ayrı ya da aynı hizmetler birleşik (DB varsayılanı 'kalem')
  efatura_line_mode?: EFaturaLineMode;
  // Fişlerde (gönderi / iş emri / prova) hasta adı biçimi (DB varsayılanı 'initials')
  patient_name_print?: PatientNamePrint;

  created_at: string;
  updated_at: string;
}

export type PaymentReminderChannel = 'in_app' | 'email' | 'whatsapp';
export type PaymentReminderTone    = 'gentle' | 'standard' | 'firm';
export type TechNameVisibility     = 'full' | 'first' | 'hidden';
export type EFaturaLineMode        = 'kalem' | 'birlesik';
export type PatientNamePrint       = 'initials' | 'hidden' | 'first_name';

// ── Defaults ────────────────────────────────────────────────────────────
const DEFAULTS: Omit<LabSettings, 'id' | 'lab_id' | 'created_at' | 'updated_at'> = {
  region: 'TR',
  default_currency: 'TRY',
  week_start: 'monday',
  theme_mode: 'light',
  order_prefix: 'LAB',
  default_tax_rate: 20,
  working_hours_start: '08:00',
  working_hours_end: '18:00',
  auto_logout_minutes: 0,
  items_per_page: 50,
  payment_reminder_auto: false,
  payment_reminder_frequency_days: 7,
  payment_reminder_channels: ['in_app', 'email', 'whatsapp'],
  payment_reminder_tone: 'standard',
  payment_reminder_min_days_overdue: 1,
  technician_name_visibility: 'full',
};

// ── Store ───────────────────────────────────────────────────────────────
interface LabSettingsState {
  settings: LabSettings | null;
  loading: boolean;
  saving: boolean;

  load: () => Promise<void>;
  update: (patch: Partial<LabSettings>) => Promise<boolean>;
}

export const useLabSettingsStore = create<LabSettingsState>((set, get) => ({
  settings: null,
  loading: false,
  saving: false,

  load: async () => {
    set({ loading: true });
    try {
      const { data, error } = await supabase
        .from('lab_settings')
        .select('*')
        .limit(1)
        .single();
      if (!error && data) {
        const st = data as LabSettings;
        set({ settings: st });
        // Bölge → dil + takvim varsayılanı. Açık kullanıcı tercihini EZMEZ.
        void applyLabRegionDefaults(st.region ?? 'TR');
        setLabWeekStart(st.week_start ?? 'auto');
      }
    } catch (_) {}
    finally { set({ loading: false }); }
  },

  update: async (patch) => {
    const current = get().settings;
    if (!current) return false;

    set({ saving: true });
    try {
      const { data, error } = await supabase
        .from('lab_settings')
        .update(patch)
        .eq('id', current.id)
        .select()
        .single();
      if (!error && data) {
        const st = data as LabSettings;
        set({ settings: st });
        if (patch.region) void applyLabRegionDefaults(st.region ?? 'TR');
        if (patch.week_start) setLabWeekStart(st.week_start ?? 'auto');
        return true;
      }
      return false;
    } catch (_) { return false; }
    finally { set({ saving: false }); }
  },
}));

// ── Bölge yardımcıları ──────────────────────────────────────────────────
//
// Mevzuata bağlı özellikleri TEK yerden çözer. Ayarlar yüklenmemişken 'TR'
// döner — varsayılan davranış korunur, Türk labları hiçbir şey fark etmez.

/** Aktif labın mevzuat bölgesi. */
export function useLabRegion(): LabRegion {
  return useLabSettingsStore(s => s.settings?.region ?? 'TR');
}

/**
 * e-Fatura (Türk mevzuatı) ve iyzico (Türk ödeme sağlayıcısı) yalnız TR'de
 * anlamlı. İran labında bu ekranları göstermek yanıltıcı olur — kullanıcı
 * kullanamayacağı bir entegrasyonu kurmaya çalışır.
 */
export function useTurkeyOnlyFeatures(): boolean {
  return useLabRegion() === 'TR';
}

/** Bölgeye göre varsayılan KDV oranı — TR %20, IR %10. */
export function defaultTaxRateFor(region: LabRegion): number {
  return region === 'IR' ? 10 : 20;
}

/** Lab "Hekim/klinik onayıyla kesinleştir" ayarı (ayarlar yüklenmemişken false = bugünkü akış). */
export function useInvoiceApprovalEnabled(): boolean {
  return useLabSettingsStore(s => s.settings?.invoice_approval_enabled === true);
}

/** Ön ekstre PDF seçicisinin varsayılan biçimi (ayarlar yüklenmemişken 'ozet'). */
export function usePreStatementPdfFormat(): 'ozet' | 'ayrintili' {
  return useLabSettingsStore(s => (s.settings?.pre_statement_pdf_format === 'ayrintili' ? 'ayrintili' : 'ozet'));
}

/** e-Fatura satır biçimi ayarı (ayarlar yüklenmemişken 'kalem' = bugünkü akış). */
export function useEFaturaLineMode(): EFaturaLineMode {
  return useLabSettingsStore(s => (s.settings?.efatura_line_mode === 'birlesik' ? 'birlesik' : 'kalem'));
}

/** Fişlerde hasta adı biçimi — React dışından (yazdırma kurucuları). Yüklenmemişse 'initials' = eski davranış. */
export function getPatientNamePrint(): PatientNamePrint {
  const v = useLabSettingsStore.getState().settings?.patient_name_print;
  return v === 'hidden' || v === 'first_name' ? v : 'initials';
}
