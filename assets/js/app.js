// Orquestación: sensores → motores (orientación y sacudidas) → controlador → REST/WSS → interfaz.
import { CONFIG, ETIQUETA, GESTO_TEXTO } from './config.js?v=20';
import { crearSensores, disponibilidad } from './sensor-manager.js?v=20';
import { calibrar, relativa, filtrar, clasificar, muestraValida, pantallaValida } from './orientation-engine.js?v=20';
import { paso, ESTADO_INICIAL, aceleracionLineal, proyectarVertical, validarGravedad, filaVertical } from './shake-engine.js?v=20';
import { crearControlador, ESTADOS } from './command-controller.js?v=20';
import * as api from './api-client.js?v=20';
import { crearWs, resumirEvento } from './ws-client.js?v=20';
import * as ui from './ui.js?v=20';
import { bus, contexto } from './compartido.js?v=20';
import { iniciarNav } from './nav.js?v=20';
import { gemelo, montar as montarGemelo } from './gemelo.js?v=20';
import { crearAcceso, validarRol } from './acceso.js?v=20';

const $ = id => document.getElementById(id);
const cfg = structuredClone(CONFIG);          // los ajustes de la interfaz cambian esta copia
const etiqueta = c => ETIQUETA[c] ?? c;

// ---------------------------------------------------------------- estado de la app
let modo = 'local';                // 'local' | 'real'
let simulador = false;             // simulación de escritorio (solo modo local)
let sensoresOk = false;
let neutral = null;                // { alpha, beta, gamma }
let sacudidaOk = { fiable: false, signo: 1, motivo: 'sin calibrar' };
let filtrada = null, previo = null;
let estadoSac = { ...ESTADO_INICIAL }, ultimoMovT = -1;
let ultima = null;                 // última muestra recibida
let candidatoActual = 'invalido';
let calibrando = null;
let catalogo = null, enviarComando = null;
let wsEstado = 'desconectado', apiOk = false, ultimaSolicitud = null;
let dibujoPendiente = false, ultimoDibujo = null;

// ---------------------------------------------------------------- controlador
const controlador = crearControlador({
  config: cfg,
  enviar: clave => (enviarComando ? enviarComando(clave) : Promise.reject(new Error('Sin sesión o catálogo'))),
  onEstado: s => {
    if (s.estado === ESTADOS.ERROR) gemelo.falla('error del control'); else gemelo.real(s.estado === ESTADOS.ARMADO || s.estado === ESTADOS.ENVIANDO);
    ui.estadoControlador(s, etiqueta);
    $('btn-rearme').hidden = s.estado !== ESTADOS.ERROR;
    if (s.estado === ESTADOS.ERROR || s.estado === ESTADOS.DESARMADO) {
      ui.presionado(false); ui.marcar('sw-sim-mantener', false);
      if (botonManual) { botonManual.btn.dataset.presionado = 'false'; botonManual = null; }
    }
  },
  onComando: c => {
    if (c.tipo === 'simulado') gemelo.local(c.clave, 'giroscopio');
    const n = etiqueta(c.clave);
    if (c.tipo === 'simulado') { ui.texto('cmd-solicitado', `${n} (simulado)`); ui.http('— (modo local: no se envió)'); ui.log(`LOCAL: ${n}${c.motivo ? ` · ${c.motivo}` : ''}`); }
    if (c.tipo === 'solicitado') {
      ultimaSolicitud = { clave: c.clave, id_comando: catalogo?.ids[c.clave]?.id_comando ?? null };
      ui.texto('cmd-solicitado', `${n} (solicitado)`); ui.http('esperando respuesta…'); ui.evento('esperando evento WSS…');
      ui.log(`SOLICITUD ${n}${c.motivo ? ` · ${c.motivo}` : ''}`);
    }
    if (c.tipo === 'aceptado') { ui.http(`HTTP aceptado (${n})`, true); ui.log(`HTTP aceptado: ${n}`, 'ok'); }
    if (c.tipo === 'error') { ui.http(`Error: ${c.error}`, false); ui.log(`HTTP error (${n}): ${c.error}`, 'mal'); }
    if (c.tipo === 'ignorado') ui.log(`Ignorado (${n}): ${c.motivo}`, 'aviso');
  },
  onAviso: m => ui.log(m, m.startsWith('ERROR') ? 'mal' : 'aviso'),
});
const esReal = () => [ESTADOS.ARMADO, ESTADOS.ENVIANDO].includes(controlador.obtener().estado);

