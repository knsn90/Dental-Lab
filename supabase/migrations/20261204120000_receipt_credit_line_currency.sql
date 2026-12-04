-- Tahsilat alacağı paranın alındığı para biriminde (kullanıcı 2026-12-04: "İkisini de yap").
--
-- Sorun: 42.000 TL nakit fiş → 12.980 TL iki TL faturaya düştü, kalan 29.020 TL baz (EUR) alacak
-- olarak kaldı. (a) v_clinic_balance_ccy alacağı yalnız baz para (EUR) bakiyesinden düşüyordu → TL
-- bakiyesi alacağı görmüyordu. (b) Sonraki alacak uygulamaları (fatura kesilince) satırları geçmiyordu,
-- baz → faturanın kuru ile çevriliyordu → kur kayması.
--
-- Çözüm:
--   _receipt_open_lines(fiş, tavan): fişin para birimi başına KALAN tutarı (satır − bu fişin o paradaki
--   ödemeleri) fişin kendi kuruyla; bazı `tavan`ı (dağıtılmamış baz) aşmaz.
--   alloc_receipt_to_invoices: her çağrıda kalan satırları geçer → aynı para faturalara fişin kuruyla.
--   v_clinic_balance_ccy: dağıtılmamış alacak satırın para biriminde düşer; satırla açıklanamayan artık
--   (eski satırsız fiş) eskisi gibi baz parada.

create or replace function public._receipt_open_lines(p_receipt_id uuid, p_cap numeric)
returns table(currency text, amount numeric, rate numeric, amount_base numeric)
language sql stable
set search_path to 'public'
as $$
  with g as (
    select l.currency, sum(l.amount) as amt, sum(l.amount_base) as base
      from clinic_receipt_lines l
     where l.receipt_id = p_receipt_id and l.amount > 0 and l.rate > 0
     group by l.currency
  ), pd as (
    select p.currency, sum(p.amount) as amt
      from payments p
     where p.receipt_id = p_receipt_id and coalesce(p.payment_method, '') <> 'indirim'
     group by p.currency
  ), rem as (
    select g.currency, greatest(0, g.amt - coalesce(pd.amt, 0)) as rem_amt, g.base / g.amt as rt
      from g left join pd on pd.currency = g.currency
  ), cum as (
    select rem.*, round(rem_amt * rt, 2) as rb,
           coalesce(sum(round(rem_amt * rt, 2)) over (order by currency
                    rows between unbounded preceding and 1 preceding), 0) as before
      from rem
  ), capped as (
    select cum.*, greatest(0, least(rb, coalesce(p_cap, 0) - before)) as cb from cum
  )
  select currency,
         case when cb >= rb then rem_amt else round(cb / rt, 2) end,
         rt,
         cb
    from capped
   where cb > 0 and rem_amt > 0
   order by currency;
$$;

create or replace function public.alloc_receipt_to_invoices(p_receipt_id uuid, p_clinic_id uuid, p_base numeric, p_base_ccy text, p_date date, p_method text, p_invoice_ids uuid[] default null::uuid[])
 returns numeric
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_lines jsonb := '[]'::jsonb;
  v_alloc numeric := 0;
  v_lab   uuid;
  pl      record;
begin
  -- Ödemenin lab'ı kliniğin lab'ı: auto_set_lab_id oturum lab'ına dayanır, oturumsuz (sistem) çağrıda NULL kalıyordu
  select lab_id into v_lab from public.clinics where id = p_clinic_id;

  -- Eşzamanlı tahsilatlar aynı faturayı iki kez kapatmasın
  perform 1 from public.invoices
   where clinic_id = p_clinic_id and status in ('kesildi', 'kismi_odendi') and total > paid_amount
   for update;

  -- Her dağıtımda fişin KALAN satırları (para birimi başına, fişin kuruyla): ilk dağıtımda tüm satırlar,
  -- sonraki alacak uygulamalarında kalan kısım → aynı para faturalara kur kayması olmadan düşer.
  select coalesce(jsonb_agg(jsonb_build_object('currency', o.currency, 'amount', o.amount, 'rate', o.rate)), '[]'::jsonb)
    into v_lines
    from public._receipt_open_lines(p_receipt_id, p_base) o;

  for pl in select * from public._receipt_alloc_plan(p_clinic_id, v_lines, p_base, p_invoice_ids) loop
    insert into public.payments (lab_id, invoice_id, amount, payment_date, payment_method,
                                 currency, rate_at_time, amount_base, base_currency_at_time,
                                 receipt_id, received_by)
    values (v_lab, pl.invoice_id, pl.amount, p_date, p_method,
            pl.currency, pl.rate, pl.amount_base, p_base_ccy,
            p_receipt_id, auth.uid());
    v_alloc := v_alloc + pl.amount_base;
  end loop;
  return v_alloc;
end $function$;

