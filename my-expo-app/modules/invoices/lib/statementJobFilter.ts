// Ekstre: kesinleşmemiş işlerin üretim durumu + çıktı (PDF/Yazdır) süzgeci.
// Kullanıcı (2026-12-02): "sipariş açılan bütün işler anında ekstreye düşsün … önünde
// üretimde ve bitenlere teslim edildi diye ibare yazılsın … bir kliniğe sadece bitmişleri,
// birine hepsini gönderebilelim". Bakiyeye ETKİSİ YOK — yalnız "kesinleşmemiş kalemler".
// Saf yardımcı — node --test doğrudan çalıştırır.

export type ProductionState = 'production' | 'delivered';
export type JobFilter = 'all' | 'delivered' | 'production';
export const JOB_FILTERS: readonly JobFilter[] = ['all', 'delivered', 'production'];

/**
 * İş emri durumundan ibare. Yalnız `teslim_edildi` "Teslim edildi"; diğer her durum
 * (alındı, aşamada, kalite kontrol, teslimata hazır, kuryede…) "Üretimde".
 * Durum bilinmiyorsa (ör. çok siparişli toplu taslak) `fallback` — taslaklar teslimde
 * oluştuğu için varsayılan "delivered".
 */
export function productionStateOf(status: string | null | undefined, fallback: ProductionState = 'delivered'): ProductionState {
  if (!status) return fallback;
  return status === 'teslim_edildi' ? 'delivered' : 'production';
}

/** Süzgeç: 'all' hepsini; diğerleri yalnız eşleşen durumu bırakır. Durumu olmayan satır 'delivered' sayılır. */
export function filterByJobState<T extends { production?: ProductionState | null }>(rows: T[], f: JobFilter): T[] {
  if (f === 'all') return rows;
  return rows.filter(r => (r.production ?? 'delivered') === f);
}
