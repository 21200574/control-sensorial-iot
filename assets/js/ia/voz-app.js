// Página «Voz · IA» en modo conversación (estilo asistente de voz):
//   escucha continua → frase detectada → IA propone → la app pregunta en voz alta → «sí» / «no» → REST → WSS.
// Reutiliza la sesión, el catálogo, el envío REST y el WebSocket de la página sensorial (compartido.js).
import { CONFIG, ACCION_CODIGO } from '../config.js';
import { bus, contexto } from '../compartido.js';
import { crearGrabadora, crearEscuchaContinua, disponibilidadAudio } from './audio-manager.js';
import { crearClienteIA } from './ai-client.js';
import { crearControladorVoz, ESTADOS_VOZ, normalizarCodigo } from './voice-controller.js';
import { chip, log } from '../ui.js';

const $ = id => document.getElementById(id);
const IA = CONFIG.IA;
let modo = 'local';
let ultimaSolicitud = null;
let escuchando = false;          // la escucha continua está activada por el usuario

// ---------------------------------------------------------------- catálogo real
const norm = s => normalizarCodigo(s);
function permitidos() {
  const ids = contexto.catalogo?.ids ?? {};
  return new Set(Object.values(ids).map(v => norm(v.nombre)).filter(c => c !== 'DEMO'));
}
function claveDe(codigo) {
  const ids = contexto.catalogo?.ids ?? {};
  return Object.entries(ids).filter(([, v]) => norm(v.nombre) === codigo).map(([k]) => k)[0] ?? null;
}
const idDe = clave => contexto.catalogo?.ids?.[clave]?.id_comando ?? null;
const accionDe = codigo => ACCION_CODIGO[codigo] ?? codigo;

// ---------------------------------------------------------------- voz de la app (respuestas habladas)
let hablando = false;
const burbuja = t => { $('voz-burbuja').textContent = t; };
function decir(texto) {
  burbuja(texto);
  const puede = $('sw-voz-hablar').checked && 'speechSynthesis' in window;
  if (!puede) { setTimeout(reanudarSiToca, 150); return; }     // sin voz: se sigue escuchando de inmediato
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(texto);
  u.lang = 'es-MX'; u.rate = 1.05;
  const voces = speechSynthesis.getVoices();
  const voz = voces.find(v => v.lang?.startsWith('es-MX')) ?? voces.find(v => v.lang?.startsWith('es'));
  if (voz) u.voice = voz;
  hablando = true; escucha.pausar();                 // no escucharse a sí misma
  const fin = () => { hablando = false; setTimeout(reanudarSiToca, 250); };
  u.onend = fin; u.onerror = fin;
  speechSynthesis.speak(u);
}

function reanudarSiToca() {
  const e = controlador.obtener().estado;
  if (escuchando && !hablando && [ESTADOS_VOZ.DESARMADO, ESTADOS_VOZ.PROPUESTA].includes(e)) escucha.reanudar();
}

