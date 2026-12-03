// Página «Control por voz (IA)»: micrófono → servicio de IA → propuesta → confirmación → REST → WSS.
// Reutiliza la sesión, el catálogo, el envío REST y el WebSocket de la página sensorial (compartido.js).
import { CONFIG, ACCION_CODIGO } from '../config.js';
import { bus, contexto } from '../compartido.js';
import { crearGrabadora, disponibilidadAudio } from './audio-manager.js';
import { crearClienteIA } from './ai-client.js';
import { crearControladorVoz, ESTADOS_VOZ, normalizarCodigo } from './voice-controller.js';
import { chip, log } from '../ui.js';

const $ = id => document.getElementById(id);
const IA = CONFIG.IA;
let modo = 'local';
let ultimaSolicitud = null;

// ---------------------------------------------------------------- catálogo real
const norm = s => normalizarCodigo(s);
function permitidos() {
  const ids = contexto.catalogo?.ids ?? {};
  return new Set(Object.values(ids).map(v => norm(v.nombre)).filter(c => c !== 'DEMO'));
}
function claveDe(codigo) {
  const ids = contexto.catalogo?.ids ?? {};
  // Entre varias claves con el mismo nombre se prefieren las de movimiento directo.
  const encontradas = Object.entries(ids).filter(([, v]) => norm(v.nombre) === codigo).map(([k]) => k);
  return encontradas[0] ?? null;
}
const idDe = clave => contexto.catalogo?.ids?.[clave]?.id_comando ?? null;

