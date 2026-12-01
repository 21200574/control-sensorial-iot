# Integración futura en CONTROL (sin hacerlo todavía)
1. Copiar `orientation-engine.js`, `shake-engine.js`, `command-controller.js` y `sensor-manager.js` a `assets/js/sensores/` de CONTROL, con `ORIENTACION`, `SACUDIDA`, `CONTROL`, `FAMILIA` y `NOMBRES` de `config.js`.
2. Los motores son puros: reciben muestras, calibración y configuración y devuelven candidatos. No tocan DOM ni red.
3. El controlador solo necesita `enviar(clave) → Promise`: en CONTROL se conecta al envío existente (`POST /movimiento` y demos) sin duplicar contratos.
4. Fuente de control exclusiva: selector «Joystick | Gestos (5.1) | Sensores (5.2)». Al cambiar: `desarmar('cambio de fuente')` (STOP) y deshabilitar las otras fuentes.
5. CONTROL ya tiene su WebSocket compartido: no abrir otro.
6. Mantener la habilitación mantenida, el STOP por neutral/conflicto/pérdida de datos y el watchdog del ESP32 (ya detiene si cae el WebSocket).
