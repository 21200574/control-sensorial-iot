# Pruebas

## Automáticas (`npm test`)
41 pruebas con muestras sintéticas y reloj simulado: neutral, zona muerta, límites, histéresis, ruido, cruce 359°/0°, pantalla girada, conflicto, valores null, datos atrasados, sacudida y frenado (incluye que el frenado no cuente dos veces), sacudidas cotidianas bajo el umbral, gravedad estimada con signo invertido, pulso de 1 s, botones mantenidos, desarme al soltar, error HTTP sin reenvío y respuestas tardías.

## Funcionales (con el teléfono real; registra lo observado)
Teléfono: ______________ · Navegador: ______________ · Permisos: ______________ · Hardware **desconectado**.

| ID | Prueba | Esperado | Observado | Resultado |
|---|---|---|---|---|
| A1 | Modo local: seis lecturas | alpha, beta, gamma y aceleración X/Y/Z cambian al mover el teléfono | | |
| A2 | Calibración neutral | «Neutral: …» en el registro; el nivel y la brújula quedan centrados | | |
| B1 | Inclinar delante / atrás | `AVANZAR` / `RETROCEDER`, HTTP aceptado y `movimiento_manual` en Postman | | |
| B2 | Inclinar izquierda / derecha | `GIRAR_IZQUIERDA` / `GIRAR_DERECHA` | | |
| B3 | Rotar izquierda / derecha | `CERRAR_PALA` / `ABRIR_PALA` (cabina) | | |
| B4 | Sacudir arriba / abajo | `SUBIR_BRAZO` / `BAJAR_BRAZO` y `DETENER` 1 s después | | |
| B4b | Botones ↺ Cabina, Cabina ↻, Pala ↑, Pala ↓ | el comando al presionar y `DETENER` al soltar | | |
| B5 | Botones Luz, Silencio, Demo | comandos de luz/silencio; eventos `demo_*` | | |
| C1 | Cruce 359°/0° al rotar | sin saltos ni órdenes falsas | | |
| C2 | Cambiar de dirección | `DETENER` antes al cambiar orugas ↔ cabina | | |
| C3 | Soltar «Mantener para mover» | `DETENER` y estado DESARMADO | | |
| C4 | Movimientos cotidianos | caminar o acomodar el teléfono no envía comandos | | |
| C5 | Ráfagas | inclinación sostenida = 1 solicitud (DevTools → Network) | | |
| D1 | Desconexión WSS | ERROR, sin reenvío, rearme manual | | |
| D2 | Error HTTP (token vencido) | ERROR, sin reenvío | | |
| D3 | Pérdida de red | ERROR; no se afirma STOP remoto | | |
| E1 | Interfaz móvil y escritorio | usable; DETENER fijo abajo en móvil | | |
| E2 | Permiso denegado / sin sensores | mensaje claro; simulador disponible | | |
| E3 | GitHub Pages HTTPS | sin mixed content; sensores y API funcionan | | |
