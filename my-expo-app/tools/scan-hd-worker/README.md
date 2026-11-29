# Yüksek detaylı tarama işçisi (Mac)

Telefon, yüz+kafa taramasını yalnız en düşük ayrıntıda kurabilir (iOS, fotogrametride tek seviye
sunar: `.reduced`, ~25 bin yüzey). Bu işçi aynı kareleri bir Mac'te `.medium` / `.full` ayrıntıda
yeniden kurar ve sonucu aynı siparişe **ek dosya** olarak yükler. Telefondaki sonuç değişmez.

## Akış

1. Telefon (lab'da `scan_hd` özelliği açıksa) tarama bitince `enqueue_scan_hd_job` ile işi açar
   (`uploading`), kareleri `orders/<sipariş>/facescan-<ts>/hd-input/` altına yükler, bitince
   `scan_hd_job_uploaded` ile sıraya sokar (`queued`). Yükleme 6 saatte bitmezse işçi kareleri siler.
2. İşçi `scan_hd_jobs` kuyruğundan işi alır, kareleri indirir, modeli kurar.
3. Model, telefondakiyle **aynı kafa çerçevesine** (mm, +Y yukarı, +Z yüzün önü) oturtulur:
   telefonun kullandığı çapa ve merkez düzeltmesi girdiyle gelir (`hd_input.json`), Mac aynısını uygular.
   Hizalama/kesme kodu uygulamadakiyle aynı dosyalardır (`modules/ar-scanner/ios/Exporters`).
4. Sonuç `orders/<sipariş>/facescan-<ts>-hd/` altına yüklenir, `work_order_photos`'a
   "3D Yüz Tarama (HD)" başlığıyla yazılır.
5. Kareler depodan **silinir** (hasta yüz fotoğrafı; yalnız iş süresince durur).

## Kurulum

```bash
./build.sh
mkdir -p ~/.config/siman-scan-hd
```

`~/.config/siman-scan-hd/config.json` (depoya GİRMEZ; service role anahtarı içerir):

```json
{ "supabaseUrl": "https://<proje>.supabase.co", "serviceRoleKey": "<service role>", "detail": "medium", "pollSeconds": 30 }
```

`detail`: `medium` (8 GB Mac için önerilen) ya da `full` (tutmazsa kendiliğinden `medium` denenir).

## Çalıştırma

```bash
./build/scan-hd-worker run     # kuyruğu sürekli izler
./build/scan-hd-worker once    # sıradaki tek işi yapar
./build/scan-hd-worker local <girdi klasörü> <çıktı klasörü> medium   # ağsız deneme
```

Mac uyursa işçi durur; yarıda kalan iş 3 saat sonra yeniden sıraya alınır, 3 denemede başarısız sayılır.

## Bir lab'da açmak

```sql
insert into lab_feature_flags (lab_id, key, enabled) values ('<lab id>', 'scan_hd', true)
on conflict (lab_id, key) do update set enabled = true;
```

## Yerel karşılaştırma — tanı paketi (Faz 1)

Ağ, veritabanı ya da anahtar GEREKMEZ (`config.json` okunmaz). Girdi, telefondaki tanı modunun
dışa aktardığı paketin açılmış hâlidir.

```bash
./build/scan-hd-worker bench <paket klasörü> <çıktı klasörü> \
    [--sets original,masked] [--details reduced,medium,full]
```

- Her küme × ayrıntı için **tek kurulum** (ayrı süreç) → varsayılan 6 kurulum. Kesim KAPALI
  (`diag/stages/02_transformed`) ve AÇIK (`03_cropped`) ağlar aynı kurulumdan çıkar → 12 ağ.
- **Katı kip:** istenen ayrıntı tutmazsa alt ayrıntıya inilmez; kurulum raporda "başarısız" görünür
  (8 GB Mac'te `full` bellek yüzünden düşebilir — bu da bir sonuçtur).
- Kesimin attığı yüzler `03_removed.obj` (gruplar: `removed_volume` / `removed_flatcap` /
  `removed_islands`), kesim hacmi `crop_volume.obj`. Hepsi aynı kafa çerçevesinde, mm.
- Ortak çerçeve: paketteki `Model/hd_input.json` (telefonun çerçevesi), yoksa ilk başarılı kurulumunki.
  `report.md` karşılaştırmadan önce çerçevenin aynı olduğunu ölçerek doğrular.
- Çıktı: `report.md` + `report.json` (köşe/yüz, sınır kenarı/halkası, parça, sınır kutusu, atılan
  yüzler, süre, istenen/gerçek ayrıntı, fitScale). Ağlar düzeltilmez, yumuşatılmaz, delik doldurulmaz.
- Paket hasta verisi içerir: çıktı klasörünü buluta/depoya koymayın, işiniz bitince silin.