// ---------------------------------------------------------------- procesamiento de muestras
function procesar(m) {
  ultima = m;
  const t = m.t;
  const o = m.orientacion, mv = m.movimiento;
  const fresca = o && t - o.t <= cfg.SENSORES.maxEdadMs;
  const vertical = pantallaValida(m.pantalla);
  const valido = Boolean(fresca && muestraValida(o) && vertical);

  if (calibrando && valido) calibrando.muestras.push({ ...o, acelG: mv?.acelG ?? null, acel: mv?.acel ?? null });

  // Orientación relativa y filtrada
  let candidato = 'invalido';
  if (valido && neutral) {
    filtrada = filtrar(filtrada, relativa(o, neutral), cfg.SENSORES.filtro);
    const r = clasificar(filtrada, cfg.ORIENTACION, previo);
    candidato = r.candidato;
    if (candidato !== 'conflicto') previo = candidato;
  } else if (!valido) { filtrada = null; previo = null; }
  candidatoActual = candidato;

  // Sacudida (solo con una muestra de movimiento nueva y orientación válida)
  let lin = null, vert = null, s = { evento: null, enCurso: false };
  if (valido && mv && t - mv.t <= cfg.SENSORES.maxEdadMs) {
    lin = aceleracionLineal({ ...mv, beta: o.beta, gamma: o.gamma }, sacudidaOk.signo);
    if (lin) vert = proyectarVertical(lin, o.beta, o.gamma);
    if (sacudidaOk.fiable && vert !== null && mv.t !== ultimoMovT) {
      ultimoMovT = mv.t;
      const r = paso(estadoSac, { t: mv.t, vertical: vert }, cfg.SACUDIDA);
      estadoSac = r.estado; s = { evento: r.evento, enCurso: r.enCurso };
    } else s = { evento: null, enCurso: estadoSac.fase !== 'reposo' };
  }

  controlador.actualizar({ t, valido: valido && Boolean(neutral), orientacion: candidato, sacudida: s });

  if (s.evento) ui.log(`Sacudida hacia ${s.evento} reconocida`, 'ok');
  ultimoDibujo = { o: valido ? o : null, lin, vertical: vert, origen: lin?.origen, candidato, s, valido, pantallaOk: vertical };
  if (!dibujoPendiente) { dibujoPendiente = true; requestAnimationFrame(dibujar); }
}

function dibujar() {
  dibujoPendiente = false;
  const d = ultimoDibujo; if (!d) return;
  ui.lecturas({ o: d.o, lin: d.lin, vertical: d.vertical, origen: d.origen === 'estimada' ? 'estimada (gravedad restada)' : d.origen });
  ui.visual(neutral && d.valido ? filtrada : null, cfg.ORIENTACION);
  let g;
  if (!d.pantallaOk) g = 'Gira el teléfono a vertical';
  else if (!d.valido) g = 'Sin datos válidos';
  else if (!neutral) g = 'Calibra la posición neutral';
  else if (d.s.enCurso && estadoSac.fase === 'impulso') g = 'Sacudida en curso…';
  else if (d.candidato === 'conflicto') g = 'Conflicto: dos movimientos a la vez';
  else if (d.candidato === null) g = 'Neutral';
  else g = GESTO_TEXTO[d.candidato] ?? d.candidato;
  ui.gesto(g, d.candidato && d.candidato !== 'invalido' && d.candidato !== 'conflicto');
}

// Vigilante: si dejan de llegar muestras, se procesan como inválidas (el controlador desarma).
setInterval(() => {
  if (!sensoresOk && !simulador) return;
  const t = performance.now();
  if (!ultima || t - (ultima.orientacion?.t ?? 0) > cfg.SENSORES.maxEdadMs) {
    procesar({ orientacion: ultima?.orientacion ?? null, movimiento: null, pantalla: ultima?.pantalla ?? 0, t });
  }
}, 100);

// ---------------------------------------------------------------- sensores reales
const sensores = crearSensores({
  onMuestra: m => { if (!simulador) procesar(m); },
  onEstado: e => {
    sensoresOk = e === 'activo';
    ui.chip('p-sensores', e === 'activo' ? 'ok' : e === 'esperando' ? 'aviso' : 'inactivo',
      ({ activo: 'Activos', esperando: 'Esperando…', inactivo: 'Inactivos' })[e]);
  },
});

