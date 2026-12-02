-- Geri alma: fatura değişiklik kaydı (20261124120000). Yazılmış loglar kalır.
DROP TRIGGER IF EXISTS zz_log_invoice_change ON public.invoices;
DROP TRIGGER IF EXISTS zz_log_invoice_item_change ON public.invoice_items;
DROP FUNCTION IF EXISTS public.log_invoice_change();
DROP FUNCTION IF EXISTS public.log_invoice_item_change();
DROP FUNCTION IF EXISTS public._invoice_log_ctx(invoices);
DROP FUNCTION IF EXISTS public._log_invoice_event(text, uuid, text, uuid, jsonb);
DROP FUNCTION IF EXISTS public._invoice_discount_text(text, numeric, text);
