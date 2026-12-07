// Ventana «Iniciar sesión» igual a la de Control IoT: Administrador · Cliente · Invitado.
// No guarda nada: la sesión vive solo en memoria. La app decide cómo entrar y salir:
//   crearAcceso({ entrar: ({ rol, correo, clave }) => Promise<usuario>, salir: () => Promise })
const $ = id => document.getElementById(id);

export const ROLES = { ADMIN: 'Administrador', USUARIO: 'Cliente', INVITADO: 'Invitado' };
const EJEMPLO = { ADMIN: 'admin@excavadora.local', USUARIO: 'cliente@excavadora.local' };

// Rechaza la cuenta si no es del tipo que la persona eligió (igual que Control IoT).
export function validarRol(usuario, rolEsperado) {
  if (!rolEsperado || rolEsperado === 'INVITADO' || usuario?.rol === rolEsperado) return null;
  return `Esa cuenta es de ${ROLES[usuario?.rol] ?? usuario?.rol}, no de ${ROLES[rolEsperado] ?? rolEsperado}. Elige el tipo de cuenta correcto.`;
}

export function crearAcceso({ entrar, salir }) {
  const dlg = $('access');
  let rol = 'ADMIN';
  let usuario = null;

  function pintarBoton() {
    $('acceso-txt').textContent = usuario ? String(usuario.nombre).split(' ')[0] : 'Acceso';
    $('open-access').classList.toggle('con-sesion', Boolean(usuario));
    $('open-access').setAttribute('aria-label', usuario ? `Sesión de ${usuario.nombre}, ${ROLES[usuario.rol] ?? usuario.rol}` : 'Iniciar sesión');
  }

  function abrir() {
    $('login-form').hidden = Boolean(usuario);
    $('sesion-info').hidden = !usuario;
    if (usuario) {
      $('si-nombre').textContent = String(usuario.nombre ?? '—');
      $('si-correo').textContent = String(usuario.correo ?? '—');
      $('si-rol').textContent = ROLES[usuario.rol] ?? String(usuario.rol);
    } else {
      $('login-error').textContent = '';
    }
    if (!dlg.open) dlg.showModal();
  }
  const cerrar = () => { if (dlg.open) dlg.close(); };

  function elegir(nuevo, enfocar = true) {
    rol = nuevo;
    for (const b of document.querySelectorAll('.rol-op')) b.setAttribute('aria-checked', String(b.dataset.rol === rol));
    const libre = rol === 'INVITADO';                     // el invitado no escribe correo ni contraseña
    $('login-campos').hidden = libre;
    $('login-invitado').hidden = !libre;
    $('login-correo').required = !libre;
    $('login-pass').required = !libre;
    $('login-correo').placeholder = EJEMPLO[rol] ?? '';
    $('login-enviar').textContent = libre ? 'Entrar como invitado' : 'Entrar';
    $('login-error').textContent = '';
    if (!libre && enfocar) $('login-correo').focus();
  }

  for (const b of document.querySelectorAll('.rol-op')) b.addEventListener('click', () => elegir(b.dataset.rol));
  for (const b of document.querySelectorAll('[data-cerrar-dialogo]')) b.addEventListener('click', cerrar);
  $('open-access').addEventListener('click', abrir);

  $('login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const boton = $('login-enviar');
    boton.disabled = true;
    $('login-error').textContent = '';
    try {
      await entrar({ rol, correo: $('login-correo').value.trim(), clave: $('login-pass').value });
      $('login-pass').value = '';
      cerrar();
    } catch (err) {
      $('login-error').textContent = err?.message ?? 'No se pudo iniciar sesión';
    } finally {
      boton.disabled = false;
    }
  });

  $('logout-btn').addEventListener('click', async () => { cerrar(); await salir(); });

  elegir('ADMIN', false);
  pintarBoton();

  return {
    abrir,
    cerrar,
    // La app avisa cuando cambia la sesión (login, logout o expiración).
    usuario(u) { usuario = u ?? null; pintarBoton(); },
  };
}
