-- 577 · Natación: SESIONES ESPECIALES con fecha (Navidad 2026: Babel y Monte Tossal)
-- ---------------------------------------------------------------------------
-- Mario (15/16-dic-2026): Vía Parque cierra el 18-dic por la tarde y del 21-dic
-- al 7-ene. El club tiene 2 calles en Babel (14:00-16:00) y Monte Tossal
-- (15:30-16:30) para el Máster, con monitor por sesión. Decisiones de Mario:
--   · los fijos del lunes y del miércoles 15:30 quedan apuntados a las de su
--     día, TODOS aunque haya 2 calles; se dan de baja en la app si no van;
--   · los martes, abiertas: se apunta quien quiera, 7 por calle;
--     calle 1 = iniciación y desarrollo, calle 2 = desarrollo y perfeccionamiento;
--   · darse de baja de una sesión suma +1 al bono, como el «no voy».
-- Las franjas semanales no sirven (no tienen fecha y los cierres de natación
-- las anulan todas), así que son sesiones independientes: no las toca ningún
-- cierre, no pasan por natacion_ocupacion y no disparan la lista de espera.
--   · natacion_especiales            → la sesión (fecha, horas, piscina, monitor, cupos y niveles por calle)
--   · natacion_especial_apuntados    → quién va (origen fijo/apuntado/gestor; estado apuntado/baja)
-- Nadador (Máster con cuenta, vía natacion_master_yo): natacion_especiales_mias,
--   natacion_especial_baja, natacion_especial_volver, natacion_especial_apuntarme.
-- Gestor (mismo permiso que pasar lista): natacion_especiales_dia,
--   natacion_especial_gestor (baja / volver / asistió / no asistió / calle),
--   natacion_especial_anadir.
-- Apuntarse a una sesión NO gasta bono (pendiente de que Mario lo confirme:
-- constante v_cuesta_bono en natacion_especial_apuntarme).
-- ---------------------------------------------------------------------------
begin;

create table if not exists public.natacion_especiales (
  id        uuid primary key default gen_random_uuid(),
  fecha     date not null,
  hora      time not null,
  hora_fin  time,
  lugar     text not null check (btrim(lugar) <> ''),
  monitor   text,
  tipo      text not null default 'Máster',
  cupos     jsonb not null default '{"C1": 7, "C2": 7}'::jsonb,
  niveles   jsonb not null default '{"C1": ["Iniciación", "Desarrollo"], "C2": ["Desarrollo", "Perfeccionamiento"]}'::jsonb,
  nota      text,
  activa    boolean not null default true,
  creado_en timestamptz not null default now()
);
create index if not exists natacion_especiales_fecha on public.natacion_especiales (fecha) where activa;

create table if not exists public.natacion_especial_apuntados (
  id             uuid primary key default gen_random_uuid(),
  especial_id    uuid not null references public.natacion_especiales(id) on delete cascade,
  acceso_id      uuid not null references public.natacion_accesos(id) on delete cascade,
  atleta_id      uuid,
  nombre         text,
  calle          text not null,
  origen         text not null default 'apuntado' check (origen in ('fijo', 'apuntado', 'gestor')),
  estado         text not null default 'apuntado' check (estado in ('apuntado', 'baja')),
  bono_mas       boolean not null default false,   -- se le dio +1 al darse de baja
  asistio        boolean,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (especial_id, acceso_id)
);
create index if not exists natacion_especial_apuntados_especial on public.natacion_especial_apuntados (especial_id);

alter table public.natacion_especiales enable row level security;
alter table public.natacion_especial_apuntados enable row level security;
drop policy if exists "natacion especiales gestor" on public.natacion_especiales;
create policy "natacion especiales gestor" on public.natacion_especiales for select to authenticated
  using ((select public.es_admin()) or (select public.soy_responsable('natacion')) or (select public.soy_responsable('escuela-natacion')));
drop policy if exists "natacion especial apuntados gestor" on public.natacion_especial_apuntados;
create policy "natacion especial apuntados gestor" on public.natacion_especial_apuntados for select to authenticated
  using ((select public.es_admin()) or (select public.soy_responsable('natacion')) or (select public.soy_responsable('escuela-natacion')));
