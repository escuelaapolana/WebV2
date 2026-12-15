-- ============================================================
-- 574 · Funciones internas, fuera del alcance de los visitantes (plan B2.5)
-- ------------------------------------------------------------
-- Estas 13 funciones no se llaman desde ninguna página ni Edge
-- Function: solo las usan otras funciones SECURITY DEFINER (que se
-- ejecutan como dueño y no necesitan el permiso) o nadie. Un
-- visitante sin sesión podía llamarlas directamente por la API.
-- Se quita EXECUTE a PUBLIC y anon; authenticated y service_role
-- lo conservan (por si el panel las llega a usar).
--
-- Volver atrás: grant execute on function <la misma> to anon;
-- ============================================================
revoke execute on function public.anti_spam(p_accion text, p_max integer, p_ventana interval) from public, anon;
grant execute on function public.anti_spam(p_accion text, p_max integer, p_ventana interval) to authenticated, service_role;
revoke execute on function public.anular_recibo(p_pago_id uuid, p_motivo text) from public, anon;
grant execute on function public.anular_recibo(p_pago_id uuid, p_motivo text) to authenticated, service_role;
revoke execute on function public.avisos_disponible() from public, anon;
grant execute on function public.avisos_disponible() to authenticated, service_role;
revoke execute on function public.cubo_desapuntarme(p_clase uuid, p_atleta uuid) from public, anon;
grant execute on function public.cubo_desapuntarme(p_clase uuid, p_atleta uuid) to authenticated, service_role;
revoke execute on function public.cubo_plazas_libres(p_clase uuid) from public, anon;
grant execute on function public.cubo_plazas_libres(p_clase uuid) to authenticated, service_role;
revoke execute on function public.emitir_rectificativo(p_pago_id uuid, p_importe numeric, p_concepto text, p_nota text) from public, anon;
grant execute on function public.emitir_rectificativo(p_pago_id uuid, p_importe numeric, p_concepto text, p_nota text) to authenticated, service_role;
revoke execute on function public.excepcion_del_dia(p_fecha date, p_seccion text, p_grupo uuid, p_lugar text) from public, anon;
grant execute on function public.excepcion_del_dia(p_fecha date, p_seccion text, p_grupo uuid, p_lugar text) to authenticated, service_role;
revoke execute on function public.ip_cliente() from public, anon;
grant execute on function public.ip_cliente() to authenticated, service_role;
revoke execute on function public.liga_disciplina_principal(p_disciplina text) from public, anon;
grant execute on function public.liga_disciplina_principal(p_disciplina text) to authenticated, service_role;
revoke execute on function public.liga_fuera_de_plazo(p_fecha date, p_comunicada timestamp with time zone) from public, anon;
grant execute on function public.liga_fuera_de_plazo(p_fecha date, p_comunicada timestamp with time zone) to authenticated, service_role;
revoke execute on function public.nombre_junto(p_nombre text, p_ap1 text, p_ap2 text) from public, anon;
grant execute on function public.nombre_junto(p_nombre text, p_ap1 text, p_ap2 text) to authenticated, service_role;
revoke execute on function public.pagos_precio(p_clave text) from public, anon;
grant execute on function public.pagos_precio(p_clave text) to authenticated, service_role;
revoke execute on function public.perfil_juego_visible(p_atleta uuid) from public, anon;
grant execute on function public.perfil_juego_visible(p_atleta uuid) to authenticated, service_role;