// ---------------------------------------------------------------- controlador
const controlador = crearControladorVoz({
  config: { permitidos, durMin: IA.DUR_MIN, durMax: IA.DUR_MAX, vigenciaMs: IA.VIGENCIA_MS },
  enviar: clave => (contexto.enviar ? contexto.enviar(clave) : Promise.reject(new Error('Sin sesión o catálogo'))),
  claveDe,
  onEstado: ({ estado, propuesta, activo }) => {
    const e = $('voz-estado'); e.dataset.estado = estado; e.textContent = estado;
    $('voz-confirmar').disabled = estado !== ESTADOS_VOZ.PROPUESTA;
    $('voz-cancelar').disabled = ![ESTADOS_VOZ.GRABANDO, ESTADOS_VOZ.PROPUESTA, ESTADOS_VOZ.INTERPRETANDO].includes(estado);
    $('voz-grabar').disabled = escuchando || ![ESTADOS_VOZ.DESARMADO, ESTADOS_VOZ.PROPUESTA].includes(estado);
    $('voz-finalizar').disabled = escuchando || estado !== ESTADOS_VOZ.GRABANDO;
    $('voz-texto-enviar').disabled = ![ESTADOS_VOZ.DESARMADO, ESTADOS_VOZ.PROPUESTA].includes(estado);
    $('voz-rearme').hidden = estado !== ESTADOS_VOZ.ERROR;
    $('voz-activo').textContent = activo ? accionDe(norm(contexto.catalogo?.ids?.[activo]?.nombre ?? activo)) : '—';
    document.body.dataset.voz = estado;
    mostrarPropuesta(propuesta);
    if (estado === ESTADOS_VOZ.DESARMADO) reanudarSiToca();
  },
  onEvento: ev => {
    const n = ev.clave ? `${contexto.catalogo?.ids?.[ev.clave]?.nombre ?? ev.clave}` : '';
    switch (ev.tipo) {
      case 'simulado': $('voz-http').textContent = '— (modo local: no se envió)'; $('voz-http').dataset.ok = ''; log(`VOZ LOCAL: ${n}${ev.motivo ? ` · ${ev.motivo}` : ''}`); break;
      case 'solicitado':
        ultimaSolicitud = { id_comando: idDe(ev.clave) };
        $('voz-http').textContent = `esperando respuesta (${n})…`; $('voz-http').dataset.ok = ''; $('voz-wss').textContent = 'esperando evento WSS…'; $('voz-wss').dataset.ok = '';
        log(`VOZ SOLICITUD ${n}${ev.motivo ? ` · ${ev.motivo}` : ''}`); break;
      case 'aceptado': $('voz-http').textContent = `HTTP aceptado (${n})`; $('voz-http').dataset.ok = 'true'; log(`VOZ HTTP aceptado: ${n}`, 'ok'); break;
      case 'error': $('voz-http').textContent = `Error: ${ev.error}`; $('voz-http').dataset.ok = 'false'; log(`VOZ HTTP error (${n}): ${ev.error}`, 'mal'); break;
      case 'rechazo':
        $('voz-transcripcion').textContent = ev.transcripcion || '—';
        $('voz-rechazo').textContent = `No se ejecutó: ${ev.motivo}.`; $('voz-rechazo').hidden = false;
        log(`VOZ rechazo: ${ev.motivo}`, 'aviso'); break;
      case 'cancelado': log(`VOZ cancelado: ${ev.motivo}`, 'aviso'); break;
      case 'falla': log(`VOZ ERROR: ${ev.motivo}. Rearma manualmente.`, 'mal'); break;
      case 'ignorado': log(`VOZ ignorado: ${ev.motivo}`, 'aviso'); break;
    }
  },
});

function mostrarPropuesta(p) {
  const caja = $('voz-propuesta');
  if (!p) { caja.hidden = true; return; }
  caja.hidden = false; $('voz-rechazo').hidden = true;
  $('voz-transcripcion').textContent = p.transcripcion || '—';
  $('voz-codigo').textContent = p.codigo;
  $('voz-id').textContent = idDe(p.clave) ?? '—';
  $('voz-accion').textContent = accionDe(p.codigo);
  $('voz-duracion').textContent = p.duracion_ms ? `${p.duracion_ms} ms` : 'una vez (sin pulso)';
}

// ---------------------------------------------------------------- IA
const cliente = crearClienteIA({
  base: IA.BASE, ruta: IA.RUTA, rutaConfirmar: IA.RUTA_CONFIRMAR, rutaSalud: IA.SALUD,
  timeoutMs: IA.TIMEOUT_MS, token: () => contexto.token(),
});