create or replace view public.v_clinic_balance_ccy
with (security_invoker = true) as
 SELECT c.id AS clinic_id,
    c.name AS clinic_name,
    i.lab_id,
    COALESCE(i.currency, 'TRY'::text) AS currency,
    count(DISTINCT i.id) FILTER (WHERE i.status <> ALL (ARRAY['iptal'::text, 'taslak'::text])) AS invoice_count,
    COALESCE(sum(i.total) FILTER (WHERE i.status <> ALL (ARRAY['iptal'::text, 'taslak'::text])), 0::numeric) AS total_billed,
    COALESCE(sum(i.paid_amount) FILTER (WHERE i.status <> ALL (ARRAY['iptal'::text, 'taslak'::text])), 0::numeric) AS total_paid,
    COALESCE(sum(i.total - i.paid_amount) FILTER (WHERE i.status <> ALL (ARRAY['iptal'::text, 'taslak'::text])), 0::numeric) - COALESCE(cr.credit, 0::numeric) - COALESCE(sd.credit, 0::numeric) AS balance,
    COALESCE(sum(i.total - i.paid_amount) FILTER (WHERE (i.status <> ALL (ARRAY['iptal'::text, 'taslak'::text])) AND i.due_date < lab_today(i.lab_id) AND i.paid_amount < i.total), 0::numeric) AS overdue_amount,
    COALESCE(sum(i.total - i.paid_amount) FILTER (WHERE (i.status <> ALL (ARRAY['iptal'::text, 'taslak'::text])) AND i.paid_amount < i.total AND (i.due_date IS NULL OR i.due_date >= lab_today(i.lab_id))), 0::numeric) AS aging_current,
    COALESCE(sum(i.total - i.paid_amount) FILTER (WHERE (i.status <> ALL (ARRAY['iptal'::text, 'taslak'::text])) AND i.paid_amount < i.total AND i.due_date IS NOT NULL AND (lab_today(i.lab_id) - i.due_date) >= 1 AND (lab_today(i.lab_id) - i.due_date) <= 30), 0::numeric) AS aging_30,
    COALESCE(sum(i.total - i.paid_amount) FILTER (WHERE (i.status <> ALL (ARRAY['iptal'::text, 'taslak'::text])) AND i.paid_amount < i.total AND i.due_date IS NOT NULL AND (lab_today(i.lab_id) - i.due_date) >= 31 AND (lab_today(i.lab_id) - i.due_date) <= 60), 0::numeric) AS aging_60,
    COALESCE(sum(i.total - i.paid_amount) FILTER (WHERE (i.status <> ALL (ARRAY['iptal'::text, 'taslak'::text])) AND i.paid_amount < i.total AND i.due_date IS NOT NULL AND (lab_today(i.lab_id) - i.due_date) > 60), 0::numeric) AS aging_90,
    min(i.due_date) FILTER (WHERE (i.status <> ALL (ARRAY['iptal'::text, 'taslak'::text])) AND i.due_date < lab_today(i.lab_id) AND i.paid_amount < i.total) AS oldest_overdue_date,
    COALESCE(cr.credit, 0::numeric) + COALESCE(sd.credit, 0::numeric) AS unallocated_credit,
    GREATEST(0::numeric, COALESCE(sum(i.total - i.paid_amount) FILTER (WHERE (i.status <> ALL (ARRAY['iptal'::text, 'taslak'::text])) AND i.due_date < lab_today(i.lab_id) AND i.paid_amount < i.total), 0::numeric) - COALESCE(cr.credit, 0::numeric) - COALESCE(sd.credit, 0::numeric)) AS overdue_net,
    COALESCE(sd.total, 0::numeric) AS statement_discount_total
   FROM clinics c
     JOIN invoices i ON i.clinic_id = c.id
     LEFT JOIN ( SELECT x.clinic_id, x.currency, sum(x.credit) AS credit
           FROM ( -- satırın para biriminde kalan alacak (fişin kuruyla)
                  SELECT r.clinic_id, o.currency, o.amount AS credit
                    FROM clinic_receipts r
                    CROSS JOIN LATERAL _receipt_open_lines(r.id, r.total_base - r.allocated_base) o
                   WHERE r.total_base > r.allocated_base
                  UNION ALL
                  -- satırla açıklanamayan artık (satırsız eski fiş) → baz para
                  SELECT r.clinic_id, r.base_currency,
                         r.total_base - r.allocated_base
                         - COALESCE((SELECT sum(o2.amount_base)
                                       FROM _receipt_open_lines(r.id, r.total_base - r.allocated_base) o2), 0)
                    FROM clinic_receipts r
                   WHERE r.total_base > r.allocated_base) x
          WHERE x.credit > 0
          GROUP BY x.clinic_id, x.currency) cr ON cr.clinic_id = c.id AND cr.currency = COALESCE(i.currency, 'TRY'::text)
     LEFT JOIN ( SELECT d.lab_id,
            d.clinic_id,
            d.currency,
            sum(d.amount - COALESCE(dp.pay, 0::numeric)) AS credit,
            sum(d.amount) AS total
           FROM v_statement_discount_effective d
             LEFT JOIN ( SELECT p.statement_discount_id,
                    sum(p.amount) AS pay
                   FROM payments p
                     JOIN invoices pinv ON pinv.id = p.invoice_id
                  WHERE p.statement_discount_id IS NOT NULL AND pinv.status <> 'iptal'::text
                  GROUP BY p.statement_discount_id) dp ON dp.statement_discount_id = d.id
          GROUP BY d.lab_id, d.clinic_id, d.currency) sd ON sd.lab_id = i.lab_id AND sd.clinic_id = c.id AND sd.currency = COALESCE(i.currency, 'TRY'::text)
  GROUP BY c.id, c.name, i.lab_id, (COALESCE(i.currency, 'TRY'::text)), cr.credit, sd.credit, sd.total;