// ---------------------------------------------------------------- controlador
const controlador = crearControladorVoz({
  config: { permitidos, durMin: IA.DUR_MIN, durMax: IA.DUR_MAX, vigenciaMs: IA.VIGENCIA_MS },
  enviar: clave => (contexto.enviar ? contexto.enviar(clave) : Promise.reject(new Error('Sin sesión o catálogo'))),
  claveDe,
  onEstado: ({ estado, propuesta, activo }) => {
    const e = $('voz-estado'); e.dataset.estado = estado; e.textContent = estado;
    $('voz-confirmar').disabled = estado !== ESTADOS_VOZ.PROPUESTA;
    $('voz-grabar').disabled = ![ESTADOS_VOZ.DESARMADO, ESTADOS_VOZ.PROPUESTA].includes(estado);
    $('voz-finalizar').disabled = estado !== ESTADOS_VOZ.GRABANDO;
    $('voz-cancelar').disabled = ![ESTADOS_VOZ.GRABANDO, ESTADOS_VOZ.PROPUESTA, ESTADOS_VOZ.INTERPRETANDO].includes(estado);
    $('voz-texto-enviar').disabled = ![ESTADOS_VOZ.DESARMADO, ESTADOS_VOZ.PROPUESTA].includes(estado);
    $('voz-rearme').hidden = estado !== ESTADOS_VOZ.ERROR;
    $('voz-activo').textContent = activo ? (ACCION_CODIGO[contexto.catalogo?.ids?.[activo]?.nombre] ?? activo) : '—';
    document.body.dataset.voz = estado;
    mostrarPropuesta(propuesta);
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
        $('voz-rechazo').textContent = `Rechazada: ${ev.motivo}. No se envió ningún comando.`; $('voz-rechazo').hidden = false;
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
  $('voz-accion').textContent = ACCION_CODIGO[p.codigo] ?? p.codigo;
  $('voz-duracion').textContent = p.duracion_ms ? `${p.duracion_ms} ms` : 'una vez (sin pulso)';
}

// ---------------------------------------------------------------- IA
const cliente = crearClienteIA({ base: IA.BASE, ruta: IA.RUTA, rutaSalud: IA.SALUD, timeoutMs: IA.TIMEOUT_MS, token: () => contexto.token() });

async function interpretar(entrada) {
  if (!contexto.token()) { log('Inicia sesión para usar la IA.', 'aviso'); controlador.cancelar('sin sesión'); return; }
  if (!contexto.catalogo) { log('Aún no se carga el catálogo real.', 'aviso'); controlador.cancelar('sin catálogo'); return; }
  const g = controlador.interpretando();
  if (!g) return;
  $('voz-rechazo').hidden = true;
  $('voz-latencia').textContent = '…';
  const proveedor = $('voz-proveedor').value;
  try {
    const { propuesta, latenciaMs } = await cliente.interpretar({ ...entrada, proveedor });
    $('voz-latencia').textContent = `${latenciaMs} ms (${proveedor})`;
    log(`IA (${proveedor}, ${latenciaMs} ms): «${String(propuesta.transcripcion ?? '').slice(0, 120)}» → ${propuesta.valido ? propuesta.codigo : 'rechazada'}`);
    const p = controlador.recibir(propuesta, g);
    if (p) log(`Propuesta: ${p.codigo} (${ACCION_CODIGO[p.codigo] ?? ''}). Confirma para ejecutarla.`, 'ok');
  } catch (e) {
    $('voz-latencia').textContent = '—';
    const msg = { cuota: 'Cuota gratuita o límite agotado (429). No se activa ningún pago; espera o cambia de proveedor.', timeout: 'La IA tardó demasiado (timeout).', json: 'La IA devolvió un JSON inválido.', auth: 'La sesión no es válida para el servicio de IA.' }[e.tipo] ?? e.message;
    chip('p-ia', 'mal', e.tipo === 'cuota' ? 'Cuota agotada' : 'Error');
    controlador.fallar(`${msg}${e.message && !msg.includes(e.message) ? ` (${e.message})` : ''}`);
  }
}

// ---------------------------------------------------------------- micrófono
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
  $('voz-tiempo').textContent = `${(ms / 1000).toFixed(1)} / ${IA.MAX_MS / 1000} s`;
}
function limpiarOnda() { ctx.clearRect(0, 0, lienzo.width, lienzo.height); $('voz-tiempo').textContent = `0.0 / ${IA.MAX_MS / 1000} s`; }

const grabadora = crearGrabadora({ maxMs: IA.MAX_MS, onNivel: dibujarOnda, onAutoFin: r => { log('Se alcanzó el máximo de 8 s.', 'aviso'); terminarGrabacion(r); } });

function terminarGrabacion(r) {
  limpiarOnda();
  if (r.silencio || r.duracionMs < 300 || r.blob.size < 1000) {
    $('voz-transcripcion').textContent = '—';
    $('voz-rechazo').textContent = 'No se detectó voz (silencio o audio incompleto). No se consultó a la IA.'; $('voz-rechazo').hidden = false;
    controlador.cancelar('silencio o audio incompleto');
    return;
  }
  log(`Audio grabado: ${(r.duracionMs / 1000).toFixed(1)} s, ${(r.blob.size / 1024).toFixed(0)} KB, ${r.mime}. Se envía al proveedor de IA.`);
  interpretar({ audio: r });
}

$('voz-grabar').addEventListener('click', async () => {
  const problema = disponibilidadAudio();
  if (problema) { log(`Micrófono: ${problema} Usa la entrada de texto de prueba.`, 'aviso'); $('voz-texto-panel').open = true; return; }
  if (!controlador.grabar()) return;
  try { await grabadora.iniciar(); log('Grabando… habla con claridad (máximo 8 s).'); }
  catch (e) { controlador.cancelar('micrófono no disponible'); log(`Micrófono: ${e.message} Usa la entrada de texto de prueba.`, 'mal'); $('voz-texto-panel').open = true; }
});
$('voz-finalizar').addEventListener('click', async () => {
  try { terminarGrabacion(await grabadora.finalizar()); } catch (e) { log(e.message, 'aviso'); }
});
$('voz-cancelar').addEventListener('click', () => { grabadora.cancelar(); limpiarOnda(); controlador.cancelar('cancelado por el usuario'); });
$('voz-confirmar').addEventListener('click', () => {
  if (modo === 'real' && !condicionesReal()) { controlador.cancelar('envío real no disponible'); return log('El envío real no está disponible (sesión, WSS o API).', 'aviso'); }
  controlador.confirmar({ enviarReal: modo === 'real' });
});
$('voz-texto-form').addEventListener('submit', e => {
  e.preventDefault();
  const texto = $('voz-texto').value.trim();
  if (!texto) return;
  log(`Texto de prueba (sin micrófono): «${texto}»`);
  interpretar({ texto });
});

// ---------------------------------------------------------------- DETENER directo (sin IA)
function detenerYa() {
  grabadora.cancelar(); limpiarOnda();
  controlador.detener('botón DETENER (directo, sin IA)', { enviarReal: modo === 'real' && Boolean(contexto.enviar) });
}
$('voz-detener').addEventListener('click', detenerYa);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && contexto.pagina === 'ia') detenerYa(); });
$('voz-rearme').addEventListener('click', () => { controlador.reiniciar(); forzarLocal('rearme'); log('VOZ: rearmado manual. Estado DESARMADO.', 'aviso'); });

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
  grabadora.cancelar(); limpiarOnda();
  controlador.cancelar('cambio de modo');
  modo = nuevo; pintarModo();
  log(modo === 'real' ? 'Voz: ENVÍO REAL habilitado. Cada propuesta necesita tu confirmación. Hardware desconectado.' : 'Voz: modo local (simula).', 'aviso');
});