function errorIA(e) {
  const msg = { cuota: 'Cuota gratuita o límite agotado (429). No se activa ningún pago; espera o cambia de proveedor.', timeout: 'La IA tardó demasiado (timeout).', json: 'La IA devolvió un JSON inválido.', auth: 'La sesión no es válida para el servicio de IA.' }[e.tipo] ?? e.message;
  chip('p-ia', 'mal', e.tipo === 'cuota' ? 'Cuota agotada' : 'Error');
  apagarEscucha();
  controlador.fallar(`${msg}${e.message && !msg.includes(e.message) ? ` (${e.message})` : ''}`);
  decir(e.tipo === 'cuota' ? 'Se agotó la cuota gratuita de la inteligencia artificial.' : 'Hubo un error con la inteligencia artificial. Rearma para continuar.');
}

function listoParaIA() {
  if (!contexto.token()) { decir('Primero inicia sesión.'); return false; }
  if (!contexto.catalogo) { decir('Aún no se carga el catálogo de comandos.'); return false; }
  return true;
}

let ultimoNoEntendi = 0;
async function interpretar(entrada) {
  if (!listoParaIA()) { controlador.cancelar('sin sesión o catálogo'); return; }
  const g = controlador.interpretando();
  if (!g) return;
  escucha.pausar(); burbuja('Pensando…');
  $('voz-rechazo').hidden = true; $('voz-latencia').textContent = '…';
  const proveedor = $('voz-proveedor').value;
  try {
    const { propuesta, latenciaMs } = await cliente.interpretar({ ...entrada, proveedor });
    $('voz-latencia').textContent = `${latenciaMs} ms (${proveedor})`;
    log(`IA (${proveedor}, ${latenciaMs} ms): «${String(propuesta.transcripcion ?? '').slice(0, 120)}» → ${propuesta.valido ? propuesta.codigo : 'rechazada'}`);
    const p = controlador.recibir(propuesta, g);
    if (!p) {
      const oido = String(propuesta.transcripcion ?? '').trim();
      // Con escucha continua, el ruido o la plática casual no deben hacer hablar a la app a cada rato.
      if (oido && Date.now() - ultimoNoEntendi > 6000) { ultimoNoEntendi = Date.now(); decir('No entendí una orden. Repítela, por favor.'); }
      else { burbuja(escuchando ? 'Te escucho… di una orden.' : 'No se reconoció una orden.'); reanudarSiToca(); }
      return;
    }
    if (p.codigo === 'DETENER') { await ejecutar(); return; }   // detener es seguro: se ejecuta sin preguntar
    log(`Propuesta: ${p.codigo} (${accionDe(p.codigo)}). Esperando «sí» o «no».`, 'ok');
    decir(`¿${accionDe(p.codigo)}? Di sí o no.`);
  } catch (e) { $('voz-latencia').textContent = '—'; errorIA(e); }
}

async function ejecutar() {
  if (modo === 'real' && !condicionesReal()) { controlador.cancelar('envío real no disponible'); decir('El envío real no está disponible.'); return; }
  const p = controlador.obtener().propuesta;
  const ok = await controlador.confirmar({ enviarReal: modo === 'real' });
  if (ok && p) burbuja(`${accionDe(p.codigo)}${modo === 'real' ? '' : ' (simulado)'} ✓`);
}

async function respuestaPorVoz(audio) {
  if (!listoParaIA()) return;
  escucha.pausar(); burbuja('Pensando…');
  try {
    const { propuesta: r, latenciaMs } = await cliente.confirmar({ audio, proveedor: $('voz-proveedor').value });
    $('voz-latencia').textContent = `${latenciaMs} ms`;
    log(`Respuesta por voz: «${r.transcripcion ?? ''}» → ${r.respuesta}`);
    if (controlador.obtener().estado !== ESTADOS_VOZ.PROPUESTA) { reanudarSiToca(); return; }   // venció mientras tanto
    if (r.respuesta === 'si') { await ejecutar(); return; }
    if (r.respuesta === 'no') { controlador.cancelar('dijiste «no»'); decir('Cancelado.'); return; }
    // Otra frase: se toma como una nueva orden (la propuesta anterior se descarta).
    controlador.cancelar('nueva orden');
    if (typeof r.transcripcion === 'string' && r.transcripcion.trim()) await interpretar({ texto: r.transcripcion.trim() });
    else { burbuja('¿Sí o no?'); reanudarSiToca(); }
  } catch (e) { errorIA(e); }
}