grant select on public.natacion_especiales, public.natacion_especial_apuntados to authenticated;

-- ---------- utilidades ----------
create or replace function public._nat_esp_gestor()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.es_admin() or public.soy_responsable('natacion') or public.soy_responsable('escuela-natacion');
$$;
revoke all on function public._nat_esp_gestor() from public, anon;
grant execute on function public._nat_esp_gestor() to authenticated, service_role;

-- ¿Ya empezó? (en hora de Madrid)
create or replace function public._nat_esp_empezada(p_id uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select (e.fecha + e.hora) <= (now() at time zone 'Europe/Madrid') from public.natacion_especiales e where e.id = p_id;
$$;
revoke all on function public._nat_esp_empezada(uuid) from public, anon, authenticated;

-- Apuntados (estado apuntado) por calle de una sesión
create or replace function public._nat_esp_ocupados(p_id uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_object_agg(calle, n), '{}'::jsonb)
    from (select calle, count(*) n from public.natacion_especial_apuntados
           where especial_id = p_id and estado = 'apuntado' group by calle) x;
$$;
revoke all on function public._nat_esp_ocupados(uuid) from public, anon, authenticated;

-- Nivel del nadador Máster (el de su calle más alta)
create or replace function public._nat_esp_nivel(p_acceso uuid)
returns text language sql stable security definer set search_path to 'public' as $$
  select i.nivel from public.natacion_inscripciones i
   where i.acceso_id = p_acceso and i.activa
   order by (i.tipo = 'Máster') desc, public._num_calle(i.calle) desc nulls last limit 1;
$$;
revoke all on function public._nat_esp_nivel(uuid) from public, anon, authenticated;

-- Calle para un nivel en una sesión: la que admite su nivel y tiene sitio.
-- Iniciación → C1; Perfeccionamiento → C2; Desarrollo → la que tenga más sitio.
-- p_con_cupo=false (gestor / fijos): aunque esté llena.
create or replace function public._nat_esp_calle(p_id uuid, p_nivel text, p_con_cupo boolean default true)
returns text language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_e    public.natacion_especiales%rowtype;
  v_occ  jsonb;
  v_best text; v_best_libre int := -9999; v_c text; v_libre int;
begin
  select * into v_e from public.natacion_especiales where id = p_id;
  v_occ := public._nat_esp_ocupados(p_id);
  for v_c in select k from jsonb_object_keys(v_e.cupos) k order by k loop
    if p_nivel is not null and v_e.niveles ? v_c
       and not (v_e.niveles -> v_c) ? p_nivel then continue; end if;
    v_libre := coalesce((v_e.cupos ->> v_c)::int, 0) - coalesce((v_occ ->> v_c)::int, 0);
    if p_con_cupo and v_libre <= 0 then continue; end if;
    if v_libre > v_best_libre then v_best := v_c; v_best_libre := v_libre; end if;
  end loop;
  return v_best;
end $$;
revoke all on function public._nat_esp_calle(uuid, text, boolean) from public, anon, authenticated;

-- ---------- NADADOR ----------
-- Las próximas sesiones especiales y lo mío en cada una.
create or replace function public.natacion_especiales_mias()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_acc uuid; v_nivel text;
begin
  select acceso_id into v_acc from public.natacion_master_yo();
  if v_acc is null then return '[]'::jsonb; end if;
  v_nivel := public._nat_esp_nivel(v_acc);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', e.id, 'fecha', e.fecha, 'hora', to_char(e.hora, 'HH24:MI'), 'hora_fin', to_char(e.hora_fin, 'HH24:MI'),
             'lugar', e.lugar, 'monitor', e.monitor, 'nota', e.nota,
             'estado', a.estado, 'origen', a.origen, 'calle', a.calle,
             'empezada', (e.fecha + e.hora) <= (now() at time zone 'Europe/Madrid'),
             'apuntados', (select count(*) from public.natacion_especial_apuntados x where x.especial_id = e.id and x.estado = 'apuntado'),
             'plazas', (select coalesce(sum(v::int), 0) from jsonb_each_text(e.cupos) t(k, v)),
             'puede_apuntarse', a.estado is distinct from 'apuntado' and public._nat_esp_calle(e.id, v_nivel, true) is not null)
           order by e.fecha, e.hora)
      from public.natacion_especiales e
      left join public.natacion_especial_apuntados a on a.especial_id = e.id and a.acceso_id = v_acc
     where e.activa and e.tipo = 'Máster' and e.fecha >= (now() at time zone 'Europe/Madrid')::date), '[]'::jsonb);