// ---------------------------------------------------------------- eventos compartidos
const enMovimientoReal = () => modo === 'real' && controlador.obtener().estado === ESTADOS_VOZ.CONFIRMADO;
bus.on('pagina', pagina => {
  if (pagina !== 'ia') { grabadora.cancelar(); limpiarOnda(); controlador.cancelar('cambio de página'); forzarLocal('cambio de página'); }
});
bus.on('ws-estado', e => {
  if (e !== 'en_linea') {
    if (enMovimientoReal() || controlador.obtener().estado === ESTADOS_VOZ.PROPUESTA && modo === 'real') controlador.fallar('WebSocket no disponible');
    forzarLocal('WSS no disponible');
  }
});
bus.on('sesion', usuario => { if (!usuario) { controlador.cancelar('sesión cerrada'); forzarLocal('sesión cerrada'); } else saludIA(); });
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
document.addEventListener('visibilitychange', () => { if (document.hidden) { grabadora.cancelar(); limpiarOnda(); controlador.cancelar('pantalla oculta'); } });
window.addEventListener('offline', () => { if (enMovimientoReal()) controlador.fallar('pérdida de red'); forzarLocal('sin red'); });

// ---------------------------------------------------------------- salud de la IA
async function saludIA() {
  try {
    const s = await cliente.salud();
    const activos = Object.entries(s.proveedores ?? {}).filter(([k, v]) => v && k !== 'reglas').map(([k]) => k);
    chip('p-ia', activos.length ? 'ok' : 'aviso', activos.length ? `Lista (${activos.join(', ')})` : 'Sin claves');
    for (const op of $('voz-proveedor').options) op.disabled = s.proveedores?.[op.value] === false;
  } catch { chip('p-ia', 'mal', 'No disponible'); }
}

// ---------------------------------------------------------------- arranque
const sel = $('voz-proveedor');
for (const p of IA.PROVEEDORES) { const o = document.createElement('option'); o.value = p.id; o.textContent = p.nombre; sel.append(o); }
pintarModo(); limpiarOnda();
controlador.reiniciar();
chip('p-ia', 'inactivo', 'Comprobando…');
saludIA(); setInterval(saludIA, IA.SALUD_CADA_MS);
const prob = disponibilidadAudio();
if (prob) { $('voz-texto-panel').open = true; log(`Voz: ${prob} Puedes usar la entrada de texto de prueba.`, 'aviso'); }
