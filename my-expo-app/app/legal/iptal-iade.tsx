import React from 'react';
import { LegalShell, H, P, LI } from '../../core/legal/LegalShell';
import { COMPANY } from '../../core/legal/companyInfo';

// Siman üyelik iptal/iade koşulları. Köşeli parantezli alanlar iş kararı
// gerektirir (Esenkim belirleyecek) — yayından önce doldurulmalı.
export default function IptalIade() {
  return (
    <LegalShell title="Üyelik İptal ve İade Koşulları" updated="2026">
      <P>
        Bu koşullar {COMPANY.brand} platformu üyeliklerine uygulanır. Laboratuvarlardan
        platform üzerinden sipariş edilen diş protezi ürünlerinin teslimat ve iadesi, ilgili
        laboratuvarın koşullarına tabidir.
      </P>

      <H>Teslimat</H>
      <P>
        {COMPANY.brand} bir yazılım hizmetidir; fiziksel teslimat yapılmaz. Üyelik, ödeme
        onaylandığında hesabınızda elektronik olarak kullanıma açılır.
      </P>

      <H>Üyelik İptali</H>
      <LI>İptal talebinizi {COMPANY.email} adresine iletebilirsiniz.</LI>
      <LI>İptalin geçerlilik tarihi: [DOLDURULACAK]</LI>

      <H>Ücret İadesi</H>
      <LI>Mükerrer veya hatalı tahsilatlarda bedel, aynı ödeme yöntemine iade edilir.</LI>
      <LI>Kullanılmayan süre için iade: [DOLDURULACAK]</LI>
      <LI>Kart iadeleri, bankanıza bağlı olarak genellikle birkaç iş günü içinde hesabınıza yansır.</LI>

      <H>Verileriniz</H>
      <P>
        Üyelik sona erdiğinde verilerinizin saklanması, dışa aktarılması ve silinmesi
        Gizlilik Sözleşmesi'ne tabidir.
      </P>

      <H>İletişim</H>
      <P>{COMPANY.brand} · {COMPANY.email}{COMPANY.phone ? ` · ${COMPANY.phone}` : ''}</P>
    </LegalShell>
  );
}
