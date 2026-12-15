-- ============================================================
-- 573 · Lo deportivo, solo para el equipo técnico (plan B2.4)
-- ------------------------------------------------------------
-- es_staff() incluye tesorería, contabilidad y junta. Quien está en la
-- junta (hoy Mario y J. Lorenzo) puede cambiar de vista a «junta» y
-- pasaba a ver las fotos de los atletas y los justificantes de la
-- liga, y a poder cambiar retos, medallas, tests y pruebas de pista.
-- Desde aquí todo eso es de es_tecnico(): admin, coordinación y
-- entrenadores. Lo de comunicación y avisos sigue con es_staff().
--
-- Volver atrás: el mismo ALTER POLICY con es_staff() en lugar de
-- es_tecnico() (las definiciones anteriores están en la copia
-- apolana_base_20261215_1751) y `drop function public.es_tecnico()`.
-- ============================================================

create or replace function public.es_tecnico()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.es_admin() or exists (
    select 1 from public.perfiles p
    where p.email = (auth.jwt() ->> 'email')
      and coalesce(p.activo, true)
      and coalesce(p.rol_activo, p.rol) in ('admin','coordinador','entrenador')
  );
$$;
revoke all on function public.es_tecnico() from public, anon;
grant execute on function public.es_tecnico() to authenticated, service_role;

alter policy "ecos config: staff lee" on public.academia_ecos_config using (( SELECT es_tecnico() AS es_tecnico));
alter policy "ecos historial: staff lee" on public.academia_ecos_config_historial using (( SELECT es_tecnico() AS es_tecnico));
alter policy "estudio progreso: el suyo" on public.academia_estudio_progreso using (((perfil_id = ( SELECT mi_perfil_id() AS mi_perfil_id)) AND ( SELECT es_tecnico() AS es_tecnico))) with check (((perfil_id = ( SELECT mi_perfil_id() AS mi_perfil_id)) AND ( SELECT es_tecnico() AS es_tecnico)));
alter policy "estudio temas: staff lee" on public.academia_estudio_temas using (( SELECT es_tecnico() AS es_tecnico));
alter policy "medallas ganadas las apunta el equipo" on public.atleta_medallas with check (( SELECT es_tecnico() AS es_tecnico));
alter policy "medallas ganadas lectura" on public.atleta_medallas using ((( SELECT es_tecnico() AS es_tecnico) OR (atleta_id IN ( SELECT mis_atletas() AS mis_atletas))));
alter policy "el equipo tecnico anade ejercicios" on public.ejercicios with check (( SELECT es_tecnico() AS es_tecnico));
alter policy "medallas alta del equipo" on public.medallas with check (( SELECT es_tecnico() AS es_tecnico));
alter policy "medallas borra el equipo" on public.medallas using (( SELECT es_tecnico() AS es_tecnico));
alter policy "medallas cambia el equipo" on public.medallas using (( SELECT es_tecnico() AS es_tecnico)) with check (( SELECT es_tecnico() AS es_tecnico));
alter policy "medallas lectura" on public.medallas using ((activa OR ( SELECT es_tecnico() AS es_tecnico)));
alter policy "Equipo gestiona fotos de atletas" on storage.objects using (((bucket_id = ANY (ARRAY['fotos-atletas'::text, 'Fotos-atletas'::text])) AND ( SELECT es_tecnico() AS es_tecnico))) with check (((bucket_id = ANY (ARRAY['fotos-atletas'::text, 'Fotos-atletas'::text])) AND ( SELECT es_tecnico() AS es_tecnico)));
alter policy "Fotos de atletas solo equipo" on storage.objects using (((bucket_id = ANY (ARRAY['fotos-atletas'::text, 'Fotos-atletas'::text])) AND ( SELECT es_tecnico() AS es_tecnico)));
alter policy "liga justificantes borra el autor y el equipo" on storage.objects using (((bucket_id = 'liga-justificantes'::text) AND (( SELECT es_tecnico() AS es_tecnico) OR ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text))));
alter policy "liga justificantes ve el autor y el equipo" on storage.objects using (((bucket_id = 'liga-justificantes'::text) AND (( SELECT es_tecnico() AS es_tecnico) OR ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text))));
alter policy "perfil juego lectura" on public.perfil_juego using ((( SELECT es_tecnico() AS es_tecnico) OR (atleta_id IN ( SELECT mis_atletas() AS mis_atletas))));
alter policy "pista_pruebas staff" on public.pista_pruebas using (( SELECT es_tecnico() AS es_tecnico)) with check (( SELECT es_tecnico() AS es_tecnico));
alter policy "equipo tecnico lee plantillas de semana" on public.plantillas_semana using (( SELECT es_tecnico() AS es_tecnico));
alter policy "logros lectura" on public.reto_logros using ((( SELECT es_tecnico() AS es_tecnico) OR (atleta_id IN ( SELECT mis_atletas() AS mis_atletas))));
alter policy "logros los apunta el equipo" on public.reto_logros with check (( SELECT es_tecnico() AS es_tecnico));
alter policy "logros los cambia el equipo" on public.reto_logros using (( SELECT es_tecnico() AS es_tecnico)) with check (( SELECT es_tecnico() AS es_tecnico));
alter policy "retos alta del equipo" on public.retos with check (( SELECT es_tecnico() AS es_tecnico));
alter policy "retos borra el equipo" on public.retos using (( SELECT es_tecnico() AS es_tecnico));
alter policy "retos cambia el equipo" on public.retos using (( SELECT es_tecnico() AS es_tecnico)) with check (( SELECT es_tecnico() AS es_tecnico));
alter policy "retos lectura" on public.retos using ((activo OR ( SELECT es_tecnico() AS es_tecnico)));
alter policy "tests bateria alta del equipo" on public.test_baterias with check (( SELECT es_tecnico() AS es_tecnico));
alter policy "tests bateria cambia el equipo" on public.test_baterias using (( SELECT es_tecnico() AS es_tecnico)) with check (( SELECT es_tecnico() AS es_tecnico));
