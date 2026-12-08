// Navegación entre páginas por hash (#sensorial, #gestos, #ia), igual que en Control IoT.
// Al cambiar de página se avisa por el bus: cada página detiene lo suyo (STOP al cambiar de fuente).
import { bus, contexto } from './compartido.js?v=21';

const PAGINAS = ['sensorial', 'gestos', 'ia'];
const TITULOS = { sensorial: 'Control Sensorial IoT', gestos: 'Control por gestos · Control Sensorial IoT', ia: 'Control por voz · Control Sensorial IoT' };

export function iniciarNav() {
  const enlaces = [...document.querySelectorAll('.nav-vistas a')];
  function mostrar(pagina) {
    if (!PAGINAS.includes(pagina)) pagina = 'sensorial';
    const anterior = contexto.pagina;
    contexto.pagina = pagina;
    document.body.dataset.pagina = pagina;
    for (const el of document.querySelectorAll('[data-pagina]')) el.hidden = el.dataset.pagina !== pagina;
    for (const a of enlaces) {
      if (a.getAttribute('href') === `#${pagina}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    document.title = TITULOS[pagina];
    if (anterior !== pagina) bus.emit('pagina', pagina, anterior);
  }
  window.addEventListener('hashchange', () => mostrar(location.hash.slice(1)));
  mostrar(location.hash.slice(1));
}
