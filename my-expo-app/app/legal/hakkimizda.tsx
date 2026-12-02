import React from 'react';
import { LegalShell, H, P, LI } from '../../core/legal/LegalShell';
import { COMPANY } from '../../core/legal/companyInfo';

export default function Hakkimizda() {
  return (
    <LegalShell title="Hakkımızda">
      <P>
        {COMPANY.brand}, diş laboratuvarlarının iş emirlerini, üretim aşamalarını,
        kurye/teslimat süreçlerini ve klinik cari/fatura işlemlerini uçtan uca yönettiği
        bulut tabanlı laboratuvar yönetim platformudur ({COMPANY.website}).
      </P>
      <P>
        {COMPANY.brand} platformunun ve tüm yazılım, marka ve içeriklerinin sahibi
        {' '}{COMPANY.legalName}'dir. Platform üzerindeki tüm fikri mülkiyet ve yasal haklar
        bu şirkete aittir.
      </P>
      <H>Platform Özellikleri</H>
      <LI>Klinik/hekim ile laboratuvar arasında iş emri ve sipariş yönetimi</LI>
      <LI>Üretim aşamaları ve teknisyen iş takibi</LI>
      <LI>Kurye ve teslimat takibi</LI>
      <LI>Fatura, cari hesap ve tahsilat yönetimi</LI>
      <LI>Stok ve malzeme yönetimi</LI>

      <H>Çalışma Modeli</H>
      <P>
        {COMPANY.brand}, laboratuvarlara üyelik modeliyle sunulur. Laboratuvarlar, klinik ve
        hekim müşterilerini platforma davet ederek iş emirlerini dijital olarak yönetir.
        Diş protezi ürün ve hizmetleri, platformu kullanan laboratuvarlar tarafından sunulur.
      </P>

      <H>İletişim</H>
      <P>
        {COMPANY.brand}{'\n'}
        Adres: {COMPANY.address}{'\n'}
        E-posta: {COMPANY.email}
        {COMPANY.phone ? `\nTelefon: ${COMPANY.phone}` : ''}
      </P>
    </LegalShell>
  );
}
