# Movimientos del teléfono, comandos y umbrales

Posición de uso: teléfono en **vertical** (retrato), sostenido con comodidad. Se calibra esa postura como neutral.
Todas las medidas son **relativas a la neutral**. En horizontal los datos se invalidan (se detiene).

| Movimiento del teléfono | Sensor / cálculo | Umbral inicial | Comando real |
|---|---|---|---|
| Inclinar hacia delante | beta relativo (disminuye) | 10° (salida 6°) | `AVANZAR` |
| Inclinar hacia atrás | beta relativo (aumenta) | 10° | `RETROCEDER` |
| Inclinar a la izquierda | gamma relativo (disminuye) | 10° | `GIRAR_IZQUIERDA` (Girar brazo izquierda) |
| Inclinar a la derecha | gamma relativo (aumenta) | 10° | `GIRAR_DERECHA` (Girar brazo derecha) |
| Girar el teléfono a la izquierda (como un volante acostado) | alpha relativo, diferencia circular −180…180 | 10° (salida 6°) | `CERRAR_PALA` (Girar izquierda) |
| Girar el teléfono a la derecha | alpha relativo | 10° | `ABRIR_PALA` (Girar derecha) |
| Subir el teléfono de golpe | aceleración lineal proyectada al eje vertical del mundo | 4 m/s², frenado 2.5 m/s² en 80–400 ms | `SUBIR_BRAZO` (pala ↑) durante 1 s + `DETENER` |
| Bajar el teléfono de golpe | ídem, sentido contrario | ídem | `BAJAR_BRAZO` (pala ↓) durante 1 s + `DETENER` |
| Volver a neutral | todos los ejes dentro de la zona muerta | estable 250 ms | `DETENER` |
| Dos ejes a la vez | conflicto | — | `DETENER` |
| Datos null, atrasados (>500 ms) o pantalla girada | — | 200 ms | desarme + `DETENER` |

Alternativa sencilla (botones de mantener presionado): **↺ Cabina**, **Cabina ↻**, **Pala ↑** y **Pala ↓** mueven mientras se presionan y envían `DETENER` al soltar; no dependen de los sensores.

Valores ajustados respecto a los sugeridos por la práctica para hacerlo más fácil: zona de cabina 15° → 10°, umbral de sacudida 5 → 4 m/s², ventana 100–300 → 80–400 ms y pulso 500 ms → 1 s. Todos se cambian en «Ajustes de sensibilidad».

Botones táctiles (mecanismos restantes): **Luz** (alterna `LUZ_APAGAR`/`LUZ_ENCENDER`), **Silencio** (alterna `SILENCIO_ACTIVAR`/`SILENCIO_DESACTIVAR`) y **Demo** (`POST /demos/{id}/ejecutar`).

## Cálculos
- **alpha relativo**: `normalizar(alpha − alphaNeutral)` a (−180°, 180°]; de 359° a 1° son +2°. La neutral de alpha se promedia con vectores unitarios.
- **Filtro**: suavizado exponencial (k = 0.25) sobre la orientación relativa; para alpha se filtra la diferencia circular.
- **Histéresis**: el movimiento activo se conserva hasta bajar 4° del umbral.
- **Eje vertical del mundo**: con R = Rz(α)·Rx(β)·Ry(γ) (W3C), `vertical = −cosβ·senγ·ax + senβ·ay + cosβ·cosγ·az`.
- **Sin `acceleration`** (null en algunos navegadores): se resta la gravedad calculada con la orientación a `accelerationIncludingGravity`. Se **valida** al calibrar con el teléfono quieto (error ≤ 1.5 m/s²; también detecta el signo invertido de algunos iOS). Si no es fiable, las sacudidas se **desactivan**.
- **Sacudida**: primera fase > 4 m/s² y frenado contrario > 2.5 m/s² entre 80 y 400 ms; bloqueo de 800 ms (el frenado no cuenta como otra orden). Mientras se reconoce, la orientación queda suspendida; después se exige neutral.
- Los signos se validan con el teléfono real; si alguno sale al revés, se invierte en «Ajustes de sensibilidad».

No se promete un ángulo físico exacto: el ángulo de la cabina no coincide con el del teléfono; el teléfono solo elige la dirección.
