-- 567 · Registro de copias de seguridad (plan maestro B0.7)
--
-- Las copias se hacen en el Mac de Andrés (launchd: diaria 3:30, completa el
-- domingo 4:15) y se suben al Drive del club. Desde el servidor no se veían,
-- así que si el Mac se quedaba apagado una semana nadie se enteraba. Ahora
-- herramientas/copia-completa.sh apunta aquí cada copia terminada, y la
-- revisión diaria (salud-diaria) avisa por correo si la última tiene más de
-- 48 horas o si no ha llegado a Drive.
create table if not exists public.copias_registro (
  id        bigint generated always as identity primary key,
  cuando    timestamptz not null default now(),
  tipo      text not null check (tipo in ('base','completa')),
  fichero   text not null,
  bytes     bigint,
  en_drive  boolean not null default false
);
create index if not exists copias_registro_cuando on public.copias_registro (cuando desc);
alter table public.copias_registro enable row level security;
revoke all on public.copias_registro from anon, authenticated;
grant select on public.copias_registro to authenticated;
drop policy if exists copias_registro_admin on public.copias_registro;
create policy copias_registro_admin on public.copias_registro
  for select to authenticated using ((select public.es_admin()));
