-- Fişlerde hasta adı biçimi (lab geneli ayar)
-- Gönderi fişi, iş emri etiketi ve prova fişinde hasta adı nasıl basılsın:
--   initials   → "A. S."   (varsayılan — bugünkü davranış)
--   first_name → "Arzu S." (ad tam, soyadın baş harfi)
--   hidden     → basılmaz
-- Yalnız sütun ekler; varsayılan değer mevcut davranışı korur.

alter table public.lab_settings
  add column if not exists patient_name_print text not null default 'initials';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.lab_settings'::regclass
      and conname = 'lab_settings_patient_name_print_chk'
  ) then
    alter table public.lab_settings
      add constraint lab_settings_patient_name_print_chk
      check (patient_name_print in ('initials', 'first_name', 'hidden'));
  end if;
end $$;
