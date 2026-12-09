-- 560 · Freno al borrado de fichas de atleta con historial (auditoría 9-dic-2026)
--
-- Hasta ahora, borrar una ficha en admin/atletas arrastraba EN CASCADA 44
-- tablas: cuotas de cobro (SEPA), registros de entreno y su feedback, marcas,
-- tests, competiciones, lesiones, bonos, natación… sin dejar rastro. Ahora:
--   · Si la ficha tiene historial, NO se borra: sale un aviso para darla de
--     baja (la baja ya la saca de grupos y listas y conserva todo).
--   · Si no tiene historial (duplicado recién creado, ficha de prueba), se
--     sigue pudiendo borrar como siempre.
--   · Para un arreglo deliberado por psql (p. ej. fusionar duplicados después
--     de mover su historial): set_config('apolana.permitir_borrar_atleta','si', true).
-- Además:
--   · pagos.atleta_id gana su clave foránea (RESTRICT): un recibo nunca se
--     queda apuntando a un atleta que ya no existe (hoy 0 huérfanos).
--   · cuotas_entreno.atleta_id pasa de CASCADE a RESTRICT: una suscripción de
--     cobro no desaparece por borrar una ficha.

begin;
select set_config('apolana.autor', 'Claude por psql (encargo de Andrés)', true);

create or replace function public.atletas_freno_borrar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_que text[] := '{}';
begin
  if coalesce(current_setting('apolana.permitir_borrar_atleta', true), '') = 'si' then
    return old;
  end if;

  if exists (select 1 from pagos where atleta_id = old.id)               then v_que := array_append(v_que, 'recibos'); end if;
  if exists (select 1 from cuotas_entreno where atleta_id = old.id)      then v_que := array_append(v_que, 'cuotas'); end if;
  if exists (select 1 from mandatos_sepa where atleta_id = old.id)       then v_que := array_append(v_que, 'mandato SEPA'); end if;
  if exists (select 1 from registros_sesion where atleta_id = old.id)    then v_que := array_append(v_que, 'entrenos'); end if;
  if exists (select 1 from asistencia where atleta_id = old.id)          then v_que := array_append(v_que, 'asistencia'); end if;
  if exists (select 1 from marcas_atleta where atleta_id = old.id)       then v_que := array_append(v_que, 'marcas'); end if;
  if exists (select 1 from test_resultados where atleta_id = old.id)     then v_que := array_append(v_que, 'tests'); end if;
  if exists (select 1 from competicion_atleta where atleta_id = old.id)  then v_que := array_append(v_que, 'competiciones'); end if;
  if exists (select 1 from lesiones_atleta where atleta_id = old.id)     then v_que := array_append(v_que, 'lesiones'); end if;
  if exists (select 1 from cubo_bonos where atleta_id = old.id)
     or exists (select 1 from cubo_movimientos where atleta_id = old.id)
     or exists (select 1 from bono_movimientos where atleta_id = old.id) then v_que := array_append(v_que, 'bonos'); end if;
  if exists (select 1 from renovaciones where atleta_id = old.id)        then v_que := array_append(v_que, 'renovaciones'); end if;
  if exists (select 1 from natacion_inscripciones where atleta_id = old.id)
     or exists (select 1 from natacion_licencias where atleta_id = old.id) then v_que := array_append(v_que, 'natación'); end if;
  if exists (select 1 from liga_participaciones where atleta_id = old.id) then v_que := array_append(v_que, 'liga'); end if;
  if exists (select 1 from academia_ciclos where atleta_id = old.id)
     or exists (select 1 from atleta_objetivos where atleta_id = old.id)  then v_que := array_append(v_que, 'planificación'); end if;

  if array_length(v_que, 1) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'Esta ficha tiene historial (' || array_to_string(v_que, ', ')
             || ') y no se borra, para no perderlo. Dale de baja: así sale de los grupos y de las listas y se guarda todo lo suyo.';
  end if;
  return old;
end;
$$;

revoke all on function public.atletas_freno_borrar() from public, anon, authenticated;

drop trigger if exists atletas_freno_borrar on public.atletas;
create trigger atletas_freno_borrar
  before delete on public.atletas
  for each row execute function public.atletas_freno_borrar();

-- Recibos: clave foránea que impide borrar al atleta mientras tenga recibos.
alter table public.pagos
  add constraint pagos_atleta_id_fkey
  foreign key (atleta_id) references public.atletas(id) on delete restrict;

-- Cuotas de entreno: de CASCADE a RESTRICT.
alter table public.cuotas_entreno drop constraint cuotas_entreno_atleta_id_fkey;
alter table public.cuotas_entreno
  add constraint cuotas_entreno_atleta_id_fkey
  foreign key (atleta_id) references public.atletas(id) on delete restrict;

commit;