// ---------------------------------------------------------------- escucha continua
const lienzo = $('voz-onda'), ctx = lienzo.getContext('2d');
function dibujarOnda(datos, rms, ms) {
  const w = lienzo.width = lienzo.clientWidth * devicePixelRatio, h = lienzo.height = lienzo.clientHeight * devicePixelRatio;
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = 2 * devicePixelRatio;
  ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue('--plasma').trim() || '#3de3ff';
  ctx.beginPath();
  for (let i = 0; i < datos.length; i++) {
    const x = (i / (datos.length - 1)) * w, y = (datos[i] / 255) * h;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.stroke();
  $('voz-tiempo').textContent = ms ? `${(ms / 1000).toFixed(1)} / ${IA.MAX_MS / 1000} s` : '';
}
function limpiarOnda() { ctx.clearRect(0, 0, lienzo.width, lienzo.height); $('voz-tiempo').textContent = ''; }

const TEXTO_ESCUCHA = {
  calibrando: 'Midiendo el ruido del lugar… guarda silencio un momento.',
  escuchando: 'Te escucho… di una orden.',
  oyendo: 'Te estoy oyendo…',
};
const escucha = crearEscuchaContinua({
  maxMs: IA.MAX_MS, silencioMs: IA.SILENCIO_MS,
  onNivel: dibujarOnda,
  onEstado: e => {
    document.body.dataset.escucha = e;
    if (TEXTO_ESCUCHA[e] && !hablando && controlador.obtener().estado !== ESTADOS_VOZ.PROPUESTA) burbuja(TEXTO_ESCUCHA[e]);
  },
  onSegmento: r => {
    log(`Frase detectada: ${(r.duracionMs / 1000).toFixed(1)} s, ${(r.blob.size / 1024).toFixed(0)} KB.`);
    const e = controlador.obtener().estado;
    if (e === ESTADOS_VOZ.PROPUESTA) respuestaPorVoz(r);
    else if (e === ESTADOS_VOZ.DESARMADO) { controlador.grabar(); interpretar({ audio: r }); }
  },
});

async function encenderEscucha() {
  const problema = disponibilidadAudio();
  if (problema) { log(`Micrófono: ${problema} Usa la entrada de texto de prueba.`, 'aviso'); $('voz-texto-panel').open = true; return; }
  if (controlador.obtener().estado === ESTADOS_VOZ.ERROR) { decir('Primero pulsa Rearmar.'); return; }
  if (!listoParaIA()) return;
  try {
    await escucha.iniciar();
    escuchando = true;
    $('voz-escucha').setAttribute('aria-pressed', 'true'); $('voz-escucha-txt').textContent = 'Escuchando · toca para apagar';
    log('Escucha continua activada.', 'ok');
  } catch (e) { log(`Micrófono: ${e.message} Usa la entrada de texto de prueba.`, 'mal'); $('voz-texto-panel').open = true; }
}
function apagarEscucha(motivo) {
  if (!escuchando) return;
  escuchando = false; escucha.detener(); limpiarOnda();
  $('voz-escucha').setAttribute('aria-pressed', 'false'); $('voz-escucha-txt').textContent = 'Activar escucha';
  burbuja('Escucha apagada.');
  if (motivo) log(`Escucha apagada: ${motivo}.`, 'aviso');
}
$('voz-escucha').addEventListener('click', () => (escuchando ? apagarEscucha('por el usuario') : encenderEscucha()));

// ---------------------------------------------------------------- modo manual (Grabar / Finalizar)
const grabadora = crearGrabadora({ maxMs: IA.MAX_MS, onNivel: dibujarOnda, onAutoFin: r => terminarManual(r) });
function terminarManual(r) {
  limpiarOnda();
  if (r.silencio || r.duracionMs < 300 || r.blob.size < 1000) { controlador.cancelar('silencio o audio incompleto'); burbuja('No se detectó voz.'); return; }
  interpretar({ audio: r });
}
$('voz-grabar').addEventListener('click', async () => {
  if (escuchando) return;
  const problema = disponibilidadAudio();
  if (problema) { log(`Micrófono: ${problema}`, 'aviso'); $('voz-texto-panel').open = true; return; }
  if (!controlador.grabar()) return;
  try { await grabadora.iniciar(); burbuja('Grabando… pulsa Finalizar al terminar (máximo 8 s).'); $('voz-finalizar').disabled = false; }
  catch (e) { controlador.cancelar('micrófono no disponible'); log(`Micrófono: ${e.message}`, 'mal'); }
});
$('voz-finalizar').addEventListener('click', async () => { try { terminarManual(await grabadora.finalizar()); } catch (e) { log(e.message, 'aviso'); } });

// ---------------------------------------------------------------- botones
$('voz-cancelar').addEventListener('click', () => { grabadora.cancelar(); controlador.cancelar('cancelado por el usuario'); decir('Cancelado.'); });
$('voz-confirmar').addEventListener('click', () => ejecutar());
$('voz-texto-form').addEventListener('submit', e => {
  e.preventDefault();
  const texto = $('voz-texto').value.trim();
  if (!texto) return;
  log(`Texto de prueba (sin micrófono): «${texto}»`);
  if (controlador.obtener().estado === ESTADOS_VOZ.PROPUESTA) controlador.cancelar('nueva orden escrita');
  interpretar({ texto });
});

function detenerYa() {
  grabadora.cancelar(); if ('speechSynthesis' in window) speechSynthesis.cancel(); hablando = false;
  controlador.detener('botón DETENER (directo, sin IA)', { enviarReal: modo === 'real' && Boolean(contexto.enviar) });
  burbuja('Detenido.');
}
$('voz-detener').addEventListener('click', detenerYa);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && contexto.pagina === 'ia') detenerYa(); });
$('voz-rearme').addEventListener('click', () => { controlador.reiniciar(); forzarLocal('rearme'); burbuja('Listo. Activa la escucha para continuar.'); log('VOZ: rearmado manual. Estado DESARMADO.', 'aviso'); });

