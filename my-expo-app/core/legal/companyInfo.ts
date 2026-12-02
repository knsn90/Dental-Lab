// core/legal/companyInfo.ts
// Yasal/iyzico public sayfalarında kullanılan şirket bilgileri — TEK KAYNAK.
//
// COMPANY  = Siman platformunun SAHİBİ ve sağlayıcısı (tüm fikri mülkiyet ve
//            yasal haklar). Hesap/üyelik verisinde veri sorumlusu; laboratuvarların
//            iş emri/hasta verisinde veri işleyen.
// Genel/herkese açık alanların TAMAMI COMPANY'yi gösterir. Laboratuvarlar (ör.
// NexaDent) yalnız platformdan hizmet alan müşteri olarak uygulama içinde görünür;
// lab ürünlerinde satıcı bilgisi sipariş ekranı/faturadan (labs tablosu) gelir.
//
// Köşeli parantezli değerler YER TUTUCUDUR — yayına almadan önce doldurun.
// Hepsini bulmak için: grep -rn "DOLDURULACAK" core/legal
export const COMPANY = {
  brand:      'Siman',
  legalName:  'ESENKİM İNŞAAT SANAYİ VE TİCARET LİMİTED ŞİRKETİ', // [DOLDURULACAK: sicildeki tam yazım teyidi]
  address:    'Atatürk Mah. Vatan Cad. No: 21, ESF Apt. D: 3, Ataşehir / İstanbul',
  vkn:        '[VKN — DOLDURULACAK]',
  taxOffice:  '[VERGİ DAİRESİ — DOLDURULACAK]',
  mersis:     '[MERSİS — DOLDURULACAK]',
  kep:        '',                      // varsa KEP adresi
  email:      'info@esenkim.com',
  phone:      '0216 606 66 22',
  website:    'https://siman.app',
} as const;
