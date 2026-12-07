# Control Sensorial IoT · Sensorial y Voz con IA

Control de la excavadora IoT con dos páginas, como Control IoT: **Sensorial** (giroscopio y acelerómetro, práctica 5.2) y **Voz · IA** (órdenes de voz en lenguaje natural interpretadas con Gemini o Groq, práctica 5.3). Se cambia de página con las pestañas de arriba; al cambiar, la página que se deja se detiene (STOP) y vuelve a modo local. Interpreta inclinaciones, rotaciones y sacudidas con `DeviceOrientationEvent` y `DeviceMotionEvent`, y envía los comandos reales a la API existente en AWS (FastAPI + RDS MySQL), verificando cada orden por WebSocket. Aplicación independiente: **no modifica CONTROL, la 5.1, el backend ni la base de datos, y no conecta el vehículo físico.**

- Repositorio: _(pega aquí la URL de GitHub)_ · Publicación: _(pega aquí la URL de GitHub Pages)_

## Estructura
```
practica-5-2-sensores-iot/
├── index.html · .nojekyll · README.md · package.json
├── assets/
│   ├── favicon.svg · css/styles.css
│   ├── js/
│   │   ├── app.js · nav.js · compartido.js   páginas, sesión, catálogo y WSS compartidos
│   │   ├── config.js · api-client.js · ws-client.js · ui.js
│   │   ├── sensor-manager.js · orientation-engine.js · shake-engine.js · command-controller.js   (Sensorial)
│   │   └── ia/
│   │       ├── audio-manager.js      micrófono, MediaRecorder, onda, máx. 8 s, libera pistas
│   │       ├── ai-client.js          POST /voice/interpret (FormData), errores 429/timeout/JSON
│   │       ├── voice-controller.js   PURO: estados, validación de la propuesta, confirmación, pulso, STOP
│   │       └── voz-app.js            página de voz (DOM)
│   ├── tests/                (node --test) sensorial + voz
│   └── docs/
└── backend/                  servicio auxiliar FastAPI de IA (no se publica en Pages; va en el EC2)
    ├── main.py · providers.py · schemas.py · requirements.txt · .env.example · README.md
    └── tests/                (pytest) 55 pruebas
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
- **Pruebas**: `npm test` (57 pruebas de JavaScript) y `python -m pytest -q backend/tests` (55 pruebas del servicio de IA).

## Uso
1. **Iniciar sesión** (administrador o cliente). Se carga el catálogo real y se conecta el WSS.
2. **Activar sensores** (en iOS acepta el permiso).
3. Sostén el teléfono en vertical, cómodo, y pulsa **Calibrar** sin moverlo.
4. Prueba en **Simulación local**. Mantén presionado **Mantener para mover** y mueve el teléfono.
5. Cambia a **Envío real** para mandar los comandos. **DETENER** (o `Esc`) tiene prioridad siempre.

## Movimientos (detalle en `assets/docs/GESTOS.md`)
Inclinar delante/atrás = avanzar/retroceder · inclinar a los lados = girar orugas · girar el teléfono como volante acostado = girar cabina · subir/bajar el teléfono de golpe = subir/bajar pala (1 s) · neutral = detener. Alternativa sencilla: botones de mantener presionado para cabina y pala. Botones táctiles: luz, silencio y demo.

## Publicar en GitHub Pages
1. Sube el proyecto a un repositorio nuevo (ver comandos en el chat o abajo).
2. GitHub → **Settings → Pages** → *Deploy from a branch* → rama `main`, carpeta `/ (root)` → **Save**.
3. Espera la URL `https://<usuario>.github.io/<repositorio>/` y ábrela en el teléfono.
4. El origen `https://21200574.github.io` ya está autorizado en `CORS_ORIGINS` del backend.

## Seguridad y límites
Ver `assets/docs/SEGURIDAD.md`. Un evento WSS indica que la API registró y difundió la orden: **no** confirma ejecución física. El pulso de 1 s es simulado; el watchdog y la temporización deberán estar en el dispositivo.

## Página Voz · IA (práctica 5.3)
1. Inicia sesión (la sesión es la misma para las dos páginas) y abre la pestaña **Voz · IA**.
2. Elige el proveedor y pulsa **Activar escucha** una sola vez (modo conversación, como un asistente de voz). La app mide el ruido del lugar, detecta sola cuándo empiezas y terminas de hablar (máx. 8 s por frase) y envía cada frase.
3. La app responde en voz alta «¿Avanzar? Di sí o no». Di **«sí»** para ejecutar o **«no»** para cancelar (también hay botón **Confirmar**). Una frase distinta se toma como orden nueva. «Detente» se ejecuta al instante, sin preguntar.
4. En simulación local no se envía nada; con **Envío real** se manda `POST /movimiento`, el movimiento dura 0.5–1 s y luego se envía DETENER.
5. **DETENER** (o Esc) es directo, sin IA. Se rechazan sin mover nada: negaciones, órdenes múltiples, ambigüedad, conversación, silencio y códigos inventados.
6. «Modo manual» conserva los botones **Grabar / Finalizar**; sin micrófono o con el permiso negado, usa la **entrada de texto de prueba** (identificada).
Estados: DESARMADO · GRABANDO · INTERPRETANDO · PROPUESTA · CONFIRMADO · ERROR. Tu voz se envía al proveedor externo elegido y no se guarda. Tabla de frases: `assets/docs/VOZ.md`. Servicio de IA: `backend/README.md`.

## Integración futura con CONTROL
Ver `assets/docs/INTEGRACION_CONTROL.md`.

## Qué se verificó y qué falta
- Verificado aquí: 41 pruebas automáticas y un recorrido en navegador con el simulador (avanzar, neutral, cabina, orugas, conflicto, sacudida con pulso y DETENER, soltar la habilitación) sin errores de JavaScript; interfaz revisada en escritorio y móvil.
- **Pendiente de verificar por ti** con el teléfono real: signos de los ejes, sensibilidad de las sacudidas, permisos, REST/WSS contra AWS con Postman y la publicación en GitHub Pages.
