// Configuración de Control Sensorial IoT. SIN secretos: el token vive solo en memoria.
export const CONFIG = {
  API_BASE: 'https://iot.leonardoalvarezperez.com',
  WS_BASE: 'wss://iot.leonardoalvarezperez.com',
  VEHICLE_ID: 1,
  HEALTH_PATH: '/',              // GET /          -> API disponible
  DB_HEALTH_PATH: '/salud/bd',   // GET /salud/bd  -> SELECT 1 en RDS (si no existe: «Sin verificar»)
  HEALTH_EVERY_MS: 15000,
  TIMEOUT_MS: 8000,

  SENSORES: {
    maxEdadMs: 500,          // una muestra más vieja que esto se considera atrasada (datos inválidos)
    filtro: 0.25,            // suavizado exponencial de la orientación (0 = nada, 1 = sin filtro)
    muestrasCalibracion: 25, // muestras promediadas para la posición neutral
    maxRuidoCalibracion: 3,  // grados: si el teléfono se mueve más que esto al calibrar, se repite
  },

  // Orientación relativa a la neutral (valores iniciales de la práctica, ajustables en la interfaz).
  ORIENTACION: {
    zonaOrugas: 10,          // grados de beta/gamma para avanzar, retroceder o girar orugas
    zonaCabina: 10,          // grados de alpha para girar la cabina (la práctica sugiere 15; se bajó para que sea más fácil)
    histeresis: 4,           // grados que se restan al umbral para conservar el movimiento activo
    signoBeta: 1,            // 1 = inclinar hacia delante (beta disminuye) es AVANZAR; -1 lo invierte
    signoGamma: 1,           // 1 = inclinar a la derecha (gamma aumenta) es girar a la derecha
    signoAlpha: 1,           // 1 = rotar a la izquierda (alpha aumenta) es cabina a la izquierda
  },

  // Sacudida vertical (eje vertical del mundo).
  SACUDIDA: {
    umbral: 4,               // m/s² de la primera fase (la práctica sugiere 5; más bajo = sacudida más suave)
    umbralFrenado: 2.5,      // m/s² en sentido contrario para confirmar el frenado
    ventanaMinMs: 80,        // el frenado debe llegar entre 80…
    ventanaMaxMs: 400,       // …y 400 ms después del inicio (ventana más amplia que 100–300)
    bloqueoMs: 800,          // después de una sacudida no se reconoce otra
    pulsoMs: 1000,           // pulso: la pala se mueve 1 s y luego DETENER
    filtro: 0.5,             // suavizado de la aceleración vertical
    maxErrorGravedad: 1.5,   // m/s²: validación de la gravedad estimada (si falla, sacudidas desactivadas)
  },

  CONTROL: {
    estableMs: 250,          // un candidato debe mantenerse este tiempo para enviarse
    perdidaMs: 200,          // datos inválidos este tiempo = DETENER
    maxEsperaHttpMs: 6000,
  },

  // Candidato -> clave de acción (ver NOMBRES). Cada clave se resuelve con el catálogo real.
  // Familias: al cambiar de familia se envía DETENER antes (un solo movimiento activo).
  FAMILIA: {
    adelante: 'orugas', atras: 'orugas', izquierda: 'orugas', derecha: 'orugas',
    cabina_izquierda: 'cabina', cabina_derecha: 'cabina',
    pala_subir: 'pala', pala_bajar: 'pala',
    luz: 'accion', silencio: 'accion', demo: 'accion',
  },
  UNA_VEZ: ['luz', 'silencio', 'demo'],
  INICIAL: { luz: true, silencio: false },   // igual que CONTROL: luz encendida, sonido activo
};

// Clave de acción -> nombres aceptados del catálogo real (sin acentos, minúsculas, «_» = espacio).
// El catálogo no tiene comandos llamados «cabina» ni «pala arriba/abajo». En esta excavadora el firmware
// del ESP32 ejecuta: CERRAR_PALA -> gira la cabina a la izquierda, ABRIR_PALA -> a la derecha,
// SUBIR_BRAZO -> sube (abre) la pala, BAJAR_BRAZO -> baja (cierra) la pala. Cámbialo aquí si tu
// vehículo usa otro mapeo; no se inventan códigos: los id_comando se leen de la API.
export const NOMBRES = {
  adelante: ['avanzar', 'adelante'],
  atras: ['retroceder', 'atras'],
  izquierda: ['girar izquierda', 'giro izquierda', 'izquierda'],
  derecha: ['girar derecha', 'giro derecha', 'derecha'],
  cabina_izquierda: ['cerrar pala'],
  cabina_derecha: ['abrir pala'],
  pala_subir: ['subir brazo'],
  pala_bajar: ['bajar brazo'],
  luz_on: ['luz encender', 'encender luz'],
  luz_off: ['luz apagar', 'apagar luz'],
  silencio_on: ['silencio activar', 'activar silencio'],
  silencio_off: ['silencio desactivar', 'desactivar silencio'],
  detener: ['detener'],
};

export const ETIQUETA = {
  adelante: 'AVANZAR', atras: 'RETROCEDER', izquierda: 'GIRAR_IZQUIERDA', derecha: 'GIRAR_DERECHA',
  cabina_izquierda: 'CERRAR_PALA (cabina ←)', cabina_derecha: 'ABRIR_PALA (cabina →)',
  pala_subir: 'SUBIR_BRAZO (pala ↑)', pala_bajar: 'BAJAR_BRAZO (pala ↓)',
  luz_on: 'LUZ_ENCENDER', luz_off: 'LUZ_APAGAR', silencio_on: 'SILENCIO_ACTIVAR', silencio_off: 'SILENCIO_DESACTIVAR',
  luz: 'LUZ (alternar)', silencio: 'SILENCIO (alternar)', demo: 'DEMO',
  detener: 'DETENER',
};

// Texto del gesto para la interfaz
export const GESTO_TEXTO = {
  adelante: 'Inclinar hacia delante', atras: 'Inclinar hacia atrás',
  izquierda: 'Inclinar a la izquierda', derecha: 'Inclinar a la derecha',
  cabina_izquierda: 'Rotar a la izquierda', cabina_derecha: 'Rotar a la derecha',
  pala_subir: 'Sacudir hacia arriba', pala_bajar: 'Sacudir hacia abajo',
};
