-- 556 · LIGA APOLANA 2027: empieza el 15-nov-2026 (incluido) (petición de Adriana/Andrés, 2-dic-2026)
-- ---------------------------------------------------------------------------
-- «Iniciar la liga Apolana desde el 15 de noviembre, incluido, para que José
-- Luis Picazo pueda actualizar las clasificaciones.»
--   · Edición nueva «Liga Apolana 2027» (anio 2027: las categorías de edad se
--     cuentan en 2027), del 15-nov-2026 al 14-nov-2027 (fin PROVISIONAL: el
--     reglamento la cierra 7 días antes de la Gala Anual; cambiarla aquí cuando
--     se sepa la fecha).
--   · Se copian el baremo (puntos por prueba) y las categorías de la 2026.
--     Las camisetas finisher NO (son de cada temporada).
--   · La 2026 se cierra (activa = false) y la 2027 pasa a ser la activa.
--   · Las pruebas del 15-nov en adelante, que estaban en la 2026, pasan a la
--     2027 (con su modalidad del baremo nuevo; mismos puntos).
--   · Web: liga_clasificacion_publica_de(anio) y liga_pruebas_publicas_de(anio)
--     para enseñar la clasificación final de 2026 (/liga/?anio=2026), y
--     liga_ediciones_publicas() para el enlace. Lo de siempre (la activa) no cambia.
-- ---------------------------------------------------------------------------
begin;

insert into public.liga_ediciones (id, anio, nombre, fecha_inicio, fecha_fin, activa, notas)
values ('11111111-2027-4000-8000-000000000001', 2027, 'Liga Apolana 2027', date '2026-11-15', date '2027-11-14', false,
        'Empieza el 15-nov-2026 (incluido). Fin provisional: el reglamento cierra la liga 7 días antes de la Gala Anual; cambiar la fecha de fin cuando se sepa.')
on conflict (anio) do nothing;

insert into public.liga_baremo (edicion_id, disciplina, familia, modalidad, distancia_km, puntos, es_relevo, orden, activa)
select '11111111-2027-4000-8000-000000000001', disciplina, familia, modalidad, distancia_km, puntos, es_relevo, orden, activa
  from public.liga_baremo where edicion_id = '11111111-2026-4000-8000-000000000001'
on conflict (edicion_id, disciplina, modalidad) do nothing;

insert into public.liga_categorias (edicion_id, nombre, edad_min, edad_max, orden, activa)
select '11111111-2027-4000-8000-000000000001', nombre, edad_min, edad_max, orden, activa
  from public.liga_categorias c
 where c.edicion_id = '11111111-2026-4000-8000-000000000001'
   and not exists (select 1 from public.liga_categorias x where x.edicion_id = '11111111-2027-4000-8000-000000000001' and x.nombre = c.nombre);

-- La 2026 termina el 14-nov y se cierra; la 2027 pasa a ser la activa.
update public.liga_ediciones set fecha_fin = date '2026-11-14', activa = false,
       notas = coalesce(notas, '') || ' · Cerrada el 2-dic-2026 al empezar la Liga 2027 (15-nov).'
 where id = '11111111-2026-4000-8000-000000000001' and activa;
update public.liga_ediciones set activa = true where id = '11111111-2027-4000-8000-000000000001';

-- Las pruebas del 15-nov en adelante pasan a la 2027 (modalidad equivalente del baremo nuevo).
update public.liga_participaciones p set
       edicion_id = '11111111-2027-4000-8000-000000000001',
       baremo_id  = (select b2.id from public.liga_baremo b1
                       join public.liga_baremo b2 on b2.edicion_id = '11111111-2027-4000-8000-000000000001'
                                                 and b2.disciplina = b1.disciplina and b2.modalidad = b1.modalidad
                      where b1.id = p.baremo_id)
 where p.edicion_id = '11111111-2026-4000-8000-000000000001' and p.fecha >= date '2026-11-15';
-- (la única propuesta de carrera para el baremo se queda en la 2026: es una sugerencia, no una prueba)

-- ---------- Web: ver la clasificación de un año anterior ----------
create or replace function public._liga_edicion_de(p_anio integer)
returns uuid language sql stable security definer set search_path to 'public' as $$
  select case when p_anio is null then public.liga_edicion_activa()
              else (select id from public.liga_ediciones where anio = p_anio) end;
$$;
revoke all on function public._liga_edicion_de(integer) from public, anon, authenticated;

