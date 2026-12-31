/** Lo que responde con una onda al presionarlo. */
const PRESIONABLES = '.btn, .chip, .pestanas a, .cabecera, .accesos a, .nav-inferior a, .nav-inferior button, .segmentado button';

/**
 * Onda sutil que nace donde se toca un botón. Se dibuja en una capa aparte, encima del botón,
 * para no modificarlo ni interferir con su contenido. Respeta "reducir movimiento" del dispositivo.
 */
export function activarOndas(doc: Document) {
  const quieto = doc.defaultView!.matchMedia('(prefers-reduced-motion: reduce)');
  doc.addEventListener(
    'pointerdown',
    (e) => {
      if (quieto.matches || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(PRESIONABLES);
      if (!el || el.matches(':disabled')) return;
      const r = el.getBoundingClientRect();
      const estilo = getComputedStyle(el);
      const [x, y] = [e.clientX - r.left, e.clientY - r.top];
      const radio = Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y));

      const capa = doc.createElement('div');
      capa.className = 'onda no-imprimir';
      capa.setAttribute('aria-hidden', 'true');
      Object.assign(capa.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, borderRadius: estilo.borderRadius, color: estilo.color });
      const circulo = doc.createElement('span');
      Object.assign(circulo.style, { left: `${x - radio}px`, top: `${y - radio}px`, width: `${radio * 2}px`, height: `${radio * 2}px` });
      capa.append(circulo);
      doc.body.append(capa);
      circulo
        .animate([{ transform: 'scale(0)', opacity: 0.2 }, { transform: 'scale(1)', opacity: 0 }], { duration: 450, easing: 'ease-out' })
        .finished.catch(() => undefined)
        .then(() => capa.remove());
    },
    { passive: true },
  );
}
