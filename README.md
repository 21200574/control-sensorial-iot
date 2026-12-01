# Control Sensorial IoT

Control de la excavadora IoT con el **giroscopio y el acelerómetro del teléfono** (entregable de la práctica 5.2, electrónica sensorial para IoT). Interpreta inclinaciones, rotaciones y sacudidas con `DeviceOrientationEvent` y `DeviceMotionEvent`, y envía los comandos reales a la API existente en AWS (FastAPI + RDS MySQL), verificando cada orden por WebSocket. Aplicación independiente: **no modifica CONTROL, la 5.1, el backend ni la base de datos, y no conecta el vehículo físico.**

- Repositorio: _(pega aquí la URL de GitHub)_ · Publicación: _(pega aquí la URL de GitHub Pages)_

## Estructura
```
practica-5-2-sensores-iot/
├── index.html · .nojekyll · assets/favicon.svg
├── css/styles.css
├── js/
│   ├── app.js                orquestación: sensores → motores → controlador → REST/WSS → UI
│   ├── config.js             URL, umbrales, mapeo a comandos reales (sin secretos)
│   ├── sensor-manager.js     permisos (requestPermission), listeners, marcas de tiempo, datos atrasados
│   ├── orientation-engine.js PURO: calibración neutral, alpha circular, filtro, zona muerta, histéresis
│   ├── shake-engine.js       PURO: eje vertical del mundo, gravedad estimada, impulso + frenado, bloqueo
│   ├── command-controller.js estados, habilitación mantenida, estabilidad, arbitraje, STOP, pulso
│   ├── api-client.js         Fetch/REST centralizado (timeout, errores, catálogo, luz/silencio/demo)
│   ├── ws-client.js          WSS con reconexión de espera creciente y límite
│   └── ui.js                 único módulo que toca el DOM (textContent)
├── tests/                    41 pruebas con muestras sintéticas (node --test)
└── docs/                     CONTRATOS · GESTOS · PRUEBAS · SEGURIDAD · INTEGRACION_CONTROL
```
SOLID: cada módulo tiene una responsabilidad (SRP); los motores reciben la configuración y los umbrales sin cambiar su código (OCP); el controlador depende de un `enviar()` inyectado, no del cliente REST (DIP).

## Dependencias
| Recurso | Versión |
|---|---|
| Bootstrap (CSS) | 5.3.3 por CDN |
| Fuente Chakra Petch | Google Fonts |
| Node (solo pruebas) | 18+ sin paquetes npm |

No hay librerías de JavaScript: los sensores son APIs nativas del navegador.

## Compatibilidad (llenar con tu teléfono)
| | Android (Chrome) | iOS (Safari 13+) |
|---|---|---|
| Permiso | no pide | pide permiso al pulsar «Activar sensores» (requestPermission) |
| `acceleration` sin gravedad | normalmente disponible | disponible; si llega null se estima y valida la gravedad |
| Bloqueo vertical | se intenta `screen.orientation.lock`; si no, en horizontal los datos se invalidan | ídem |
Teléfono usado: _______ · Navegador: _______ · Permisos: _______

## Ejecutar
- **Interfaz en la computadora**: Live Server o `python -m http.server 8080` y abre `http://localhost:8080`. Sin sensores, abre «Simulador de escritorio» (solo modo local, claramente identificado).
- **Sensores reales**: abre la URL **HTTPS de GitHub Pages en el teléfono** (los sensores no funcionan en `http://`).
- **Pruebas**: `npm test` (41 pruebas).

## Uso
1. **Iniciar sesión** (administrador o cliente). Se carga el catálogo real y se conecta el WSS.
2. **Activar sensores** (en iOS acepta el permiso).
3. Sostén el teléfono en vertical, cómodo, y pulsa **Calibrar** sin moverlo.
4. Prueba en **Simulación local**. Mantén presionado **Mantener para mover** y mueve el teléfono.
5. Cambia a **Envío real** para mandar los comandos. **DETENER** (o `Esc`) tiene prioridad siempre.

## Movimientos (detalle en `docs/GESTOS.md`)
Inclinar delante/atrás = avanzar/retroceder · inclinar a los lados = girar orugas · girar el teléfono como volante acostado = girar cabina · subir/bajar el teléfono de golpe = subir/bajar pala (1 s) · neutral = detener. Alternativa sencilla: botones de mantener presionado para cabina y pala. Botones táctiles: luz, silencio y demo.

## Publicar en GitHub Pages
1. Sube el proyecto a un repositorio nuevo (ver comandos en el chat o abajo).
2. GitHub → **Settings → Pages** → *Deploy from a branch* → rama `main`, carpeta `/ (root)` → **Save**.
3. Espera la URL `https://<usuario>.github.io/<repositorio>/` y ábrela en el teléfono.
4. El origen `https://21200574.github.io` ya está autorizado en `CORS_ORIGINS` del backend.

## Seguridad y límites
Ver `docs/SEGURIDAD.md`. Un evento WSS indica que la API registró y difundió la orden: **no** confirma ejecución física. El pulso de 500 ms es simulado; el watchdog y la temporización deberán estar en el dispositivo.

## Integración futura con CONTROL
Ver `docs/INTEGRACION_CONTROL.md`.

## Qué se verificó y qué falta
- Verificado aquí: 41 pruebas automáticas y un recorrido en navegador con el simulador (avanzar, neutral, cabina, orugas, conflicto, sacudida con pulso y DETENER, soltar la habilitación) sin errores de JavaScript; interfaz revisada en escritorio y móvil.
- **Pendiente de verificar por ti** con el teléfono real: signos de los ejes, sensibilidad de las sacudidas, permisos, REST/WSS contra AWS con Postman y la publicación en GitHub Pages.
