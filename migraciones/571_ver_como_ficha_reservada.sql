-- 571 · «Ver como…» también lee atletas_reservado (mig 569)
-- Igual que estaba (mig 421), con una función más en la lista de permitidas:
-- así, al ver como entrenador, sale la salud y no el DNI, como a él.
-- La misma lista vive en assets/js/portal-auth.js (LECTURA_COMO).
-- Deshacer: quitar 'atletas_reservado' de la lista.

CREATE OR REPLACE FUNCTION public.ver_como_leer(p_perfil uuid, p_fn text, p_args jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_orig text;
  c_permitidas constant text[] := array[
    'apo_faltas_avisadas', 'atleta_pide_bienestar', 'atletas_reservado', 'atletas_sin_etiqueta', 'atletas_sin_etiqueta_cuantos',
    'biblioteca_usos', 'buscador_personas_resumen', 'calendario_club', 'cobro_asistente_datos',
    'cobro_asistente_personas', 'comunicacion_resumen', 'conf_lista', 'conf_resumen',
    'contacto_familia_atleta', 'cubo_es_gestor', 'cubo_mis_ausencias', 'dia_cancelado',
    'dinero_bandeja', 'dinero_destinatarios', 'dinero_quien_soy', 'es_admin', 'es_escuela',
    'es_responsable_liga', 'es_staff', 'excepciones_rango', 'general_resumen', 'general_secciones',
    'juego_es_menor', 'mi_cuota_entreno', 'mi_perfil_id', 'mis_avisos', 'mis_mundos', 'mis_papeles',
    'mis_secciones_responsable', 'mis_solicitudes_sin_contestar', 'mundo_stats', 'natacion_acceso_de',
    'natacion_alta_cuota', 'natacion_alta_ficha_faltan', 'natacion_alta_franjas',
    'natacion_aviso_destinatarios', 'natacion_aviso_franjas', 'natacion_buscar_fichas',
    'natacion_contacto_de', 'natacion_cuotas_listar', 'natacion_cuotas_puede', 'natacion_dia_cancelado',
    'natacion_espera_mias', 'natacion_huecos', 'natacion_lista_dia', 'natacion_master_disponibles',
    'natacion_master_estado', 'natacion_mis_plazas', 'natacion_reservas_dia', 'pagos_disponible',
    'pagos_resumen', 'papeles_pendientes', 'pedidos_admin_listar', 'perfil_socios_encendido',
    'retos_progreso_atleta', 'retos_propios_historial', 'retos_propios_progreso', 'sesion_solicitudes',
    'soy_gestor_natacion', 'soy_responsable'
  ];
  v_email      text;
  v_args       jsonb := coalesce(p_args, '{}'::jsonb);
  v_oid        oid;
  v_retset     boolean;
  v_nargs      integer;
  v_nombres    text[];
  v_modos      "char"[];
  v_todos      oid[];
  v_entrada    oidvector;
  v_lista      text := '';
  v_nom        text;
  v_tipo       oid;
  v_modo       "char";
  v_es_array   boolean;
  v_expr       text;
  v_sql        text;
  v_res        jsonb;
  v_claims     jsonb;
  i            integer;
begin
  if not public.soy_admin_de_verdad() then
    raise exception 'ver_como: solo para administración' using errcode = '42501';
  end if;
  if p_fn is null or not (p_fn = any(c_permitidas)) then
    raise exception 'ver_como: «%» no se puede leer en «ver como»', p_fn using errcode = '42501';
  end if;
  if jsonb_typeof(v_args) <> 'object' then
    raise exception 'ver_como: argumentos no válidos' using errcode = '22023';
  end if;

  select p.email into v_email from public.perfiles p where p.id = p_perfil;
  if v_email is null then
    raise exception 'ver_como: no existe esa persona' using errcode = 'P0002';
  end if;

  -- La versión de la función que encaja con los argumentos que llegan (todas
  -- las claves son argumentos suyos); si hay varias, la de menos argumentos.
  select p.oid, p.proretset, p.pronargs, p.proargnames, p.proargmodes, p.proallargtypes, p.proargtypes
    into v_oid, v_retset, v_nargs, v_nombres, v_modos, v_todos, v_entrada
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname = p_fn
     and p.provolatile in ('s', 'i')
     and not exists (
       select 1 from jsonb_object_keys(v_args) k
        where not (k = any(coalesce(p.proargnames, '{}'::text[]))))
   order by p.pronargs
   limit 1;
  if v_oid is null then
    raise exception 'ver_como: «%» no encaja con esos argumentos', p_fn using errcode = '42883';
  end if;

  -- Argumentos por nombre (p_x => valor), solo los que llegan: el resto, su
  -- valor por defecto. Con su tipo: listas (uuid[], text[]…) desde un array JSON.
  if v_nombres is not null then
    for i in 1 .. coalesce(array_length(v_nombres, 1), 0) loop
      v_nom := v_nombres[i];
      if v_modos is null then
        v_modo := 'i';
        v_tipo := v_entrada[i - 1];          -- oidvector va desde 0
      else
        v_modo := v_modos[i];
        v_tipo := v_todos[i];
      end if;
      continue when v_modo not in ('i', 'b') or v_nom is null or v_nom = '' or not (v_args ? v_nom);

      select (t.typcategory = 'A') into v_es_array from pg_type t where t.oid = v_tipo;
      if v_tipo in ('jsonb'::regtype, 'json'::regtype) then
        v_expr := format('($1 -> %L)::%s', v_nom, format_type(v_tipo, null));
      elsif v_es_array then
        v_expr := format('(case when jsonb_typeof($1 -> %1$L) = ''array'' then array(select jsonb_array_elements_text($1 -> %1$L)) end)::%2$s',
                         v_nom, format_type(v_tipo, null));
      else
        v_expr := format('($1 ->> %L)::%s', v_nom, format_type(v_tipo, null));
      end if;
      v_lista := v_lista || case when v_lista = '' then '' else ', ' end || format('%I => %s', v_nom, v_expr);
    end loop;
  end if;

  -- Desde aquí, SOLO LECTURA y con la identidad de la persona. Las dos cosas
  -- son locales: Postgres las deshace al salir de esta función.
  v_claims := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
              || jsonb_build_object('sub', p_perfil::text, 'email', v_email, 'role', 'authenticated');
  v_orig := current_setting('request.jwt.claims', true);   -- para devolverlo al terminar
  perform set_config('request.jwt.claims', v_claims::text, true);
  perform set_config('request.jwt.claim', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.email', '', true);
  perform set_config('transaction_read_only', 'on', true);

  -- Mismo «dibujo» que devolvería PostgREST: lista para las que devuelven
  -- varias filas; el valor (o el objeto) para las demás.
  v_sql := format('select %s from public.%I(%s) as t',
                  case when v_retset then 'coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb)' else 'to_jsonb(t)' end,
                  p_fn, v_lista);
  execute v_sql using v_args into v_res;
  -- Se vuelve a ser el admin: el resto de la transacción no sigue «como» la persona.
  perform set_config('request.jwt.claims', coalesce(v_orig, ''), true);
  return v_res;
end;
$function$;
