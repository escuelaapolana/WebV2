-- 554 · Natación: PAUSAS CON SEGUIMIENTO (petición de Mario, 2-dic-2026)
-- ---------------------------------------------------------------------------
-- Caso Juani (lesionada hasta el 7-ene): le llegó el aviso de cobro del 5-dic
-- porque nadie había apuntado la pausa. Mario pide que una pausa no sea solo
-- «no cobrar», sino un seguimiento:
--   1. Pausado = sin avisos de cobro ni cuota del mes (eso ya lo hacían la 543
--      y la Edge natacion-pausa con pause_collection de Stripe).
--   2. Aviso interno a Adriana cuando se acerca la vuelta prevista
--      (revisar_el): una semana antes y el mismo día.
--   3. Si vuelve → «Vuelve: reanudar el cobro» (Edge, ya existía).
--   4. Si no vuelve → «No vuelve: dar de baja» (Edge, accion "baja"): para el
--      cobro, quita sus franjas y libera la plaza.
--   5. Si no contesta → «Sin respuesta»: sigue en pausa, se apunta y se
--      vuelve a avisar en una semana. El cobro NUNCA se reanuda solo: las
--      pausas de baja médica y ausencia van «hasta nuevo aviso» (la pantalla
--      y la Edge ya no ponen fecha de reanudación en Stripe para esas).
-- ---------------------------------------------------------------------------
begin;

alter table public.natacion_situaciones
  add column if not exists aviso_previo_en timestamptz,   -- aviso «se acerca la vuelta» (7 días antes)
  add column if not exists aviso_dia_en    timestamptz,   -- aviso «hoy tocaba volver»
  add column if not exists seguimiento     text;          -- null · 'sin_respuesta'
comment on column public.natacion_situaciones.aviso_previo_en is '554 · cuándo se avisó a Adriana de que se acerca la vuelta prevista (revisar_el).';
comment on column public.natacion_situaciones.aviso_dia_en is '554 · cuándo se avisó a Adriana de que hoy (o ya) tocaba la vuelta.';
comment on column public.natacion_situaciones.seguimiento is '554 · null = normal; sin_respuesta = se contactó y no contestó (sigue en pausa).';

-- Si cambia la fecha de revisión, los avisos vuelven a salir para la nueva fecha
-- (salvo que quien la cambia ponga los avisos a la vez, como «Sin respuesta»).
create or replace function public._natacion_situaciones_rev_cambia()
returns trigger language plpgsql as $$
begin
  if new.revisar_el is distinct from old.revisar_el then
    if new.aviso_previo_en is not distinct from old.aviso_previo_en then new.aviso_previo_en := null; end if;
    if new.aviso_dia_en    is not distinct from old.aviso_dia_en    then new.aviso_dia_en    := null; end if;
  end if;
  return new;
end $$;
drop trigger if exists natacion_situaciones_rev_cambia on public.natacion_situaciones;
create trigger natacion_situaciones_rev_cambia before update on public.natacion_situaciones
  for each row execute function public._natacion_situaciones_rev_cambia();

-- Lo que tiene que salir hoy en el aviso interno (lo llama la Edge natacion-cobro-aviso { pausas: true }).
create or replace function public.natacion_pausas_por_avisar(p_hoy date default null)
returns jsonb
language sql stable security definer
set search_path to 'public'
as $$
  with h as (select coalesce(p_hoy, (now() at time zone 'Europe/Madrid')::date) hoy)
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'atleta_id', s.atleta_id,
           'nombre', btrim(a.nombre || ' ' || coalesce(a.apellidos, '')),
           'tipo', s.tipo, 'motivo', s.motivo, 'desde', s.desde, 'revisar_el', s.revisar_el,
           'guarda_plaza', s.guarda_plaza, 'sin_cobro', s.sin_cobro, 'seguimiento', s.seguimiento,
           'cual', case when s.revisar_el <= h.hoy then 'dia' else 'previo' end,
           'contacto', coalesce(nullif(btrim(a.nombre_tutor), ''), null),
           'telefono', coalesce(nullif(btrim(a.telefono_tutor), ''), nullif(btrim(a.telefono), '')),
           'email', coalesce(nullif(btrim(a.email_tutor), ''), nullif(btrim(a.email), '')),
           'franjas', (select string_agg(initcap(case f.dia when 1 then 'lunes' when 2 then 'martes' when 3 then 'miércoles'
                                         when 4 then 'jueves' when 5 then 'viernes' when 6 then 'sábado' else 'domingo' end)
                                         || ' ' || to_char(f.hora, 'HH24:MI') || ' (' || i.calle || ')', ', ' order by f.dia, f.hora)
                         from public.natacion_inscripciones i join public.natacion_franjas f on f.id = i.franja_id
                        where i.activa and i.atleta_id = s.atleta_id))
         order by s.revisar_el), '[]'::jsonb)
    from public.natacion_situaciones s
    join public.atletas a on a.id = s.atleta_id, h
   where s.estado = 'abierta' and s.revisar_el is not null
     and (s.sin_cobro or s.tipo in ('baja_medica', 'ausencia'))
     and ((s.revisar_el <= h.hoy and s.aviso_dia_en is null)
       or (s.revisar_el >  h.hoy and s.revisar_el <= h.hoy + 7 and s.aviso_previo_en is null));