$('btn-sensores').addEventListener('click', async () => {
  if (sensores.activo()) return apagarSensores('sensores desactivados');
  ui.habilitar('btn-sensores', false);
  try {
    await sensores.activar();
    simulador = false; ui.modo(modo, false);
    $('btn-sensores').querySelector('span').textContent = 'Desactivar sensores';
    ui.habilitar('btn-calibrar', true);
    ui.log('Sensores activos. Coloca el teléfono en una posición cómoda y pulsa «Calibrar».', 'ok');
  } catch (e) {
    ui.chip('p-sensores', 'mal', 'No disponibles');
    ui.log(`Sensores: ${e.message}`, 'mal');
  } finally { ui.habilitar('btn-sensores', true); }
});

function apagarSensores(motivo) {
  controlador.desarmar(motivo);
  sensores.desactivar();
  neutral = null; filtrada = null; previo = null; estadoSac = { ...ESTADO_INICIAL };
  $('btn-sensores').querySelector('span').textContent = 'Activar sensores';
  if (!simulador) ui.habilitar('btn-calibrar', false);
  ui.visual(null, cfg.ORIENTACION);
  ui.log(`${motivo}. Listeners retirados.`, 'aviso');
}

// ---------------------------------------------------------------- calibración
$('btn-calibrar').addEventListener('click', () => {
  controlador.desarmar('calibración');
  calibrando = { muestras: [] };
  ui.habilitar('btn-calibrar', false); $('btn-calibrar').querySelector('span').textContent = 'Calibrando…';
  ui.log('Calibrando: mantén el teléfono quieto en tu posición cómoda…');
  setTimeout(terminarCalibracion, 1200);
});

function terminarCalibracion() {
  const lista = calibrando?.muestras ?? [];
  calibrando = null;
  $('btn-calibrar').querySelector('span').textContent = 'Calibrar'; ui.habilitar('btn-calibrar', true);
  const ultimas = lista.slice(-cfg.SENSORES.muestrasCalibracion);
  const c = calibrar(ultimas, cfg.SENSORES.maxRuidoCalibracion);
  if (!c) { ui.log('No se pudo calibrar: el teléfono se movió o no hubo datos válidos. Repite quieto.', 'aviso'); return; }
  neutral = c; filtrada = null; previo = null; estadoSac = { ...ESTADO_INICIAL };
  ui.log(`Neutral: alpha ${c.alpha.toFixed(1)}°, beta ${c.beta.toFixed(1)}°, gamma ${c.gamma.toFixed(1)}° (ruido ${c.ruido.toFixed(1)}°).`, 'ok');
  // Sacudidas: acceleration directa o gravedad estimada y validada
  const conAcel = ultimas.filter(m => m.acel && Number.isFinite(m.acel.x)).length;
  if (conAcel >= ultimas.length / 2) {
    sacudidaOk = { fiable: true, signo: 1, motivo: 'acceleration del navegador' };
  } else {
    const v = validarGravedad(ultimas, cfg.SACUDIDA.maxErrorGravedad);
    sacudidaOk = { ...v, motivo: v.fiable ? `gravedad estimada (error ${v.error.toFixed(2)} m/s²)` : 'gravedad no fiable' };
  }
  ui.texto('estado-sacudida', sacudidaOk.fiable ? `activas · ${sacudidaOk.motivo}` : `desactivadas · ${sacudidaOk.motivo}`);
  ui.log(sacudidaOk.fiable ? `Sacudidas activas (${sacudidaOk.motivo}).` : 'Sacudidas DESACTIVADAS: la aceleración no es fiable en este dispositivo.', sacudidaOk.fiable ? 'ok' : 'aviso');
}