end $$;
revoke all on function public.natacion_especiales_mias() from public, anon;
grant execute on function public.natacion_especiales_mias() to authenticated;

-- Darse de baja (suma +1 al bono si venía como fijo, como el «no voy»).
create or replace function public._nat_esp_baja(p_ap uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_a public.natacion_especial_apuntados%rowtype; v_mas boolean := false;
begin
  select * into v_a from public.natacion_especial_apuntados where id = p_ap for update;
  if not found then return jsonb_build_object('ok', false, 'msg', 'No estás apuntado a esa sesión.'); end if;
  if v_a.estado = 'baja' then return jsonb_build_object('ok', true, 'ya', true); end if;
  if v_a.origen = 'fijo' and not v_a.bono_mas then
    insert into public.natacion_abonos (acceso_id, nombre, saldo)
      values (v_a.acceso_id, (select nombre from public.natacion_accesos where id = v_a.acceso_id), 1)
      on conflict (acceso_id) do update set saldo = public.natacion_abonos.saldo + 1, updated_at = now();
    v_mas := true;
  end if;
  update public.natacion_especial_apuntados set estado = 'baja', bono_mas = bono_mas or v_mas, actualizado_en = now() where id = p_ap;
  return jsonb_build_object('ok', true, 'bono_mas', v_mas,
    'saldo', (select saldo from public.natacion_abonos where acceso_id = v_a.acceso_id));
end $$;
revoke all on function public._nat_esp_baja(uuid) from public, anon, authenticated;

create or replace function public._nat_esp_volver(p_ap uuid, p_con_cupo boolean)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_a public.natacion_especial_apuntados%rowtype; v_saldo int; v_occ jsonb; v_cupo int;
begin
  select * into v_a from public.natacion_especial_apuntados where id = p_ap for update;
  if not found then return jsonb_build_object('ok', false, 'msg', 'No estás en esa sesión.'); end if;
  if v_a.estado = 'apuntado' then return jsonb_build_object('ok', true, 'ya', true); end if;
  perform 1 from public.natacion_especiales where id = v_a.especial_id for update;
  if p_con_cupo and v_a.origen <> 'fijo' then
    v_occ := public._nat_esp_ocupados(v_a.especial_id);
    select coalesce((cupos ->> v_a.calle)::int, 0) into v_cupo from public.natacion_especiales where id = v_a.especial_id;
    if coalesce((v_occ ->> v_a.calle)::int, 0) >= v_cupo then
      return jsonb_build_object('ok', false, 'msg', 'Ya no queda sitio en tu calle para esa sesión.');
    end if;
  end if;
  if v_a.bono_mas then
    select saldo into v_saldo from public.natacion_abonos where acceso_id = v_a.acceso_id for update;
    if coalesce(v_saldo, 0) < 1 then
      return jsonb_build_object('ok', false, 'msg', 'Ya has usado la sesión que te devolvimos al darte de baja. Escribe a Mario.');
    end if;
    update public.natacion_abonos set saldo = saldo - 1, updated_at = now() where acceso_id = v_a.acceso_id;
  end if;
  update public.natacion_especial_apuntados set estado = 'apuntado', bono_mas = false, actualizado_en = now() where id = p_ap;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public._nat_esp_volver(uuid, boolean) from public, anon, authenticated;

create or replace function public.natacion_especial_baja(p_especial uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_acc uuid; v_ap uuid;
begin
  select acceso_id into v_acc from public.natacion_master_yo();
  if v_acc is null then return jsonb_build_object('ok', false, 'msg', 'Solo para nadadores del Máster.'); end if;
  if public._nat_esp_empezada(p_especial) then return jsonb_build_object('ok', false, 'msg', 'Esa sesión ya ha empezado.'); end if;
  select id into v_ap from public.natacion_especial_apuntados where especial_id = p_especial and acceso_id = v_acc;
  if v_ap is null then return jsonb_build_object('ok', false, 'msg', 'No estás apuntado a esa sesión.'); end if;
  return public._nat_esp_baja(v_ap);
end $$;
revoke all on function public.natacion_especial_baja(uuid) from public, anon;
grant execute on function public.natacion_especial_baja(uuid) to authenticated;

create or replace function public.natacion_especial_volver(p_especial uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_acc uuid; v_ap uuid;
begin
  select acceso_id into v_acc from public.natacion_master_yo();
  if v_acc is null then return jsonb_build_object('ok', false, 'msg', 'Solo para nadadores del Máster.'); end if;
  if public._nat_esp_empezada(p_especial) then return jsonb_build_object('ok', false, 'msg', 'Esa sesión ya ha empezado.'); end if;
  select id into v_ap from public.natacion_especial_apuntados where especial_id = p_especial and acceso_id = v_acc;
  if v_ap is null then return jsonb_build_object('ok', false, 'msg', 'No estás en esa sesión.'); end if;
  return public._nat_esp_volver(v_ap, true);
end $$;
revoke all on function public.natacion_especial_volver(uuid) from public, anon;
grant execute on function public.natacion_especial_volver(uuid) to authenticated;

-- Apuntarse (si hay sitio en una calle de su nivel). Gratis mientras v_cuesta_bono = false.
create or replace function public.natacion_especial_apuntarme(p_especial uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_cuesta_bono constant boolean := false;
  v_acc uuid; v_nom text; v_nivel text; v_calle text; v_ex public.natacion_especial_apuntados%rowtype; v_saldo int;
begin
  select acceso_id, nombre into v_acc, v_nom from public.natacion_master_yo();
  if v_acc is null then return jsonb_build_object('ok', false, 'msg', 'Solo para nadadores del Máster.'); end if;
  perform 1 from public.natacion_especiales where id = p_especial and activa and tipo = 'Máster' for update;
  if not found then return jsonb_build_object('ok', false, 'msg', 'Esa sesión ya no está.'); end if;
  if public._nat_esp_empezada(p_especial) then return jsonb_build_object('ok', false, 'msg', 'Esa sesión ya ha empezado.'); end if;
  select * into v_ex from public.natacion_especial_apuntados where especial_id = p_especial and acceso_id = v_acc;
  if found and v_ex.estado = 'apuntado' then return jsonb_build_object('ok', true, 'ya', true, 'calle', v_ex.calle); end if;
  if found and v_ex.origen = 'fijo' then return public._nat_esp_volver(v_ex.id, false); end if;
  v_nivel := public._nat_esp_nivel(v_acc);
  v_calle := public._nat_esp_calle(p_especial, v_nivel, true);
  if v_calle is null then
    return jsonb_build_object('ok', false, 'msg', 'No queda sitio en ninguna calle de tu nivel para esa sesión.');
  end if;
  if v_cuesta_bono then
    select saldo into v_saldo from public.natacion_abonos where acceso_id = v_acc for update;
    if coalesce(v_saldo, 0) < 1 then return jsonb_build_object('ok', false, 'msg', 'Necesitas una sesión para recuperar (bono) para apuntarte.'); end if;
    update public.natacion_abonos set saldo = saldo - 1, updated_at = now() where acceso_id = v_acc;
  end if;
  insert into public.natacion_especial_apuntados (especial_id, acceso_id, atleta_id, nombre, calle, origen, estado)
  values (p_especial, v_acc, (select atleta_id from public.natacion_accesos where id = v_acc), v_nom, v_calle, 'apuntado', 'apuntado')
  on conflict (especial_id, acceso_id) do update set estado = 'apuntado', calle = excluded.calle, actualizado_en = now();
  return jsonb_build_object('ok', true, 'calle', v_calle);
end $$;
revoke all on function public.natacion_especial_apuntarme(uuid) from public, anon;
grant execute on function public.natacion_especial_apuntarme(uuid) to authenticated;

-- ---------- GESTOR (Mario, monitores, admin) ----------
create or replace function public.natacion_especiales_dia(p_fecha date)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public._nat_esp_gestor() then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', e.id, 'fecha', e.fecha, 'hora', to_char(e.hora, 'HH24:MI'), 'hora_fin', to_char(e.hora_fin, 'HH24:MI'),
             'lugar', e.lugar, 'monitor', e.monitor, 'tipo', e.tipo, 'cupos', e.cupos, 'niveles', e.niveles, 'nota', e.nota,
             'apuntados', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', a.id, 'acceso_id', a.acceso_id, 'nombre', a.nombre, 'calle', a.calle, 'origen', a.origen,
                    'estado', a.estado, 'bono_mas', a.bono_mas, 'asistio', a.asistio,
                    'nivel', public._nat_esp_nivel(a.acceso_id)) order by a.calle, a.nombre)
                  from public.natacion_especial_apuntados a where a.especial_id = e.id), '[]'::jsonb))
           order by e.hora)
      from public.natacion_especiales e where e.activa and e.fecha = p_fecha), '[]'::jsonb);
