-- 569 · Datos reservados de la ficha, según quién pregunta (plan B2.2 y B2.3, D14)
-- Aditiva: solo crea la función. La lectura directa de las columnas se cierra en la 570.
--
-- Los permisos por columna de Postgres van por rol de base de datos, y aquí
-- todo el mundo con sesión es «authenticated». Por eso las cuatro casillas
-- reservadas salen de esta función, que mira el papel de quien pregunta:
--
--                         dni   aviso_salud  observaciones  contexto_entrenador
--   administración        sí    sí           sí             sí
--   escuela (los suyos)   sí    sí           sí             sí
--   entrenador (suyos)    NO    sí           sí             sí
--   tesorería/contab.     sí    NO           sí             sí
--   coordinación (secc.)  sí    sí           sí             sí
--   atleta / familia      sí    sí           NO             NO
--
-- Quien tiene dos relaciones con la misma ficha suma lo de las dos.
-- Deshacer: drop function public.atletas_reservado(uuid[]);  (después de deshacer la 570)

create or replace function public.atletas_reservado(p_ids uuid[])
returns table (id uuid, dni text, aviso_salud text, observaciones text, contexto_entrenador text)
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
  with yo as materialized (
    select public.es_admin() as adm, public.ve_dinero() as din, public.es_escuela() as esc,
           public.mi_perfil_id() as pid,
           (select p.seccion from public.perfiles p
             where p.email = (auth.jwt() ->> 'email') and p.rol = 'coordinador' limit 1) as coord_seccion
  ), r as materialized (
    select a.id, a.dni, a.aviso_salud, a.observaciones, a.contexto_entrenador,
           yo.adm, yo.din,
           (yo.esc and public.escuela_lleva_atleta(a.id)) as esc,
           coalesce(a.perfil_id = yo.pid or a.perfil_padre_id = yo.pid, false) as propio,
           (coalesce(a.entrenador_id = yo.pid, false) or exists (
              select 1 from public.grupos g
               where g.entrenador_id = yo.pid and g.id in (select public.grupos_del_atleta(a.id)))) as entr,
           (yo.coord_seccion is not null and exists (
              select 1 from public.grupos g
               where g.seccion = yo.coord_seccion and g.id in (select public.grupos_del_atleta(a.id)))) as coord
      from public.atletas a cross join yo
     where a.id = any(p_ids)
  )
  select r.id,
         case when adm or din or esc or coord or propio then r.dni end,
         case when adm or esc or coord or entr or propio then r.aviso_salud end,
         case when adm or din or esc or coord or entr then r.observaciones end,
         case when adm or din or esc or coord or entr then r.contexto_entrenador end
    from r
   where adm or din or esc or coord or entr or propio;
$$;

revoke all on function public.atletas_reservado(uuid[]) from public, anon;
grant execute on function public.atletas_reservado(uuid[]) to authenticated, service_role;

comment on function public.atletas_reservado(uuid[]) is
  'DNI, salud, observaciones y contexto de la ficha, según el papel de quien pregunta (mig 569). Es la única forma de leerlos con sesión de usuario desde la mig 570.';