// ---------------------------------------------------------------- habilitación mantenida
function presionar() {
  if (controlador.obtener().estado === ESTADOS.ERROR) return ui.log('Rearma primero.', 'aviso');
  const falta = !(sensoresOk || simulador) ? 'Activa los sensores.'
    : !neutral ? 'Calibra la posición neutral.'
    : candidatoActual !== null ? 'Vuelve a la posición neutral antes de mover.'
    : modo === 'real' && !condicionesReal() ? 'El envío real no está disponible (revisa sesión, WSS y API).' : '';
  if (falta) return ui.log(`No se habilitó: ${falta}`, 'aviso');
  ui.presionado(true);
  if (modo === 'real') controlador.armar(); else controlador.iniciarLocal();
}
function soltar(e) {
  if (e && $('sw-sim-mantener').checked) return;      // la mantiene el interruptor del simulador
  if (![ESTADOS.LOCAL, ESTADOS.ARMADO, ESTADOS.ENVIANDO].includes(controlador.obtener().estado)) return;
  ui.presionado(false);
  controlador.desarmar('habilitación suelta');
}
const boton = $('btn-mantener');
boton.addEventListener('pointerdown', e => { e.preventDefault(); boton.setPointerCapture?.(e.pointerId); presionar(); });
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) boton.addEventListener(ev, soltar);
boton.addEventListener('contextmenu', e => e.preventDefault());
boton.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); presionar(); } });
boton.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') soltar(); });
boton.addEventListener('blur', soltar);

// ---------------------------------------------------------------- botones mantenidos (cabina y pala)
// Alternativa sencilla a rotar y sacudir: mientras se presiona, se mueve; al soltar, DETENER.
let botonManual = null;
function iniciarManual(btn) {
  if (botonManual) return;
  const st = controlador.obtener().estado;
  if (st === ESTADOS.ERROR) return ui.log('Rearma primero.', 'aviso');
  if (modo === 'real' && !condicionesReal(true)) return ui.log('El envío real no está disponible (revisa sesión, WSS y API).', 'aviso');
  const yaHabilitado = [ESTADOS.LOCAL, ESTADOS.ARMADO, ESTADOS.ENVIANDO].includes(st);
  if (!yaHabilitado) { if (modo === 'real') controlador.armar(); else controlador.iniciarLocal(); }
  botonManual = { btn, habilitoSolo: !yaHabilitado };
  btn.dataset.presionado = 'true';
  controlador.iniciarManual(btn.dataset.mantener);
}
function soltarManual() {
  if (!botonManual) return;
  const { btn, habilitoSolo } = botonManual;
  botonManual = null; btn.dataset.presionado = 'false';
  if (habilitoSolo) controlador.desarmar('botón soltado'); else controlador.finManual();
}
for (const b of document.querySelectorAll('[data-mantener]')) {
  b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); iniciarManual(b); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, soltarManual);
  b.addEventListener('contextmenu', e => e.preventDefault());
  b.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); iniciarManual(b); } });
  b.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') soltarManual(); });
  b.addEventListener('blur', soltarManual);
}

// ---------------------------------------------------------------- modo local / envío real
function condicionesReal(sinSensores = false) {
  return !simulador && (sensoresOk || sinSensores) && api.hayToken() && wsEstado === 'en_linea' && apiOk
    && Boolean(catalogo) && !catalogo.faltan.includes('detener');
}

for (const b of document.querySelectorAll('button[data-modo]')) b.addEventListener('click', () => {
  const nuevo = b.dataset.modo;
  if (nuevo === modo) return;
  if (nuevo === 'real') {
    const falta = simulador ? 'El simulador de escritorio solo funciona en modo local.'
      : !sensoresOk ? 'Activa los sensores del teléfono.'
      : !api.hayToken() ? 'Inicia sesión.'
      : wsEstado !== 'en_linea' ? 'El WebSocket no está en línea.'
      : !apiOk ? 'El servidor no responde.'
      : !catalogo || catalogo.faltan.includes('detener') ? 'El catálogo no tiene DETENER.' : '';
    if (falta) return ui.log(`No se habilitó el envío real: ${falta}`, 'aviso');
  }
  controlador.desarmar('cambio de modo');
  modo = nuevo; ui.modo(modo, simulador);
  ui.log(modo === 'real' ? 'ENVÍO REAL habilitado: mantén presionado «Mantener para mover». Hardware desconectado.' : 'Modo local: los movimientos se simulan.', 'aviso');
});

function forzarLocal(motivo) {
  if (modo === 'real') { modo = 'local'; ui.modo(modo, simulador); ui.log(`Volvió a modo local: ${motivo}`, 'aviso'); }
}

