// Gemelo digital 3D (práctica 5.4) compartido por las páginas Sensorial y Voz · IA.
// Modo local (simulación): el modelo repite cada comando simulado. Envío real: el modelo se mueve
// solo con los eventos WSS válidos de la unidad (pose estimada, sin sensores en la excavadora).
import { bus, contexto } from './compartido.js?v=18';
import { CONFIG } from './config.js?v=18';

// Clave de la app → nombre del comando en la base de datos.
const NOMBRE = {
  adelante: 'AVANZAR', atras: 'RETROCEDER', izquierda: 'GIRAR_IZQUIERDA', derecha: 'GIRAR_DERECHA',
  cabina_izquierda: 'CERRAR_PALA', cabina_derecha: 'ABRIR_PALA', pala_subir: 'SUBIR_BRAZO', pala_bajar: 'BAJAR_BRAZO',
  detener: 'DETENER',
};
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase().replace(/[\s-]+/g, '_');
let g = null;

function nombrePorId(id) {
  const par = Object.entries(contexto.catalogo?.ids ?? {}).find(([, v]) => v.id_comando === id);
  return par ? NOMBRE[par[0]] ?? norm(par[1].nombre) : null;
}

export const gemelo = {
  // Comando simulado (modo local) de cualquier página.
  local(clave, origen) {
    if (!g) return;
    if (clave === 'luz_on' || clave === 'luz_off') return g.luz(clave === 'luz_on');
    const n = NOMBRE[clave];
    if (n) g.local(n, origen, 0);
  },
  // true = envío real habilitado (el modelo sigue los eventos WSS); false = simulación.
  real(activo) {
    if (!g) return;
    const e = g.estado();
    if (activo && !(e.modo === 'REAL' && e.armado)) g.armarReal();
    if (!activo && e.modo === 'REAL') g.usarDemo();
  },
  falla(motivo) { if (g && g.estado().modo === 'REAL') g.falla(motivo); },
};

bus.on('ws-evento', m => {
  if (!g) return;
  g.evento(m);
  if (m?.tipo === 'movimiento_manual' && g.estado().modo === 'REAL') {
    const n = nombrePorId(m.id_comando);
    if (n === 'LUZ_ENCENDER' || n === 'LUZ_APAGAR') g.luz(n === 'LUZ_ENCENDER');
  }
});
bus.on('ws-estado', e => { if (e !== 'en_linea') gemelo.falla('WSS no disponible'); });
bus.on('pagina', () => g?.usarDemo('cambio de página'));
bus.on('sesion', u => { if (!u) g?.usarDemo('sesión cerrada'); });

export async function montar(contenedor) {
  const { montarGemelo } = await import('./twin/mini-gemelo.js?v=18');
  g = await montarGemelo({ contenedor, idVehiculo: () => CONFIG.VEHICLE_ID, nombrePorId });
  return g;
}
