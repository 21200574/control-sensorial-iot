# Integración futura en CONTROL (sin hacerlo todavía)
1. Copiar `orientation-engine.js`, `shake-engine.js`, `command-controller.js` y `sensor-manager.js` a `assets/js/sensores/` de CONTROL, con `ORIENTACION`, `SACUDIDA`, `CONTROL`, `FAMILIA` y `NOMBRES` de `config.js`.
2. Los motores son puros: reciben muestras, calibración y configuración y devuelven candidatos. No tocan DOM ni red.
3. El controlador solo necesita `enviar(clave) → Promise`: en CONTROL se conecta al envío existente (`POST /movimiento` y demos) sin duplicar contratos.
4. Fuente de control exclusiva: selector «Joystick | Gestos (5.1) | Sensores (5.2)». Al cambiar: `desarmar('cambio de fuente')` (STOP) y deshabilitar las otras fuentes.
5. CONTROL ya tiene su WebSocket compartido: no abrir otro.
6. Mantener la habilitación mantenida, el STOP por neutral/conflicto/pérdida de datos y el watchdog del ESP32 (ya detiene si cae el WebSocket).

## Voz con IA (5.3)
- `ia/audio-manager.js`, `ia/ai-client.js` y `ia/voice-controller.js` no dependen del DOM: se copian a CONTROL tal cual.
- El controlador de voz recibe `enviar(clave)` y `claveDe(codigo)`: en CONTROL se conectan a su envío REST y su catálogo, sin duplicar contratos.
- Fuente de control exclusiva: «Joystick | Gestos (5.1) | Sensores (5.2) | Voz (5.3)». Al cambiar se cancela la propuesta y se envía STOP (ya implementado aquí entre las páginas Sensorial y Voz).
- El servicio auxiliar de IA sigue separado de las 21 APIs; CONTROL solo necesita su URL.