end $$;
revoke all on function public.natacion_especiales_dia(date) from public, anon;
grant execute on function public.natacion_especiales_dia(date) to authenticated;

create or replace function public.natacion_especial_gestor(p_apuntado uuid, p_accion text, p_calle text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._nat_esp_gestor() then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  if p_accion = 'baja' then return public._nat_esp_baja(p_apuntado);
  elsif p_accion = 'volver' then return public._nat_esp_volver(p_apuntado, false);
  elsif p_accion in ('asistio', 'no_asistio', 'sin_marcar') then
    update public.natacion_especial_apuntados
       set asistio = case p_accion when 'asistio' then true when 'no_asistio' then false end, actualizado_en = now()
     where id = p_apuntado;
    return jsonb_build_object('ok', true);
  elsif p_accion = 'calle' then
    if coalesce(btrim(p_calle), '') = '' then return jsonb_build_object('ok', false, 'msg', 'Falta la calle.'); end if;
    update public.natacion_especial_apuntados set calle = p_calle, actualizado_en = now() where id = p_apuntado;
    return jsonb_build_object('ok', true);
  end if;
  return jsonb_build_object('ok', false, 'msg', 'Acción no reconocida.');
end $$;
revoke all on function public.natacion_especial_gestor(uuid, text, text) from public, anon;
grant execute on function public.natacion_especial_gestor(uuid, text, text) to authenticated;

-- Añadir a alguien (sin mirar el cupo: lo decide quien lleva la natación)
create or replace function public.natacion_especial_anadir(p_especial uuid, p_acceso uuid, p_calle text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_calle text; v_ex public.natacion_especial_apuntados%rowtype;
begin
  if not public._nat_esp_gestor() then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  select * into v_ex from public.natacion_especial_apuntados where especial_id = p_especial and acceso_id = p_acceso;
  if found then
    if v_ex.estado = 'baja' then return public._nat_esp_volver(v_ex.id, false); end if;
    return jsonb_build_object('ok', true, 'ya', true);
  end if;
  v_calle := coalesce(nullif(btrim(p_calle), ''), public._nat_esp_calle(p_especial, public._nat_esp_nivel(p_acceso), false), 'C1');
  insert into public.natacion_especial_apuntados (especial_id, acceso_id, atleta_id, nombre, calle, origen, estado)
  select p_especial, ac.id, ac.atleta_id, ac.nombre, v_calle, 'gestor', 'apuntado' from public.natacion_accesos ac where ac.id = p_acceso;
  return jsonb_build_object('ok', true, 'calle', v_calle);
end $$;
revoke all on function public.natacion_especial_anadir(uuid, uuid, text) from public, anon;
grant execute on function public.natacion_especial_anadir(uuid, uuid, text) to authenticated;

commit;
