import React from 'react';
import { LegalShell, H, P, LI } from '../../core/legal/LegalShell';
import { COMPANY } from '../../core/legal/companyInfo';

// Siman ÜYELİK satışı sözleşmesi (SATICI = platform sahibi). Laboratuvarların kendi
// ürün satışları bu sözleşmenin konusu değildir. Eski NexaDent sürümü:
// legal/nexadent-arsiv/mesafeli-satis.tsx.txt
export default function MesafeliSatis() {
  return (
    <LegalShell title="Mesafeli Satış Sözleşmesi" updated="2026">
      <H>1. Taraflar</H>
      <P>
        İşbu sözleşme, aşağıda bilgileri yer alan SATICI ile hizmeti sipariş eden
        ALICI arasında, 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli
        Sözleşmeler Yönetmeliği hükümlerine uygun olarak elektronik ortamda kurulmuştur.
      </P>
      <H>SATICI</H>
      <P>
        Ünvan: {COMPANY.legalName}{'\n'}
        Adres: {COMPANY.address}{'\n'}
        Vergi dairesi: {COMPANY.taxOffice}{'\n'}
        VKN: {COMPANY.vkn}{COMPANY.mersis ? `\nMERSİS: ${COMPANY.mersis}` : ''}{'\n'}
        E-posta: {COMPANY.email}{COMPANY.phone ? `\nTelefon: ${COMPANY.phone}` : ''}
      </P>
      <P>
        ALICI: {COMPANY.brand} üyeliği satın alan laboratuvar, klinik veya hekim (üyelik
        sırasında beyan edilen ünvan, adres ve iletişim bilgileri esas alınır).
      </P>

      <H>2. Sözleşmenin Konusu</H>
      <P>
        İşbu sözleşmenin konusu, ALICI'nın {COMPANY.brand} platformu ({COMPANY.website})
        {' '}üzerinden satın aldığı üyelik planı kapsamında bulut tabanlı laboratuvar yönetim
        yazılımına erişim ve kullanım hizmetinin sunulmasına ilişkin tarafların hak ve
        yükümlülüklerinin belirlenmesidir.
      </P>
      <P>
        Laboratuvarların platform üzerinden kendi müşterilerine sattığı diş protezi ürün
        ve hizmetleri bu sözleşmenin konusu değildir; bu satışlarda satıcı ilgili
        laboratuvardır.
      </P>

      <H>3. Hizmet ve Bedel</H>
      <P>
        Üyelik planının kapsamı (kullanıcı sayısı, modüller vb.), süresi ve bedeli
        satın alma ekranında gösterilir ve düzenlenen faturada yer alır. Bedele KDV'nin
        dahil olup olmadığı satın alma ekranında belirtilir.
      </P>

      <H>4. Ödeme</H>
      <LI>Üyelik bedeli, satın alma sırasında lisanslı bir ödeme kuruluşu aracılığıyla kredi/banka kartı ile tahsil edilir.</LI>
      <LI>Kart bilgileri SATICI tarafından saklanmaz; ödeme kuruluşu tarafından 256-bit SSL ile işlenir.</LI>
      <LI>Üyeliğin yenilenme koşulları satın alma ekranında belirtilir.</LI>

      <H>5. Hizmetin İfası</H>
      <P>
        Hizmet, ödemenin onaylanmasıyla ALICI'nın hesabında elektronik olarak kullanıma
        açılır. Fiziksel teslimat yapılmaz.
      </P>

      <H>6. Cayma Hakkı</H>
      <P>
        {COMPANY.brand}, ticari ve mesleki amaçla sunulan bir işletmeler arası hizmettir.
        ALICI'nın tüketici sayıldığı durumlarda, Mesafeli Sözleşmeler Yönetmeliği md. 15/1-ğ
        uyarınca elektronik ortamda anında ifa edilen hizmetlerde cayma hakkı bulunmaz.
        Üyelik iptali ve ücret iadesi, Üyelik İptal ve İade Koşulları sayfasında
        düzenlenmiştir.
      </P>

      <H>7. Uyuşmazlıkların Çözümü</H>
      <P>
        İşbu sözleşmeden doğabilecek uyuşmazlıklarda, Ticaret Bakanlığı'nca ilan edilen
        parasal sınırlar dâhilinde Tüketici Hakem Heyetleri ile Tüketici Mahkemeleri
        yetkilidir. Taraflar arası ticari ilişkilerde genel hükümler uygulanır.
      </P>

      <H>8. Yürürlük</H>
      <P>
        ALICI, siparişi elektronik ortamda onayladığında işbu sözleşmenin tüm koşullarını
        kabul etmiş sayılır.
      </P>
    </LegalShell>
  );
}
