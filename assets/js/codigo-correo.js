/* ============================================================
   codigo-correo.js · confirmar el correo con un código de 6 cifras
   (plan maestro B1.1, D5; Edge correo-codigo + mig 568)
   ------------------------------------------------------------
   Uso, justo antes de llamar a la función que crea la cuenta:
     if (!(await APOLANA_CODIGO_CORREO.confirmar(email))) return;
   Manda el código, abre una ventanita para escribirlo y resuelve true
   cuando es correcto (false si la persona cierra). La función del servidor
   solo crea la cuenta si el correo se confirmó en los últimos 30 minutos.
   Necesita window.APOLANA_DB (db.js). Sin dependencias ni estilos externos.
   ============================================================ */
(function () {
  'use strict';
  function db() { return window.APOLANA_DB; }
  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  async function llamar(cuerpo) {
    try { var r = await db().functions.invoke('correo-codigo', { body: cuerpo }); return r && r.data; }
    catch (e) { return null; }
  }

  function confirmar(correo) {
    correo = String(correo || '').trim().toLowerCase();
    return new Promise(function (resolver) {
      if (!db() || !db().functions) { resolver(false); return; }
      var capa = document.createElement('div');
      capa.setAttribute('role', 'dialog');
      capa.setAttribute('aria-modal', 'true');
      capa.setAttribute('aria-label', 'Confirma tu correo');
      capa.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(20,28,36,.55);display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit';
      capa.innerHTML =
        '<div style="background:#fff;color:#2b3138;border-radius:16px;max-width:400px;width:100%;padding:22px 20px;box-shadow:0 20px 50px -20px rgba(0,0,0,.5)">' +
          '<h3 style="margin:0 0 8px;font-size:19px">Confirma tu correo</h3>' +
          '<p style="margin:0 0 14px;font-size:15px;line-height:1.45;color:#5b6570">Te hemos mandado un código de 6 cifras a <b>' + esc(correo) + '</b>. Escríbelo aquí (mira también en spam).</p>' +
          '<input type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" data-cc="cod" style="width:100%;box-sizing:border-box;font-size:26px;letter-spacing:8px;text-align:center;padding:10px;border:1.5px solid #c9d1d9;border-radius:10px">' +
          '<p data-cc="msg" style="margin:8px 0 0;min-height:20px;font-size:14px;color:#B3261E"></p>' +
          '<button type="button" data-cc="ok" style="margin-top:8px;width:100%;border:0;border-radius:10px;padding:12px;font-size:16px;font-weight:600;background:#22496d;color:#fff;cursor:pointer">Confirmar</button>' +
          '<div style="display:flex;justify-content:space-between;gap:10px;margin-top:12px;font-size:14px">' +
            '<button type="button" data-cc="otro" style="background:none;border:0;color:#22496d;cursor:pointer;padding:4px 0">Enviar otro código</button>' +
            '<button type="button" data-cc="no" style="background:none;border:0;color:#5b6570;cursor:pointer;padding:4px 0">Cambiar el correo</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(capa);
      function q(n) { return capa.querySelector('[data-cc="' + n + '"]'); }
      var inp = q('cod'), msg = q('msg'), ok = q('ok');
      function cerrar(v) { capa.remove(); resolver(v); }
      llamar({ accion: 'enviar', email: correo });
      setTimeout(function () { inp.focus(); }, 50);

      async function comprobar() {
        var cod = inp.value.replace(/\D/g, '');
        if (cod.length !== 6) { msg.textContent = 'Escribe las 6 cifras del código.'; inp.focus(); return; }
        ok.disabled = true; ok.textContent = 'Comprobando…'; msg.textContent = '';
        var r = await llamar({ accion: 'comprobar', email: correo, codigo: cod });
        ok.disabled = false; ok.textContent = 'Confirmar';
        if (r && r.ok) { cerrar(true); return; }
        msg.textContent = (r && r.mensaje) || 'No hemos podido comprobarlo. Prueba otra vez.';
        inp.select();
      }
      ok.addEventListener('click', comprobar);
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); comprobar(); } });
      inp.addEventListener('input', function () { if (inp.value.replace(/\D/g, '').length === 6) comprobar(); });
      q('otro').addEventListener('click', function () {
        llamar({ accion: 'enviar', email: correo });
        msg.style.color = '#2e6b3f'; msg.textContent = 'Te hemos enviado otro. Usa el último que llegue.';
        setTimeout(function () { msg.style.color = '#B3261E'; }, 4000);
        inp.value = ''; inp.focus();
      });
      q('no').addEventListener('click', function () { cerrar(false); });
    });
  }

  window.APOLANA_CODIGO_CORREO = { confirmar: confirmar };
})();
