-- 570 · Se cierra la lectura directa de dni, aviso_salud, observaciones y contexto_entrenador
-- de «atletas» (plan B2.2 y B2.3, D14). Se leen con atletas_reservado() (mig 569).
--
-- Escribir no cambia: insert y update siguen como estaban.
-- OJO: desde aquí, «atletas» da SELECT por columnas. Una columna NUEVA necesita
--      grant select (columna) on public.atletas to authenticated;
--      y un select('*') sobre atletas con sesión de usuario da error de permiso.
-- Deshacer: grant select on public.atletas to authenticated;

do $$
declare v_cols text;
begin
  select string_agg(quote_ident(attname), ', ' order by attnum) into v_cols
    from pg_attribute
   where attrelid = 'public.atletas'::regclass and attnum > 0 and not attisdropped
     and attname not in ('dni', 'aviso_salud', 'observaciones', 'contexto_entrenador');
  execute 'revoke select on public.atletas from authenticated';
  execute format('grant select (%s) on public.atletas to authenticated', v_cols);
end $$;

notify pgrst, 'reload schema';
