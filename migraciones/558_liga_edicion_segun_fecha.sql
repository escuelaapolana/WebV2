-- ===========================================================================
-- 558 · Liga · la edición la manda la fecha de la prueba (4-dic-2026)
-- ---------------------------------------------------------------------------
-- José Luis corrigió la fecha de dos pruebas (Control Larga Distancia Petrer,
-- 1500 m, de Maribel García Saavedra y Mario Clavero Serrano: del 16 al 14-nov)
-- y siguieron en la Liga 2027: la edición se fijaba al apuntarla y no cambiaba.
-- Ahora el disparador recoloca la prueba en la edición que contiene su fecha
-- (y pasa la modalidad a la equivalente de ese baremo). Al cambiar la fecha se
-- recolocan solas esas dos.
-- ===========================================================================
begin;
CREATE OR REPLACE FUNCTION public.liga_participacion_normaliza()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b record; v_ed uuid; v_bar uuid;
begin
  if new.edicion_id is null then
    select id into new.edicion_id from public.liga_ediciones where activa limit 1;
    if new.edicion_id is null then
      raise exception 'No hay ninguna edición de la liga en marcha.';
    end if;
  end if;

  -- 558 · La edición la manda la FECHA de la prueba: si cae en otra edición
  -- (se corrige la fecha, o se apunta tarde una prueba del año anterior), la
  -- prueba pasa a esa edición y la modalidad a su equivalente en su baremo.
  if tg_op = 'INSERT' or new.fecha is distinct from old.fecha or new.edicion_id is distinct from old.edicion_id then
    select id into v_ed from public.liga_ediciones
     where new.fecha between fecha_inicio and fecha_fin order by fecha_inicio desc limit 1;
    if v_ed is not null then new.edicion_id := v_ed; end if;
    if new.baremo_id is not null
       and exists (select 1 from public.liga_baremo where id = new.baremo_id and edicion_id <> new.edicion_id) then
      select b2.id into v_bar from public.liga_baremo b1
        join public.liga_baremo b2 on b2.edicion_id = new.edicion_id and b2.disciplina = b1.disciplina
                                  and b2.modalidad = b1.modalidad and b2.es_relevo = b1.es_relevo
       where b1.id = new.baremo_id limit 1;
      if v_bar is null then
        raise exception 'Con esa fecha la prueba es de otra edición de la liga, y su modalidad no está en el baremo de esa edición.';
      end if;
      new.baremo_id := v_bar;
    end if;
  end if;

  -- Quien tiene ficha en el club no lleva nombre escrito a mano.
  if new.atleta_id is not null then
    new.nombre_libre := null;
    new.categoria_manual := null;
  else
    new.nombre_libre := btrim(new.nombre_libre);
  end if;

  new.competicion := btrim(new.competicion);
  new.enlace_clasificacion := nullif(btrim(coalesce(new.enlace_clasificacion, '')), '');
  if new.adjuntos is null then new.adjuntos := '[]'::jsonb; end if;

  if tg_op = 'INSERT' and new.comunicada_por is null then
    new.comunicada_por := public.mi_perfil_id();
  end if;

  if new.baremo_id is not null then
    select * into b from public.liga_baremo where id = new.baremo_id;
    if b.id is null then
      raise exception 'La modalidad elegida ya no existe en el baremo.';
    end if;
    if b.edicion_id <> new.edicion_id then
      raise exception 'La modalidad elegida es de otra edición de la liga.';
    end if;
    new.disciplina       := b.disciplina;
    new.modalidad        := b.modalidad;
    new.es_relevo        := b.es_relevo;
    new.puntos_aplicados := case when b.es_relevo then 0 else b.puntos end;
  else
    new.puntos_aplicados := greatest(coalesce(new.puntos_aplicados, 0), 0);
    if new.es_relevo then new.puntos_aplicados := 0; end if;
  end if;

  -- El estado manda; «validada» se rellena sola.
  if new.estado = 'validada' and not (new.inscrito_como_club and new.con_ropa_club) then
    raise exception 'Para dar por válida una prueba tiene que constar la inscripción como Club Atletismo Apolana y haber competido con la ropa del club.';
  end if;
  new.validada := (new.estado = 'validada');
  if new.estado <> 'no_validada' then new.motivo_no_validada := null; end if;
  if tg_op = 'UPDATE' and new.estado is distinct from old.estado and new.estado <> 'pendiente' then
    new.revisada_en  := now();
    new.revisada_por := coalesce(new.revisada_por, public.mi_perfil_id());
  end if;

  return new;
end $function$;

select set_config('apolana.autor', 'Claude por psql (encargo de Andrés)', true);
update public.liga_participaciones p set edicion_id = e.id
  from public.liga_ediciones e
 where p.fecha between e.fecha_inicio and e.fecha_fin and p.edicion_id <> e.id;

commit;