// ---------------------------------------------------------------- DETENER y rearme
function detenerYa() {
  controlador.detener('botón DETENER');
  if (!esReal() && enviarComando && catalogo?.ids.detener && modo === 'real') {
    enviarComando('detener').then(() => ui.log('STOP enviado por REST.', 'ok'), e => ui.log(`STOP no confirmado: ${e.message}`, 'mal'));
  }
}
$('btn-detener').addEventListener('click', detenerYa);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && contexto.pagina === 'sensorial') detenerYa(); });
$('btn-rearme').addEventListener('click', () => { controlador.reiniciar(); forzarLocal('rearme'); ui.log('Rearmado manual: estado DESARMADO.', 'aviso'); });

// ---------------------------------------------------------------- botones táctiles
for (const b of document.querySelectorAll('[data-accion]')) b.addEventListener('click', () => {
  const clave = b.dataset.accion;
  if (modo === 'real' && !condicionesReal()) return ui.log('El envío real no está disponible.', 'aviso');
  controlador.accion(clave, { simulado: modo !== 'real' });
});

// ---------------------------------------------------------------- seguridad de la página
document.addEventListener('visibilitychange', () => { if (document.hidden) { controlador.desarmar('pantalla oculta'); ui.presionado(false); } });
window.addEventListener('offline', () => { if (esReal()) controlador.fallar('pérdida de red'); forzarLocal('sin red'); });
window.addEventListener('orientationchange', () => controlador.desarmar('cambio de orientación de pantalla'));

// ---------------------------------------------------------------- sesión, catálogo, WSS y salud
const ws = crearWs({
  onEstado: e => {
    wsEstado = e; contexto.wsEstado = e; bus.emit('ws-estado', e);
    ui.chip('p-wss', e === 'en_linea' ? 'ok' : e === 'conectando' || e === 'reconectando' ? 'aviso' : 'mal',
      ({ en_linea: 'En línea', conectando: 'Conectando…', reconectando: 'Reconectando…', desconectado: 'Desconectado', rechazado: 'Rechazado' })[e] ?? e);
    if (e !== 'en_linea') { if (esReal()) controlador.fallar('WSS no disponible'); forzarLocal('WSS no disponible'); }
    ui.log(`WSS: ${e}`, e === 'en_linea' ? 'ok' : 'aviso');
  },
  onEvento: m => {
    bus.emit('ws-evento', m);
    if (m.tipo === 'estado_inicial') return ui.log('WSS: estado inicial recibido');
    const r = resumirEvento(m);
    if (r.id_vehiculo !== null && r.id_vehiculo !== cfg.VEHICLE_ID) return;
    let t = `${r.tipo}${r.id_comando !== null ? ` · id_comando ${r.id_comando}` : ''}${r.fecha_hora ? ` · ${r.fecha_hora}` : ''}`;
    let coincide;
    if (r.tipo === 'movimiento_manual' && ultimaSolicitud?.id_comando != null) {
      coincide = r.id_comando === ultimaSolicitud.id_comando;
      t += coincide ? ' · coincide con la solicitud' : ` · DISCREPANCIA (se pidió ${ultimaSolicitud.id_comando})`;
    }
    ui.evento(`${t} — evento de comando, no confirmación del dispositivo`, coincide);
    ui.log(`WSS evento: ${t}`, coincide === false ? 'mal' : 'info');
  },
  onFalla: motivo => { if (esReal()) controlador.fallar(motivo); },
});

// Inicio de sesión desde la ventana «Iniciar sesión» (igual que Control IoT).
// rolEsperado: el tipo de cuenta elegido (Administrador, Cliente o Invitado).
async function abrirSesion(promesa, rolEsperado) {
  const r = await promesa;
  const malRol = validarRol(r.usuario, rolEsperado);
  if (malRol) {
    api.setToken(r.token);
    try { await api.cerrarSesion(); } catch { /* el token caduca solo */ }
    api.setToken('');
    throw new Error(malRol);
  }
  try {
    api.setToken(r.token); ui.sesion(r.usuario); acceso.usuario(r.usuario);
    ui.log(`Sesión iniciada como ${r.usuario.rol}.`, 'ok');
    catalogo = api.mapearCatalogo(await api.getComandos(cfg.VEHICLE_ID));
    enviarComando = api.crearEnvio(catalogo, {
      inicial: cfg.INICIAL,
      onEstado: (estado, accion) => { ui.accesorios(estado); ui.log(`Acción enviada: ${etiqueta(accion)}`, 'ok'); },
    });
    ui.accesorios(cfg.INICIAL);
    ui.log(`Catálogo real: ${Object.entries(catalogo.ids).map(([k, v]) => `${k}=${v.id_comando}`).join(', ')}`, 'ok');
    if (catalogo.faltan.length) ui.log(`Faltan en el catálogo: ${catalogo.faltan.join(', ')}.`, 'aviso');
    contexto.token = api.getToken; contexto.catalogo = catalogo; contexto.enviar = enviarComando;
    bus.emit('sesion', r.usuario);
    ws.iniciar(api.getToken());
  } catch (e) {
    api.setToken(''); ui.sesion(null); acceso.usuario(null);
    ui.log(`Acceso: ${e.message}`, 'mal');
    throw e;
  }
}