// ---------------------------------------------------------------- modo local / envío real
function condicionesReal() {
  return Boolean(contexto.token()) && contexto.wsEstado === 'en_linea' && contexto.apiOk
    && Boolean(contexto.catalogo) && !contexto.catalogo.faltan.includes('detener');
}
function pintarModo() {
  for (const b of document.querySelectorAll('button[data-voz-modo]')) b.setAttribute('aria-pressed', String(b.dataset.vozModo === modo));
  document.body.dataset.vozModo = modo;
}
function forzarLocal(motivo) { if (modo === 'real') { modo = 'local'; pintarModo(); log(`Voz: volvió a modo local (${motivo}).`, 'aviso'); } }
for (const b of document.querySelectorAll('button[data-voz-modo]')) b.addEventListener('click', () => {
  const nuevo = b.dataset.vozModo;
  if (nuevo === modo) return;
  if (nuevo === 'real') {
    const falta = !contexto.token() ? 'Inicia sesión.' : contexto.wsEstado !== 'en_linea' ? 'El WebSocket no está en línea.'
      : !contexto.apiOk ? 'El servidor no responde.' : !contexto.catalogo || contexto.catalogo.faltan.includes('detener') ? 'El catálogo no tiene DETENER.' : '';
    if (falta) return log(`No se habilitó el envío real por voz: ${falta}`, 'aviso');
  }
  grabadora.cancelar();
  controlador.cancelar('cambio de modo');
  modo = nuevo; pintarModo();
  log(modo === 'real' ? 'Voz: ENVÍO REAL habilitado. Cada orden necesita tu «sí». Hardware desconectado.' : 'Voz: modo local (simula).', 'aviso');
});

