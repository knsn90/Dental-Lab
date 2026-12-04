-- Hesap ekstresi: sipariş açılır açılmaz ekstrede görünsün (kullanıcı 2026-12-02).
-- v_unbilled_work_orders ile AYNI kurallar (iptal fatura sayılmaz, ücretsiz revizyon hariç),
-- tek fark: yalnız teslim edilenler değil, iptal edilmemiş TÜM faturasız işler + iş durumu.
-- v_unbilled_work_orders'a DOKUNULMAZ: aylık toplu fatura cron'u, Denty ve panolar onu
-- "teslim edilmiş" anlamıyla kullanıyor. Salt okunur; security_invoker → mevcut RLS geçerli.

create or replace view public.v_statement_open_orders
with (security_invoker = on) as
select wo.id as work_order_id,
       wo.lab_id,
       wo.order_number,
       wo.patient_name,
       wo.work_type,
       wo.status::text as status,
       wo.delivery_date,
       wo.delivered_at,
       wo.created_at,
       d.id as doctor_id,
       d.full_name as doctor_name,
       d.clinic_id,
       c.name as clinic_name,
       coalesce((select sum(oi.quantity::numeric * oi.price) from order_items oi where oi.work_order_id = wo.id), 0::numeric) as estimated_total,
       (select count(*) from order_items oi where oi.work_order_id = wo.id) as item_count,
       coalesce((select jsonb_object_agg(t.ccy, t.total)
                 from (select coalesce(oi.currency, ls.default_currency, 'TRY'::text) as ccy,
                              sum(oi.quantity::numeric * oi.price) as total
                       from order_items oi
                       where oi.work_order_id = wo.id
                       group by coalesce(oi.currency, ls.default_currency, 'TRY'::text)) t), '{}'::jsonb) as totals_by_currency
from work_orders wo
left join doctors d on d.id = wo.doctor_id
left join clinics c on c.id = d.clinic_id
left join lab_settings ls on ls.lab_id = wo.lab_id
where wo.status <> 'iptal'::work_order_status
  and not _is_free_revision(wo.id)
  and not exists (select 1
                  from invoice_orders io
                  join invoices inv on inv.id = io.invoice_id
                  where io.work_order_id = wo.id and inv.status <> 'iptal'::text);

revoke all on public.v_statement_open_orders from anon, public;
grant select on public.v_statement_open_orders to authenticated, service_role;

comment on view public.v_statement_open_orders is
  'Ekstre: iptal edilmemiş, faturasız (iptal fatura hariç), ücretsiz revizyon olmayan TÜM işler + durum. Bakiyeye dahil DEĞİL; yalnız "kesinleşmemiş kalemler" listesi.';
