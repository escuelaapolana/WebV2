-- 562 · Los enlaces de inscripción de las competiciones solo pueden ser web
-- (http/https). Auditoría S15: `circular_url` se pinta como <a href> en el
-- panel, el calendario público y el portal; un «javascript:…» guardado por
-- la API (saltándose el formulario) sería un enlace que ejecuta código.
-- Comprobado antes de aplicar: 26 enlaces, 0 que no empiecen por http(s).
-- Vuelta atrás: alter table competiciones drop constraint competiciones_circular_url_web;
alter table competiciones
  add constraint competiciones_circular_url_web
  check (circular_url is null or circular_url = '' or circular_url ~* '^https?://');