// ---------------------------------------------------------------- eventos compartidos y seguridad
const enMovimientoReal = () => modo === 'real' && controlador.obtener().estado === ESTADOS_VOZ.CONFIRMADO;
function pararTodo(motivo) {
  grabadora.cancelar(); apagarEscucha(motivo);
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  hablando = false; controlador.cancelar(motivo);
}
bus.on('pagina', pagina => { if (pagina !== 'ia') { pararTodo('cambio de página'); forzarLocal('cambio de página'); } });
bus.on('ws-estado', e => {
  if (e !== 'en_linea') {
    if (enMovimientoReal() || (controlador.obtener().estado === ESTADOS_VOZ.PROPUESTA && modo === 'real')) controlador.fallar('WebSocket no disponible');
    forzarLocal('WSS no disponible');
  }
});
bus.on('sesion', usuario => { if (!usuario) { pararTodo('sesión cerrada'); forzarLocal('sesión cerrada'); } else saludIA(); });
bus.on('ws-evento', m => {
  if (m.tipo === 'estado_inicial' || (m.id_vehiculo ?? CONFIG.VEHICLE_ID) !== CONFIG.VEHICLE_ID) return;
  let t = `${m.tipo}${m.id_comando != null ? ` · id_comando ${m.id_comando}` : ''}${m.fecha_hora ? ` · ${m.fecha_hora}` : ''}`;
  let coincide;
  if (m.tipo === 'movimiento_manual' && ultimaSolicitud?.id_comando != null) {
    coincide = m.id_comando === ultimaSolicitud.id_comando;
    t += coincide ? ' · coincide con la solicitud' : ` · DISCREPANCIA (se pidió ${ultimaSolicitud.id_comando})`;
  }
  $('voz-wss').textContent = `${t} — evento de comando, no confirmación del dispositivo`;
  $('voz-wss').dataset.ok = coincide === undefined ? '' : String(coincide);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pararTodo('pantalla oculta'); });
window.addEventListener('offline', () => { if (enMovimientoReal()) controlador.fallar('pérdida de red'); forzarLocal('sin red'); });

// ---------------------------------------------------------------- salud de la IA
async function saludIA() {
  try {
    const s = await cliente.salud();
    const activos = Object.entries(s.proveedores ?? {}).filter(([k, v]) => v && k !== 'reglas').map(([k]) => k);
    chip('p-ia', activos.length ? 'ok' : 'aviso', activos.length ? `Lista (${activos.join(', ')})` : 'Sin claves');
    const sel = $('voz-proveedor');
    for (const op of sel.options) op.disabled = s.proveedores?.[op.value] === false;
    if (sel.selectedOptions[0]?.disabled) { const libre = [...sel.options].find(o => !o.disabled); if (libre) sel.value = libre.value; }
  } catch { chip('p-ia', 'mal', 'No disponible'); }
}

// ---------------------------------------------------------------- arranque
const selector = $('voz-proveedor');
for (const p of IA.PROVEEDORES) { const o = document.createElement('option'); o.value = p.id; o.textContent = p.nombre; selector.append(o); }
pintarModo(); limpiarOnda();
controlador.reiniciar();
chip('p-ia', 'inactivo', 'Comprobando…');
saludIA(); setInterval(saludIA, IA.SALUD_CADA_MS);
if ('speechSynthesis' in window) speechSynthesis.getVoices();      // precarga de voces
const prob = disponibilidadAudio();
if (prob) { $('voz-texto-panel').open = true; log(`Voz: ${prob} Puedes usar la entrada de texto de prueba.`, 'aviso'); }