$$;
revoke all on function public.natacion_pausas_por_avisar(date) from public, anon, authenticated;
grant execute on function public.natacion_pausas_por_avisar(date) to service_role;

create or replace function public.natacion_pausas_marcar(p_ids uuid[], p_cual text)
returns integer
language plpgsql security definer
set search_path to 'public'
as $$
declare v_n int;
begin
  if p_cual = 'dia' then
    update public.natacion_situaciones set aviso_dia_en = now(), aviso_previo_en = coalesce(aviso_previo_en, now())
     where id = any(p_ids);
  else
    update public.natacion_situaciones set aviso_previo_en = now() where id = any(p_ids);
  end if;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.natacion_pausas_marcar(uuid[], text) from public, anon, authenticated;
grant execute on function public.natacion_pausas_marcar(uuid[], text) to service_role;

-- «Sin respuesta»: sigue en pausa (el cobro NO se reanuda), queda apuntado y se
-- vuelve a avisar dentro de p_dias (7 por defecto), solo el aviso «del día».
create or replace function public.natacion_situacion_sin_respuesta(p_id uuid, p_nota text default null, p_dias integer default 7)
returns date
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_s   public.natacion_situaciones%rowtype;
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
  v_rev date := v_hoy + greatest(coalesce(p_dias, 7), 1);
begin
  if not public.natacion_cuotas_puede() then
    raise exception 'Solo quien lleva la natación puede apuntar el seguimiento.' using errcode = '42501';
  end if;
  select * into v_s from public.natacion_situaciones where id = p_id for update;
  if not found or v_s.estado <> 'abierta' then raise exception 'Esa situación ya está cerrada.'; end if;
  update public.natacion_situaciones set
    seguimiento = 'sin_respuesta',
    revisar_el = v_rev,
    aviso_previo_en = now(),          -- solo vuelve a salir el aviso «del día»
    aviso_dia_en = null,
    motivo = motivo || ' · ' || to_char(now() at time zone 'Europe/Madrid', 'DD/MM') || ': sin respuesta'
             || coalesce(' (' || nullif(btrim(p_nota), '') || ')', '') || '; se vuelve a mirar el ' || to_char(v_rev, 'DD/MM') || '.'
   where id = p_id;
  return v_rev;
end $$;
revoke all on function public.natacion_situacion_sin_respuesta(uuid, text, integer) from public, anon;
grant execute on function public.natacion_situacion_sin_respuesta(uuid, text, integer) to authenticated, service_role;

-- La pantalla necesita ver el seguimiento: se rehace el listado con esa columna.
drop function if exists public.natacion_situaciones_listar();
create function public.natacion_situaciones_listar()
returns table (id uuid, atleta_id uuid, cuota_id uuid, tipo text, motivo text, desde date, revisar_el date,
               guarda_plaza boolean, sin_cobro boolean, cobro_desde date, cobro_hasta date, stripe_pausa boolean,
               estado text, cierre_nota text, creado_por text, creado_en timestamptz, cerrada_en timestamptz,
               seguimiento text)
language plpgsql stable security definer
set search_path to 'public'
as $$
#variable_conflict use_column
begin
  if not public.natacion_cuotas_puede() then
    raise exception 'Solo quien lleva la natación puede ver las situaciones.' using errcode = '42501';
  end if;
  return query
  select s.id, s.atleta_id, s.cuota_id, s.tipo, s.motivo, s.desde, s.revisar_el, s.guarda_plaza, s.sin_cobro,
         s.cobro_desde, s.cobro_hasta, s.stripe_pausa, s.estado, s.cierre_nota, s.creado_por, s.creado_en, s.cerrada_en,
         s.seguimiento
    from public.natacion_situaciones s
   where s.estado = 'abierta' or s.cerrada_en > now() - interval '60 days'
   order by s.estado, s.creado_en desc;
end;
$$;
revoke all on function public.natacion_situaciones_listar() from public, anon;
grant execute on function public.natacion_situaciones_listar() to authenticated, service_role;

commit;

-- Aviso interno diario a las 9:00 (Madrid).
select cron.unschedule('apolana-natacion-pausas') where exists (select 1 from cron.job where jobname = 'apolana-natacion-pausas');
select cron.schedule('apolana-natacion-pausas', '5 7,8 * * *',
  $$select public.cron_llamar_edge('natacion-cobro-aviso', '{"pausas": true}'::jsonb, 9)$$);
