// Captura de audio: getUserMedia + MediaRecorder. Sin DOM: entrega niveles para dibujar la onda.
// Máximo 8 s; al terminar o cancelar se liberan las pistas del micrófono.
const TIPOS = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/aac'];

export function mimeCompatible() {
  if (typeof MediaRecorder === 'undefined') return '';
  return TIPOS.find(t => MediaRecorder.isTypeSupported?.(t)) ?? '';
}

export function disponibilidadAudio() {
  if (!window.isSecureContext) return 'El micrófono exige HTTPS (o localhost).';
  if (!navigator.mediaDevices?.getUserMedia) return 'Este navegador no permite usar el micrófono.';
  if (typeof MediaRecorder === 'undefined') return 'Este navegador no tiene MediaRecorder.';
  if (!mimeCompatible()) return 'Este navegador no graba en un formato compatible.';
  return '';
}

export function crearGrabadora({ maxMs = 8000, onNivel = () => {}, onAutoFin = () => {} } = {}) {
  let stream = null, rec = null, ctx = null, analizador = null, raf = 0, timer = 0;
  let chunks = [], inicio = 0, mime = '', picoRms = 0, resolver = null;

  function liberar() {
    cancelAnimationFrame(raf); clearTimeout(timer);
    stream?.getTracks().forEach(t => t.stop());
    ctx?.close().catch(() => {});
    stream = null; ctx = null; analizador = null; rec = null;
  }

  function medir() {
    if (!analizador) return;
    const datos = new Uint8Array(analizador.fftSize);
    analizador.getByteTimeDomainData(datos);
    let suma = 0;
    for (const v of datos) { const x = (v - 128) / 128; suma += x * x; }
    const rms = Math.sqrt(suma / datos.length);
    picoRms = Math.max(picoRms, rms);
    onNivel(datos, rms, performance.now() - inicio);
    raf = requestAnimationFrame(medir);
  }

  async function iniciar() {
    if (rec) throw new Error('Ya se está grabando.');
    mime = mimeCompatible();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    } catch (e) {
      throw new Error(e.name === 'NotAllowedError' ? 'Permiso de micrófono denegado.' : e.name === 'NotFoundError' ? 'No se encontró un micrófono.' : `No se pudo abrir el micrófono (${e.name}).`);
    }
    chunks = []; picoRms = 0;
    rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 });
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      const duracionMs = Math.round(performance.now() - inicio);
      const blob = new Blob(chunks, { type: mime.split(';')[0] });
      const r = { blob, mime: mime.split(';')[0], duracionMs: Math.min(duracionMs, maxMs), silencio: picoRms < 0.02 };
      liberar();
      const fin = resolver; resolver = null;
      if (fin) fin(r); else onAutoFin(r);
    };
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      analizador = ctx.createAnalyser(); analizador.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analizador);
    } catch { /* sin onda: la grabación sigue funcionando */ }
    rec.start(250);
    inicio = performance.now();
    timer = setTimeout(() => { if (rec?.state === 'recording') rec.stop(); }, maxMs);   // tope de 8 s
    medir();
  }

  function finalizar() {
    if (!rec || rec.state !== 'recording') return Promise.reject(new Error('No hay grabación en curso.'));
    return new Promise(ok => { resolver = ok; rec.stop(); });
  }

  function cancelar() {
    if (rec && rec.state === 'recording') { resolver = () => {}; rec.stop(); } else liberar();
    chunks = [];
  }

  return { iniciar, finalizar, cancelar, grabando: () => rec?.state === 'recording' };
}
