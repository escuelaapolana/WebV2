-- 581 · Natación: cambiar cómo se activa un enlace SIN ACTIVAR (solo IBAN ↔ tarjeta o IBAN).
--
-- 17-dic-2026 (Andrés): las cuotas de natación se domicilian por defecto (solo IBAN). La
-- tarjeta es una EXCEPCIÓN interna: si una familia la pide, quien lleva la natación cambia
-- su enlace a «tarjeta o IBAN» desde Natación → Cuotas y cobros. El enlace es el mismo
-- (mismo token): lo que cambia es lo que enseña la página y la pasarela de Stripe.
-- Solo vale mientras el enlace no se ha activado (sin suscripción en Stripe).

create or replace function public.natacion_cobro_metodo(p_cuota uuid, p_metodo text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_q public.cuotas_entreno%rowtype;
begin
  if not public.natacion_cuotas_puede() then
    raise exception 'Solo quien lleva la natación puede cambiar cómo se paga.' using errcode = '42501';
  end if;
  if coalesce(p_metodo, '') not in ('sepa', 'ambos') then
    raise exception 'La forma de pago tiene que ser «solo IBAN» o «tarjeta o IBAN».';
  end if;
  select * into v_q from public.cuotas_entreno where id = p_cuota for update;
  if not found or v_q.origen <> 'natacion' then raise exception 'No es una cuota de natación.'; end if;
  if v_q.suscripcion_estado <> 'pendiente' or v_q.stripe_subscription_id is not null then
    raise exception 'Ese enlace ya está activado: la forma de pago ya no se cambia desde aquí. Avisa a Andrés.';
  end if;
  if v_q.metodo not in ('sepa', 'ambos') then
    raise exception 'Esta cuota no se paga con enlace (es mes a mes o transferencia).';
  end if;
  if v_q.metodo = p_metodo then
    return jsonb_build_object('cuota_id', p_cuota, 'metodo', p_metodo, 'cambiado', false);
  end if;
  update public.cuotas_entreno
     set metodo = p_metodo,
         nota = coalesce(nota, '') || ' · ' || to_char(now() at time zone 'Europe/Madrid', 'DD/MM/YYYY') ||
                case when p_metodo = 'ambos' then ': puede pagar con tarjeta o IBAN (excepción, mig 581)'
                     else ': vuelve a solo domiciliación con IBAN (mig 581)' end
   where id = p_cuota;
  return jsonb_build_object('cuota_id', p_cuota, 'metodo', p_metodo, 'cambiado', true);
end;
$function$;

revoke all on function public.natacion_cobro_metodo(uuid, text) from public, anon;
grant execute on function public.natacion_cobro_metodo(uuid, text) to authenticated, service_role;
