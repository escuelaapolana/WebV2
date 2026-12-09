-- 566 · Registro de migraciones aplicadas (plan maestro B0.3)
--
-- Hasta ahora, saber si una migración estaba aplicada en la base real
-- dependía de la memoria. Desde aquí, cada vez que se aplica una con
-- `python3 herramientas/migracion.py aplicar migraciones/NNN_x.sql`
-- queda su fila: fichero, huella del contenido, quién y cuándo.
--
-- Las anteriores (001–565, sin las de demostración, que se han movido a
-- migraciones/demo/) se dan por aplicadas con «registrada después» = true:
-- el esquema real las contiene, pero no consta la fecha exacta.
--
-- Solo administración la lee; se escribe desde psql (superusuario).

create table if not exists public.migraciones_aplicadas (
  fichero           text primary key,          -- p. ej. 566_migraciones_aplicadas.sql
  numero            int,
  huella            text,                      -- sha1 del fichero al aplicarlo
  aplicada_en       timestamptz not null default now(),
  aplicada_por      text,
  registrada_despues boolean not null default false
);
alter table public.migraciones_aplicadas enable row level security;
revoke all on public.migraciones_aplicadas from anon, authenticated;
grant select on public.migraciones_aplicadas to authenticated;
drop policy if exists migraciones_aplicadas_admin on public.migraciones_aplicadas;
create policy migraciones_aplicadas_admin on public.migraciones_aplicadas
  for select to authenticated using ((select public.es_admin()));
