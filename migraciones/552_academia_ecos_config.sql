-- 552 · Academia · ECOS: la tabla de zonas y factores, editable desde la calculadora
-- (portal/academia-ecos/). Andrés aprobó la tabla por defecto el 30-nov-2026:
--   carrera = minutos × factor de zona (%VAM), velocidad por cada 100 m,
--   pliometría por salto, gimnasio por serie, calentamiento fijo.
-- La tabla vive aquí (no fija en el código): si no hay fila, la app usa la de
-- por defecto de assets/js/academia-ecos.js. Cada guardado deja copia en el
-- historial (quién y cuándo), para poder volver atrás.
-- Lee y escribe solo el staff (es_staff). Sin acceso para anon.

create table if not exists public.academia_ecos_config (
  clave           text primary key default 'academia' check (clave = 'academia'),
  tabla           jsonb not null check (jsonb_typeof(tabla) = 'object'),
  actualizado_en  timestamptz not null default now(),
  actualizado_por uuid
);

create table if not exists public.academia_ecos_config_historial (
  id          bigint generated always as identity primary key,
  tabla       jsonb not null,
  guardado_en timestamptz not null default now(),
  guardado_por uuid
);

alter table public.academia_ecos_config enable row level security;
alter table public.academia_ecos_config_historial enable row level security;

drop policy if exists "ecos config: staff lee" on public.academia_ecos_config;
create policy "ecos config: staff lee" on public.academia_ecos_config
  for select to authenticated using ((select public.es_staff()));

drop policy if exists "ecos historial: staff lee" on public.academia_ecos_config_historial;
create policy "ecos historial: staff lee" on public.academia_ecos_config_historial
  for select to authenticated using ((select public.es_staff()));

revoke all on public.academia_ecos_config from anon, authenticated;
revoke all on public.academia_ecos_config_historial from anon, authenticated;
grant select on public.academia_ecos_config to authenticated;
grant select on public.academia_ecos_config_historial to authenticated;

-- Guardar (o volver a la de por defecto con p_tabla = null): solo staff
create or replace function public.academia_ecos_guardar(p_tabla jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_yo uuid := (select public.mi_perfil_id());
begin
  if not (select public.es_staff()) then
    raise exception 'Solo el staff puede cambiar la tabla de ECOS';
  end if;
  if p_tabla is null then
    delete from public.academia_ecos_config where clave = 'academia';
    insert into public.academia_ecos_config_historial (tabla, guardado_por) values ('{"por_defecto": true}'::jsonb, v_yo);
    return jsonb_build_object('ok', true, 'por_defecto', true);
  end if;
  if jsonb_typeof(p_tabla) <> 'object' or jsonb_typeof(p_tabla->'zonas') <> 'array' then
    raise exception 'La tabla de ECOS no tiene el formato esperado';
  end if;
  insert into public.academia_ecos_config (clave, tabla, actualizado_en, actualizado_por)
  values ('academia', p_tabla, now(), v_yo)
  on conflict (clave) do update set tabla = excluded.tabla, actualizado_en = now(), actualizado_por = v_yo;
  insert into public.academia_ecos_config_historial (tabla, guardado_por) values (p_tabla, v_yo);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.academia_ecos_guardar(jsonb) from public, anon;
grant execute on function public.academia_ecos_guardar(jsonb) to authenticated;
