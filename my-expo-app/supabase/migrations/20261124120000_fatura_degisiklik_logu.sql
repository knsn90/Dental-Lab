-- Fatura değişiklik kaydı (2026-11-24)
-- Neden: ön ekstrede €158 indirim çıktı, kimin girdiği bilinemedi — fatura/kalem
-- değişiklikleri activity_logs'a hiç yazılmıyordu. Yalnız ileriye dönük.
--
-- Yazılanlar (entity_type 'invoice', entity_id = fatura, lab_id = faturanın lab'ı):
--   • Fatura oluşturdu / Faturayı sildi
--   • Faturayı düzenledi        — metadata.fields = [{field, old, new}] (durum, tarih, KDV, indirim, para birimi, kur, not, klinik, hekim)
--   • Fatura kalemi ekledi / düzenledi / sildi — metadata.line + fields (açıklama, adet, birim fiyat, indirim)
-- Toplam/vergi/e-fatura gibi hesaplanan sütunlar izlenmez (recalc tetikleyicileri gürültü yapmasın).
-- Faturayla aynı işlemde eklenen kalemler (create_invoice_from_order) ayrı ayrı yazılmaz;
-- fatura silinirken zincirleme silinen kalemler de yazılmaz.
-- Tetikleyiciler EXCEPTION-safe: log hatası asıl işlemi asla bozmaz.
-- Geri alma: rollbacks/20261124120000_fatura_degisiklik_logu.down.sql

CREATE OR REPLACE FUNCTION public._invoice_discount_text(p_type text, p_value numeric, p_currency text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE
    WHEN COALESCE(p_value, 0) <= 0 THEN NULL
    WHEN p_type = 'fixed' THEN trim(to_char(p_value, 'FM999999990.00')) || ' ' || COALESCE(p_currency, '')
    ELSE '%' || trim(to_char(p_value, 'FM999990.##'))
  END
$$;

CREATE OR REPLACE FUNCTION public._log_invoice_event(
  p_action text, p_invoice_id uuid, p_label text, p_lab_id uuid, p_metadata jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_name text; v_ut text; v_role text;
BEGIN
  IF v_actor IS NOT NULL THEN
    SELECT full_name, user_type, role INTO v_name, v_ut, v_role FROM profiles WHERE id = v_actor;
  END IF;
  INSERT INTO activity_logs (actor_id, actor_name, actor_type, action, entity_type, entity_id,
                             entity_label, metadata, lab_id)
  VALUES (v_actor, COALESCE(NULLIF(v_name, ''), 'Sistem'),
          _log_actor_type(v_ut, v_role),
          p_action, 'invoice', p_invoice_id, p_label, jsonb_strip_nulls(p_metadata), p_lab_id);
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

REVOKE ALL ON FUNCTION public._log_invoice_event(text, uuid, text, uuid, jsonb) FROM public, anon, authenticated;

-- Faturanın künyesi: no (taslakta yok) + klinik adı
CREATE OR REPLACE FUNCTION public._invoice_log_ctx(p_inv invoices)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object(
    'invoice_no', p_inv.invoice_number,
    'clinic', (SELECT c.name FROM clinics c WHERE c.id = p_inv.clinic_id))
$$;
REVOKE ALL ON FUNCTION public._invoice_log_ctx(invoices) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.log_invoice_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_inv invoices;
  v_f jsonb := '[]'::jsonb;
  v_label text;
  v_old text; v_new text;
BEGIN
  v_inv := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  v_label := COALESCE(v_inv.invoice_number, 'Taslak fatura');

  IF TG_OP = 'INSERT' THEN
    PERFORM _log_invoice_event('Fatura oluşturdu', NEW.id, v_label, NEW.lab_id,
      _invoice_log_ctx(NEW) || jsonb_build_object('invoice_status', NEW.status, 'currency', NEW.currency));
    RETURN NULL;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM _log_invoice_event('Faturayı sildi', OLD.id, v_label, OLD.lab_id,
      _invoice_log_ctx(OLD) || jsonb_build_object('invoice_status', OLD.status,
        'total', OLD.total, 'currency', OLD.currency));
    RETURN NULL;
  END IF;

  -- UPDATE: yalnız kullanıcı girdisi olan alanlar
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_f := v_f || jsonb_build_object('field', 'status', 'old', OLD.status, 'new', NEW.status); END IF;
  IF NEW.invoice_number IS DISTINCT FROM OLD.invoice_number THEN
    v_f := v_f || jsonb_build_object('field', 'invoice_number', 'old', OLD.invoice_number, 'new', NEW.invoice_number); END IF;
  IF NEW.issue_date IS DISTINCT FROM OLD.issue_date THEN
    v_f := v_f || jsonb_build_object('field', 'issue_date', 'old', OLD.issue_date, 'new', NEW.issue_date); END IF;
  IF NEW.due_date IS DISTINCT FROM OLD.due_date THEN
    v_f := v_f || jsonb_build_object('field', 'due_date', 'old', OLD.due_date, 'new', NEW.due_date); END IF;
  IF NEW.tax_rate IS DISTINCT FROM OLD.tax_rate THEN
    v_f := v_f || jsonb_build_object('field', 'tax_rate', 'old', OLD.tax_rate, 'new', NEW.tax_rate); END IF;
  v_old := _invoice_discount_text(OLD.discount_type, OLD.discount_value, OLD.currency);
  v_new := _invoice_discount_text(NEW.discount_type, NEW.discount_value, NEW.currency);
  IF v_new IS DISTINCT FROM v_old THEN
    v_f := v_f || jsonb_build_object('field', 'invoice_discount', 'old', v_old, 'new', v_new); END IF;
  IF NEW.currency IS DISTINCT FROM OLD.currency THEN
    v_f := v_f || jsonb_build_object('field', 'currency', 'old', OLD.currency, 'new', NEW.currency); END IF;
  IF NEW.rate_at_time IS DISTINCT FROM OLD.rate_at_time THEN
    v_f := v_f || jsonb_build_object('field', 'rate_at_time', 'old', OLD.rate_at_time, 'new', NEW.rate_at_time); END IF;
  IF NEW.notes IS DISTINCT FROM OLD.notes THEN
    v_f := v_f || jsonb_build_object('field', 'invoice_notes', 'old', OLD.notes, 'new', NEW.notes); END IF;
  IF NEW.clinic_id IS DISTINCT FROM OLD.clinic_id THEN
    v_f := v_f || jsonb_build_object('field', 'clinic_id', 'old',
      (SELECT name FROM clinics WHERE id = OLD.clinic_id), 'new', (SELECT name FROM clinics WHERE id = NEW.clinic_id)); END IF;
  IF NEW.doctor_id IS DISTINCT FROM OLD.doctor_id THEN
    v_f := v_f || jsonb_build_object('field', 'invoice_doctor', 'old',
      (SELECT full_name FROM doctors WHERE id = OLD.doctor_id), 'new', (SELECT full_name FROM doctors WHERE id = NEW.doctor_id)); END IF;

  IF jsonb_array_length(v_f) > 0 THEN
    PERFORM _log_invoice_event('Faturayı düzenledi', NEW.id, v_label, NEW.lab_id,
      _invoice_log_ctx(NEW) || jsonb_build_object('fields', v_f));
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.log_invoice_item_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_it invoice_items;
  v_inv invoices;
  v_f jsonb := '[]'::jsonb;
  v_old text; v_new text;
  v_action text;
BEGIN
  v_it := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  SELECT * INTO v_inv FROM invoices WHERE id = v_it.invoice_id;
  -- Zincirleme silme (fatura gitti) → ayrıca yazma
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF TG_OP = 'INSERT' THEN
    -- Faturayla aynı işlemde oluşturulan kalemler "Fatura oluşturdu" altında kalır
    IF v_inv.created_at = now() THEN RETURN NULL; END IF;
    v_action := 'Fatura kalemi ekledi';
    v_f := jsonb_build_array(
      jsonb_build_object('field', 'quantity', 'old', NULL, 'new', NEW.quantity),
      jsonb_build_object('field', 'unit_price', 'old', NULL, 'new', NEW.unit_price));
    v_new := _invoice_discount_text(NEW.discount_type, NEW.discount_value, v_inv.currency);
    IF v_new IS NOT NULL THEN
      v_f := v_f || jsonb_build_object('field', 'line_discount', 'old', NULL, 'new', v_new); END IF;
  ELSIF TG_OP = 'DELETE' THEN
    v_action := 'Fatura kalemini sildi';
    v_f := jsonb_build_array(
      jsonb_build_object('field', 'quantity', 'old', OLD.quantity, 'new', NULL),
      jsonb_build_object('field', 'unit_price', 'old', OLD.unit_price, 'new', NULL));
  ELSE
    v_action := 'Fatura kalemini düzenledi';
    IF NEW.description IS DISTINCT FROM OLD.description THEN
      v_f := v_f || jsonb_build_object('field', 'description', 'old', OLD.description, 'new', NEW.description); END IF;
    IF NEW.quantity IS DISTINCT FROM OLD.quantity THEN
      v_f := v_f || jsonb_build_object('field', 'quantity', 'old', OLD.quantity, 'new', NEW.quantity); END IF;
    IF NEW.unit_price IS DISTINCT FROM OLD.unit_price THEN
      v_f := v_f || jsonb_build_object('field', 'unit_price', 'old', OLD.unit_price, 'new', NEW.unit_price); END IF;
    v_old := _invoice_discount_text(OLD.discount_type, OLD.discount_value, v_inv.currency);
    v_new := _invoice_discount_text(NEW.discount_type, NEW.discount_value, v_inv.currency);
    IF v_new IS DISTINCT FROM v_old THEN
      v_f := v_f || jsonb_build_object('field', 'line_discount', 'old', v_old, 'new', v_new); END IF;
    IF jsonb_array_length(v_f) = 0 THEN RETURN NULL; END IF;
  END IF;

  PERFORM _log_invoice_event(v_action, v_inv.id, COALESCE(v_inv.invoice_number, 'Taslak fatura'), v_inv.lab_id,
    _invoice_log_ctx(v_inv) || jsonb_build_object('line', v_it.description, 'currency', v_inv.currency, 'fields', v_f));
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.log_invoice_change() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.log_invoice_item_change() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS zz_log_invoice_change ON public.invoices;
CREATE TRIGGER zz_log_invoice_change
  AFTER INSERT OR UPDATE OR DELETE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.log_invoice_change();

DROP TRIGGER IF EXISTS zz_log_invoice_item_change ON public.invoice_items;
CREATE TRIGGER zz_log_invoice_item_change
  AFTER INSERT OR UPDATE OR DELETE ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION public.log_invoice_item_change();
