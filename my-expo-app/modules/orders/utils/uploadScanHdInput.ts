// modules/orders/utils/uploadScanHdInput.ts
//
// Yüksek detaylı yeniden kurma girdisi: yüz+kafa taramasının karelerini depoya yükler ve
// işi kuyruğa bırakır. Telefonda model yalnız düşük ayrıntıda kurulabildiği için aynı kareler
// bir Mac işçisinde (tools/scan-hd-worker) yeniden kurulur; sonuç aynı siparişe ek dosya gelir.
//
// - Lab'da `scan_hd` özelliği kapalıysa HİÇBİR ŞEY yüklenmez (varsayılan kapalı).
// - Kareler work_order_photos'a yazılmaz → sipariş eklerinde görünmez; işçi işi bitirince siler.
// - Arka planda çalışır; hata kullanıcıya gösterilmez (asıl tarama zaten yüklendi).

import { Directory, File } from 'expo-file-system';
import { supabase } from '../../../core/api/supabase';

const BUCKET = 'work-order-photos';
const PARALLEL = 3;

interface Options {
  workOrderId: string;
  /** Asıl taramanın depo klasörü: orders/<sipariş>/facescan-<ts> */
  folder: string;
  hdManifest: string;
  hdPhotosDir: string;
}

function toUri(path: string): string {
  return path.startsWith('file://') ? path : `file://${path}`;
}

async function uploadOne(uri: string, name: string, mime: string, storagePath: string): Promise<boolean> {
  const fd = new FormData();
  fd.append('file', { uri, name, type: mime } as any);
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(storagePath, fd, { contentType: mime, upsert: false });
  return !error;
}

export async function uploadScanHdInput({ workOrderId, folder, hdManifest, hdPhotosDir }: Options): Promise<void> {
  try {
    const { data: enabled } = await supabase.rpc('scan_hd_enabled', { p_work_order_id: workOrderId });
    if (enabled !== true) return;

    const photos = new Directory(toUri(hdPhotosDir))
      .list()
      .filter((e): e is File => e instanceof File && /^shot_\d+\.jpg$/i.test(e.name))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (photos.length < 8) return;

    // İş, yükleme BAŞLAMADAN açılır (uploading). Yükleme yarıda kalırsa (uygulama kapandı, ağ koptu)
    // işçi bu kayıttan klasörü bulur ve yarım kalan kareleri siler → sahipsiz hasta fotoğrafı kalmaz.
    const { data: jobId } = await supabase.rpc('enqueue_scan_hd_job', {
      p_work_order_id: workOrderId, p_folder: folder,
    });
    if (!jobId) return;

    const base = `${folder}/hd-input`;
    let done = 0;
    let bytes = 0;
    let next = 0;
    async function lane() {
      while (next < photos.length) {
        const f = photos[next++];
        if (await uploadOne(f.uri, f.name, 'image/jpeg', `${base}/${f.name}`)) {
          done += 1;
          bytes += f.size ?? 0;
        }
      }
    }
    await Promise.all(Array.from({ length: PARALLEL }, lane));

    // Eksik kareyle kurulum bozulur: en az %90'ı gitmediyse iş sıraya girmez (uploading kalır);
    // işçi süresi dolan yüklemeyi temizler.
    if (done * 10 < photos.length * 9) return;
    // Kayıt dosyası EN SON: işçi onu görürse karelerin tamam olduğunu bilir.
    if (!(await uploadOne(toUri(hdManifest), 'hd_input.json', 'application/json', `${base}/hd_input.json`))) return;

    await supabase.rpc('scan_hd_job_uploaded', {
      p_job_id: jobId, p_shot_count: done, p_input_bytes: bytes,
    });
  } catch {
    // sessiz: asıl tarama yüklendi, yüksek detay isteğe bağlı bir ek
  }
}