create or replace function public.liga_ediciones_publicas()
returns table (anio integer, nombre text, fecha_inicio date, fecha_fin date, activa boolean)
language sql stable security definer set search_path to 'public' as $$
  select e.anio, e.nombre, e.fecha_inicio, e.fecha_fin, e.activa
    from public.liga_ediciones e
   where e.activa or exists (select 1 from public.liga_participaciones p where p.edicion_id = e.id and p.validada)
   order by e.anio desc;
$$;
revoke all on function public.liga_ediciones_publicas() from public;
grant execute on function public.liga_ediciones_publicas() to anon, authenticated, service_role;

-- = liga_clasificacion_publica_fn, pero de la edición de ese año (null = la activa).
create or replace function public.liga_clasificacion_publica_de(p_anio integer default null)
 returns table(posicion bigint, nombre text, categoria text, categoria_orden integer, p_atletismo integer, p_running integer, p_trail integer, p_triatlon integer, p_natacion integer, bonus integer, ajustes integer, total integer, pruebas integer, finisher boolean)
 language sql stable security definer set search_path to 'public'
as $function$
  select rank() over (order by c.total desc, c.pruebas desc, c.nombre) as posicion,
         case
           when public.juego_es_menor(a.fecha_nacimiento)
                and pj.autoriza_parental_en is null
           then split_part(btrim(coalesce(a.nombre, c.nombre)), ' ', 1)
                || case when coalesce(a.apellidos, '') <> ''
                        then ' ' || left(btrim(a.apellidos), 1) || '.'
                        else '' end
           else c.nombre
         end                                                        as nombre,
         c.categoria, c.categoria_orden,
         c.p_atletismo, c.p_running, c.p_trail, c.p_triatlon, c.p_natacion,
         c.bonus, c.ajustes, c.total, c.pruebas, c.finisher
    from public.liga_clasificacion(public._liga_edicion_de(p_anio)) c
    left join public.atletas a      on a.id  = c.atleta_id
    left join public.perfil_juego pj on pj.atleta_id = c.atleta_id;
$function$;
revoke all on function public.liga_clasificacion_publica_de(integer) from public;
grant execute on function public.liga_clasificacion_publica_de(integer) to anon, authenticated, service_role;

-- = liga_pruebas_publicas_fn, pero de la edición de ese año (null = la activa).
create or replace function public.liga_pruebas_publicas_de(p_anio integer default null)
 returns table(nombre text, fecha date, competicion text, disciplina text, modalidad text, puntos integer, cuenta boolean)
 language sql stable security definer set search_path to 'public'
as $function$
  with base as (
    select pa.id,
           coalesce(pa.atleta_id::text, 'libre:' || lower(btrim(pa.nombre_libre))) as clave,
           pa.atleta_id,
           coalesce(nullif(btrim(coalesce(a.nombre, '') || ' ' || coalesce(a.apellidos, '')), ''),
                    btrim(pa.nombre_libre))                                        as nombre_c,
           pa.fecha, pa.competicion, pa.disciplina, pa.modalidad,
           public.liga_disciplina_principal(pa.disciplina)                         as principal,
           lower(btrim(pa.competicion))                                            as competicion_k,
           coalesce(pa.puntos_aplicados, 0)                                        as puntos_brutos,
           a.nombre as a_nombre, a.apellidos as a_apellidos, a.fecha_nacimiento
      from public.liga_participaciones pa
      left join public.atletas a on a.id = pa.atleta_id
     where pa.edicion_id = public._liga_edicion_de(p_anio)
       and pa.validada
       and not pa.es_relevo
  ),
  ordenadas as (
    select b.*,
           case when b.principal in ('atletismo', 'natacion')
                then row_number() over (partition by b.clave, b.principal, b.competicion_k
                                        order by b.puntos_brutos desc, b.id)
                else 1 end as puesto
      from base b
  )
  select case
           when public.juego_es_menor(o.fecha_nacimiento) and pj.autoriza_parental_en is null
           then split_part(btrim(coalesce(o.a_nombre, o.nombre_c)), ' ', 1)
                || case when coalesce(o.a_apellidos, '') <> ''
                        then ' ' || left(btrim(o.a_apellidos), 1) || '.' else '' end
           else o.nombre_c
         end,
         o.fecha, o.competicion, o.disciplina, o.modalidad,
         case when o.puesto > 2 then 0 else o.puntos_brutos end,
         o.puesto <= 2
    from ordenadas o
    left join public.perfil_juego pj on pj.atleta_id = o.atleta_id
   order by 1, o.fecha desc;
$function$;
revoke all on function public.liga_pruebas_publicas_de(integer) from public;
grant execute on function public.liga_pruebas_publicas_de(integer) to anon, authenticated, service_role;

commit;