async function cerrarSesion() {
  controlador.desarmar('sesión cerrada'); forzarLocal('sesión cerrada'); ws.detener();
  try { await api.cerrarSesion(); } catch { /* el token caduca solo */ }
  api.setToken(''); catalogo = null; enviarComando = null; ui.sesion(null); acceso.usuario(null); ui.log('Sesión cerrada.', 'aviso');
  contexto.catalogo = null; contexto.enviar = null; bus.emit('sesion', null);
}

const acceso = crearAcceso({
  entrar: ({ rol, correo, clave }) => abrirSesion(rol === 'INVITADO' ? api.entrarInvitado() : api.login(correo, clave), rol),
  salir: cerrarSesion,
});

async function salud() {
  try { await api.ping(cfg.HEALTH_PATH); apiOk = true; contexto.apiOk = true; ui.chip('p-api', 'ok', 'Disponible'); }
  catch { apiOk = false; contexto.apiOk = false; ui.chip('p-api', 'mal', 'No disponible'); if (esReal()) controlador.fallar('API no disponible'); }
  if (!apiOk || !cfg.DB_HEALTH_PATH) return ui.chip('p-rds', 'inactivo', 'Sin verificar');
  try { await api.ping(cfg.DB_HEALTH_PATH); ui.chip('p-rds', 'ok', 'Disponible'); }
  catch (e) { ui.chip('p-rds', e.status === 404 ? 'inactivo' : 'mal', e.status === 404 ? 'Sin verificar' : 'No disponible'); }
}
salud(); setInterval(salud, cfg.HEALTH_EVERY_MS);

// ---------------------------------------------------------------- simulador de escritorio (solo local)
const sim = { alpha: 0, beta: 40, gamma: 0, vertical: 0, timer: null, rafaga: [] };
function muestraSimulada() {
  const t = performance.now();
  const v = sim.rafaga.length ? sim.rafaga.shift() : 0;
  const f = filaVertical(sim.beta, sim.gamma);              // vector unitario del eje vertical en el teléfono
  procesar({
    t, pantalla: 0,
    orientacion: { t, alpha: sim.alpha, beta: sim.beta, gamma: sim.gamma },
    movimiento: { t, acel: { x: f.x * v, y: f.y * v, z: f.z * v }, acelG: null },
  });
}
$('sw-sim-mantener').addEventListener('change', e => {
  if (!simulador) { e.target.checked = false; return; }
  if (e.target.checked) { presionar(); if (controlador.obtener().estado !== ESTADOS.LOCAL) e.target.checked = false; }
  else soltar();
});
$('sw-simulador').addEventListener('change', e => {
  ui.habilitar('sw-sim-mantener', e.target.checked); ui.marcar('sw-sim-mantener', false);
  if (e.target.checked) {
    if (sensores.activo()) apagarSensores('se activó el simulador');
    forzarLocal('simulador activo');
    simulador = true; ui.modo(modo, true);
    ui.chip('p-sensores', 'aviso', 'Simulador');
    ui.habilitar('btn-calibrar', true);
    sim.timer = setInterval(muestraSimulada, 20);
    ui.log('SIMULADOR DE ESCRITORIO activo: datos sintéticos, solo modo local.', 'aviso');
  } else {
    clearInterval(sim.timer); controlador.desarmar('simulador apagado');
    simulador = false; neutral = null; ui.modo(modo, false);
    ui.chip('p-sensores', 'inactivo', 'Inactivos'); ui.habilitar('btn-calibrar', false);
    ui.log('Simulador apagado.');
  }
});
for (const k of ['alpha', 'beta', 'gamma']) {
  const el = $(`sim-${k}`);
  el.addEventListener('input', () => { sim[k] = Number(el.value); $(`sim-${k}-v`).textContent = `${el.value}°`; });
}
// Perfil de sacudida sintética cada 20 ms: impulso de 140 ms y frenado de 80 ms
const rafaga = s => [...Array(7).fill(8 * s), ...Array(4).fill(-6 * s)];
$('sim-arriba').addEventListener('click', () => { sim.rafaga = rafaga(1); });
$('sim-abajo').addEventListener('click', () => { sim.rafaga = rafaga(-1); });
$('sim-neutral').addEventListener('click', () => {
  for (const [k, v] of [['alpha', 0], ['beta', 40], ['gamma', 0]]) { sim[k] = v; $(`sim-${k}`).value = v; $(`sim-${k}-v`).textContent = `${v}°`; }
});

