-- 553 · Tienda: un pedido también se puede pagar por TRANSFERENCIA al club (30-nov-2026)
-- Andrés: «Enrique Segura pidió tirantes y pagó por transferencia al club».
-- Antes solo cabían tarjeta, efectivo u online.
alter table public.pedidos drop constraint if exists pedidos_pago_metodo_check;
alter table public.pedidos add constraint pedidos_pago_metodo_check
  check (pago_metodo is null or pago_metodo in ('tarjeta', 'efectivo', 'online', 'transferencia'));
