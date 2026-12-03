# Lista de seguridad
- [x] Inicia DESARMADO y en simulación local. El envío real exige elegirlo (sensores reales, sesión, WSS en línea, API y DETENER en el catálogo).
- [x] Habilitación mantenida: solo se mueve mientras se presiona «Mantener para mover». Al soltar: STOP.
- [x] Neutral obligatoria antes de armar y después de cada sacudida o STOP de seguridad.
- [x] STOP por: botón, Esc, neutral, conflicto, datos null/atrasados, pantalla girada u oculta, cambio de modo, error HTTP/WSS, pérdida de red.
- [x] Sin ráfagas: se envía por transición estable (250 ms), nunca por muestra de sensor.
- [x] Respuestas tardías ignoradas; sin reenvío tras reconectar; rearme manual tras error.
- [x] HTTPS y WSS; sin secretos en el código; el token vive solo en memoria.
- [x] Las lecturas de los sensores se procesan en el teléfono; solo se envían comandos.
- [x] Mensajes remotos con `textContent`; identificadores tomados del catálogo real.
- [x] El simulador de escritorio solo funciona en modo local y está identificado.
- [ ] El watchdog y la temporización de motores deben garantizarse en el dispositivo (el pulso de 1 s aquí es simulado): **no se promete detención física**.

## Voz con IA (5.3)
- [x] La IA solo propone; cada propuesta vigente (20 s) exige confirmación explícita; una orden por confirmación.
- [x] Validación doble (Pydantic estricto en el servidor y otra en el navegador): tipo, catálogo real, rango 500–1000 ms.
- [x] DETENER directo sin IA; pulso limitado con DETENER automático; un movimiento a la vez.
- [x] Claves de IA solo en `.env` del EC2; `.env` en `.gitignore`; `.env.example` sin valores.
- [x] Servicio auxiliar autenticado (token validado con `GET /auth/yo`), CORS por lista, 8 peticiones/min por usuario, 2 MB, 8 s, MIME permitido, timeout.
- [x] El audio no se guarda; se avisa que la voz se envía al proveedor externo.
- [x] Cambio de página, modo o pantalla oculta cancela grabaciones y propuestas.
