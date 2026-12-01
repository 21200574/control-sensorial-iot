import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../js/api-client.js';

// fetch simulado: registra método, ruta y cuerpo; responde según la ruta.
function simular(respuestas) {
  const llamadas = [];
  globalThis.fetch = async (url, op) => {
    const ruta = new URL(url).pathname;
    llamadas.push([op.method, ruta, op.body ? JSON.parse(op.body) : null]);
    const r = respuestas(ruta, llamadas.length);
    return { ok: r.status < 400, status: r.status, json: async () => r.json };
  };
  return llamadas;
}

const catalogo = api.mapearCatalogo([
  { id_comando: 1, nombre: 'AVANZAR', activo: 1 }, { id_comando: 9, nombre: 'DETENER', activo: 1 },
  { id_comando: 20, nombre: 'LUZ_ENCENDER', activo: 1 }, { id_comando: 21, nombre: 'LUZ_APAGAR', activo: 1 },
  { id_comando: 22, nombre: 'SILENCIO_ACTIVAR', activo: 1 }, { id_comando: 23, nombre: 'SILENCIO_DESACTIVAR', activo: 1 },
]);
api.setToken('prueba');

test('luz y silencio alternan con los comandos reales por POST /movimiento', async () => {
  const llamadas = simular(() => ({ status: 200, json: { mensaje: 'ok' } }));
  const enviar = api.crearEnvio(catalogo, { inicial: { luz: true, silencio: false } });
  await enviar('luz'); await enviar('luz'); await enviar('silencio');
  assert.deepEqual(llamadas.map(l => [l[0], l[1], l[2].id_comando]), [
    ['POST', '/movimiento', 21], ['POST', '/movimiento', 20], ['POST', '/movimiento', 22],
  ]);
});

test('demo usa GET /vehiculos/1/demos y POST /demos/{id}/ejecutar', async () => {
  const llamadas = simular(r => (r.endsWith('/demos') ? { status: 200, json: [{ id_demo: 7, nombre: 'Paseo' }] } : { status: 202, json: {} }));
  await api.crearEnvio(catalogo)('demo');
  assert.deepEqual(llamadas.map(l => [l[0], l[1]]), [['GET', '/vehiculos/1/demos'], ['POST', '/demos/7/ejecutar']]);
});

test('DETENER con DEMO en curso (409): cancela la demo y reintenta', async () => {
  const llamadas = simular((r, n) => (r === '/movimiento' && n === 1 ? { status: 409, json: { detail: 'Hay una DEMO en ejecución' } } : { status: 200, json: {} }));
  await api.crearEnvio(catalogo)('detener');
  assert.deepEqual(llamadas.map(l => l[1]), ['/movimiento', '/vehiculos/1/demos/cancelar', '/movimiento']);
});

test('un error HTTP no cambia el estado de la luz', async () => {
  simular(() => ({ status: 503, json: {} }));
  const enviar = api.crearEnvio(catalogo, { inicial: { luz: true, silencio: false } });
  await assert.rejects(enviar('luz'));
  const llamadas = simular(() => ({ status: 200, json: {} }));
  await enviar('luz');
  assert.equal(llamadas[0][2].id_comando, 21, 'sigue intentando APAGAR');
});
