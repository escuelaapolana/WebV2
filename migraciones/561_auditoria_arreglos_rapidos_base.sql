-- 561 · Arreglos rápidos de la base (auditoría 9-dic-2026)
--
-- 1. altas_hay_sitio: una sola conexión podía dejar a TODO el mundo sin poder
--    hacerse socio ni apuntarse a la escuela (cada intento, también los
--    rechazados, contaba para el cupo global de 150/hora). Ahora quien pasa
--    de 12 intentos/hora se rechaza SIN apuntar el intento, así que no llena
--    el cupo de los demás; y sin IP se comparte un cupo de 12 (antes, libre).
-- 2. cron.job_run_details: 69.000 filas (17 % de la base) y ~1.450 más al
--    día. Se purga lo de más de 14 días cada noche.
-- 3. perfiles: correo único (sin distinguir mayúsculas). La identidad se
--    decide por el correo en es_admin()/mi_perfil_id(); hoy 0 duplicados.
-- 4. avisos_suscripciones: el destino de un aviso push solo puede ser un
--    servicio push de verdad (evita que el servidor haga peticiones a URLs
--    elegidas por un usuario). Hoy las 94 cumplen.
-- 5. pg_net: intento de quitar a anon/authenticated las peticiones HTTP desde
--    la base. NO SURTE EFECTO: el dueño de esas funciones es supabase_admin y
--    postgres no puede revocarlas (lo dicen los WARNING). Sin riesgo hoy: el
--    esquema net no está expuesto en la API. Queda anotado.

begin;
select set_config('apolana.autor', 'Claude por psql (encargo de Andrés)', true);

-- 1 ---------------------------------------------------------------------
create or replace function public.altas_hay_sitio(p_tipo text)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_ip     text := coalesce(public.ip_peticion(), '');
  v_mismo  int;
  v_todos  int;
begin
  delete from public.altas_intentos where creado_en < now() - interval '1 day';

  -- Intentos de esta misma IP (o, sin IP, de todos los que llegan sin IP).
  select count(*) into v_mismo
    from public.altas_intentos
   where creado_en > now() - interval '1 hour'
     and ((v_ip <> '' and ip = v_ip) or (v_ip = '' and ip is null));

  -- Quien se pasa no apunta el intento: así no se come el cupo de los demás.
  if v_mismo >= 12 then
    return false;
  end if;

  select count(*) into v_todos
    from public.altas_intentos
   where creado_en > now() - interval '1 hour';

  insert into public.altas_intentos (tipo, ip) values (p_tipo, nullif(v_ip, ''));

  return v_todos < 150;
end;
$function$;

-- 2 ---------------------------------------------------------------------
delete from cron.job_run_details where end_time < now() - interval '14 days';
select cron.schedule(
  'apolana-purga-registro-cron',
  '40 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '14 days'$$
);

-- 3 ---------------------------------------------------------------------
create unique index if not exists perfiles_email_unico on public.perfiles (lower(email));

-- 4 ---------------------------------------------------------------------
alter table public.avisos_suscripciones
  add constraint avisos_suscripciones_endpoint_push check (
    endpoint ~ '^https://(fcm\.googleapis\.com|[a-z0-9.-]*\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]*\.notify\.windows\.com)/'
  );

-- 5 ---------------------------------------------------------------------
revoke execute on all functions in schema net from anon, authenticated, public;
revoke select on net._http_response from anon, authenticated;

commit;
