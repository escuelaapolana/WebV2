-- 579 · RPE metabólico y RPE muscular en el feedback de sesión (16-dic-2026)
--
-- Andrés: le gusta separar el esfuerzo en «fatiga metabólica» (ahogo, pulmones)
-- y «fatiga muscular» (piernas). Se AÑADEN dos columnas opcionales 0-10 al
-- registro de sesión; el RPE de siempre (`rpe`) se queda igual, porque de él
-- tiran ECOS, carga y estadísticas. De momento la pantalla las pide solo a
-- Academia AC98. Sin VFC ni pulso: Andrés lo descartó («no se van a levantar a
-- mirarla»).

alter table public.registros_sesion
  add column if not exists rpe_metabolico smallint,
  add column if not exists rpe_muscular   smallint;

alter table public.registros_sesion drop constraint if exists registros_sesion_rpe_metabolico_check;
alter table public.registros_sesion add constraint registros_sesion_rpe_metabolico_check
  check (rpe_metabolico is null or (rpe_metabolico between 0 and 10));
alter table public.registros_sesion drop constraint if exists registros_sesion_rpe_muscular_check;
alter table public.registros_sesion add constraint registros_sesion_rpe_muscular_check
  check (rpe_muscular is null or (rpe_muscular between 0 and 10));

comment on column public.registros_sesion.rpe_metabolico is 'Fatiga metabólica de la sesión, 0-10 (ahogo, pulmones). Opcional; la pide el feedback de Academia (mig 579).';
comment on column public.registros_sesion.rpe_muscular   is 'Fatiga muscular de la sesión, 0-10 (piernas, músculo). Opcional; la pide el feedback de Academia (mig 579).';

-- La tabla tiene permisos por columna: las nuevas, igual que las demás.
grant select (rpe_metabolico, rpe_muscular), insert (rpe_metabolico, rpe_muscular), update (rpe_metabolico, rpe_muscular)
  on public.registros_sesion to authenticated;

-- Si el atleta cambia estos valores después de que el entrenador lo revisara,
-- vuelve a «pendiente de revisar», como con el resto de lo que cuenta.
CREATE OR REPLACE FUNCTION public.registros_proteger_revision()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- 1) El atleta cambia lo que contó después de que se revisara: vuelve a
  --    «pendiente de revisar» y se guarda quién revisó la versión anterior.
  if old.revisado_en is not null
     and new.revisado_en is not distinct from old.revisado_en
     and new.revisado_por is not distinct from old.revisado_por
     and (   new.tiempos_reales        is distinct from old.tiempos_reales
          or new.sensacion_general     is distinct from old.sensacion_general
          or new.rpe                   is distinct from old.rpe
          or new.como_me_siento        is distinct from old.como_me_siento
          or new.molestias             is distinct from old.molestias
          or new.notas_atleta          is distinct from old.notas_atleta
          or new.horas_sueno           is distinct from old.horas_sueno
          or new.peso_kg               is distinct from old.peso_kg
          or new.motivo_no_hecho       is distinct from old.motivo_no_hecho
          or new.nota_no_hecho         is distinct from old.nota_no_hecho
          or new.estado                is distinct from old.estado
          or new.completado_pct        is distinct from old.completado_pct
          or new.molestia_sesion       is distinct from old.molestia_sesion
          or new.molestia_localizacion is distinct from old.molestia_localizacion
          or new.superficie            is distinct from old.superficie
          or new.momento               is distinct from old.momento
          or new.duracion_min          is distinct from old.duracion_min
          or new.marcas_texto          is distinct from old.marcas_texto
          or new.rpe_metabolico        is distinct from old.rpe_metabolico
          or new.rpe_muscular          is distinct from old.rpe_muscular) then
    new.revision_anterior_en  := old.revisado_en;
    new.revision_anterior_por := old.revisado_por;
    new.revisado_en  := null;
    new.revisado_por := null;
    return new;
  end if;
  -- 2) Solo el entrenador del atleta o un admin marcan «revisado».
  if (new.revisado_en is distinct from old.revisado_en or new.revisado_por is distinct from old.revisado_por)
     and not (public.es_admin() or public.soy_admin_de_verdad() or public.soy_entrenador_de(new.atleta_id)
              or (auth.jwt() ->> 'email') is null) then
    new.revisado_en := old.revisado_en; new.revisado_por := old.revisado_por;
  end if;
  -- 3) El rastro de la revisión anterior no se toca desde la app.
  if (new.revision_anterior_en is distinct from old.revision_anterior_en
      or new.revision_anterior_por is distinct from old.revision_anterior_por)
     and (auth.jwt() ->> 'email') is not null then
    new.revision_anterior_en := old.revision_anterior_en; new.revision_anterior_por := old.revision_anterior_por;
  end if;
  return new;
end $function$;
