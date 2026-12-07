// Cliente WebSocket (WSS): open/message/error/close, reconexión con espera creciente y límite.
// El navegador no puede enviar encabezados: el token viaja como subprotocolo «auth.<base64url>».
import { CONFIG } from './config.js?v=20';

const b64url = s => btoa(String.fromCharCode(...new TextEncoder().encode(s)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function crearWs({ onEstado, onEvento, onFalla = () => {}, maxIntentos = 6 }) {
  let ws = null, token = '', intentos = 0, timer = null, detenido = true, gen = 0, abrio = false;

  const limpiar = () => {
    if (!ws) return;
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    try { ws.close(); } catch { /* ya cerrado */ }
    ws = null;
  };

  function conectar() {
    clearTimeout(timer);
    if (!token || detenido) return onEstado('desconectado');
    onEstado(intentos ? 'reconectando' : 'conectando');
    const mia = ++gen; abrio = false;
    try { ws = new WebSocket(`${CONFIG.WS_BASE}/ws/vehiculos/${CONFIG.VEHICLE_ID}`, ['iot.v1', 'auth.' + b64url(token)]); }
    catch { return reintentar(); }
    ws.onopen = () => { if (mia !== gen) return; intentos = 0; abrio = true; onEstado('en_linea'); };
    ws.onmessage = e => {
      if (mia !== gen) return;
      let m; try { m = JSON.parse(e.data); } catch { return; }                // JSON inválido: se descarta
      if (m && typeof m.tipo === 'string') onEvento(m);
    };
    ws.onerror = () => { /* el detalle llega en onclose */ };
    ws.onclose = ev => {
      if (mia !== gen) return;
      ws = null;
      if (abrio) onFalla('El WebSocket se cerró');          // una conexión que estaba abierta se perdió
      if (detenido) return onEstado('desconectado');
      if (ev.code === 1008) { detenido = true; return onEstado('rechazado'); }
      reintentar();
    };
  }

  function reintentar() {
    intentos++;
    if (intentos > maxIntentos) { detenido = true; return onEstado('desconectado'); }
    onEstado('reconectando');
    timer = setTimeout(conectar, Math.min(1000 * 2 ** intentos, 15000));
  }

  return {
    iniciar(t) { token = t; detenido = false; intentos = 0; limpiar(); conectar(); },
    detener() { detenido = true; clearTimeout(timer); gen++; limpiar(); onEstado('desconectado'); },
  };
}

// Extrae del evento solo lo que el contrato real trae (no se inventan campos).
export function resumirEvento(m) {
  return {
    tipo: m.tipo,
    id_vehiculo: m.id_vehiculo ?? null,
    id_comando: m.id_comando ?? null,
    fecha_hora: m.fecha_hora ?? null,
  };
}