// ---------------------------------------------------------------- ajustes
const AJUSTES = [
  ['a-orugas', cfg.ORIENTACION, 'zonaOrugas'], ['a-cabina', cfg.ORIENTACION, 'zonaCabina'],
  ['a-estable', cfg.CONTROL, 'estableMs'], ['a-umbral', cfg.SACUDIDA, 'umbral'],
  ['a-vmin', cfg.SACUDIDA, 'ventanaMinMs'], ['a-vmax', cfg.SACUDIDA, 'ventanaMaxMs'],
  ['a-bloqueo', cfg.SACUDIDA, 'bloqueoMs'], ['a-pulso', cfg.SACUDIDA, 'pulsoMs'],
];
for (const [id, obj, clave] of AJUSTES) {
  const el = $(id); el.value = obj[clave];
  el.addEventListener('change', () => {
    const v = Number(el.value);
    if (!Number.isFinite(v) || v <= 0) { el.value = obj[clave]; return; }
    obj[clave] = v; ui.log(`Ajuste ${clave} = ${v}`);
  });
}
for (const [id, clave] of [['inv-beta', 'signoBeta'], ['inv-gamma', 'signoGamma'], ['inv-alpha', 'signoAlpha']]) {
  $(id).addEventListener('change', e => { cfg.ORIENTACION[clave] = e.target.checked ? -1 : 1; ui.log(`Signo ${clave}: ${cfg.ORIENTACION[clave]}`); });
}

// ---------------------------------------------------------------- páginas (Sensorial | IA)
// Fuente de control exclusiva: al salir de la página sensorial se desarma (STOP) y vuelve a modo local.
bus.on('pagina', pagina => {
  if (pagina !== 'sensorial') { controlador.desarmar('cambio de página'); forzarLocal('cambio de página'); ui.presionado(false); }
});

// ---------------------------------------------------------------- arranque
ui.estadoControlador({ estado: ESTADOS.DESARMADO, activo: null, requiereNeutral: true }, etiqueta);
ui.chip('p-sensores', 'inactivo', 'Inactivos');
ui.chip('p-wss', 'inactivo', 'Desconectado');
ui.chip('p-api', 'aviso', 'Comprobando…');
ui.chip('p-rds', 'inactivo', 'Sin verificar');
ui.sesion(null); ui.modo(modo, false); ui.visual(null, cfg.ORIENTACION);
acceso.abrir();                                   // igual que Control IoT: al entrar se pide la sesión
ui.accesorios(cfg.INICIAL);
const problema = disponibilidad();
const tactil = matchMedia('(pointer: coarse)').matches;
if (problema && !tactil) $('simulador').open = true;   // en escritorio sin sensores se abre el simulador
if (problema) ui.log(`${problema} Puedes usar el simulador de escritorio en modo local.`, 'aviso');
ui.log('Aplicación lista. Inicia desarmada y en modo local. Las lecturas no salen del teléfono.');

iniciarNav();
montarGemelo($('gemelo-slot')).then(() => ui.log('Gemelo digital 3D cargado.', 'ok')).catch(e => ui.log(`No se pudo cargar el gemelo 3D: ${e.message}`, 'mal'));
import('./ia/voz-app.js?v=20').catch(e => ui.log(`No se pudo cargar la página de voz: ${e.message}`, 'mal'));
import('./gestos/gestos-app.js?v=20').catch(e => ui.log(`No se pudo cargar la página de gestos: ${e.message}`, 'mal'));
