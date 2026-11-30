import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Bot, CalendarCheck, Globe, Package, ShoppingCart } from 'lucide-react';
import './HomeIntro3D.css';

const STORAGE_KEY = 'rw-home-intro-seen';
const HOLD_MS = 2700; // tiempo en pantalla antes de salir
const EXIT_MS = 650; // debe coincidir con la duración de .rw-intro--leaving

const FACES = [
  { side: 'front', Icon: BarChart3, label: 'Finanzas' },
  { side: 'right', Icon: ShoppingCart, label: 'POS' },
  { side: 'back', Icon: Globe, label: 'Sitio web' },
  { side: 'left', Icon: CalendarCheck, label: 'Reservas' },
  { side: 'top', Icon: Bot, label: 'IA' },
  { side: 'bottom', Icon: Package, label: 'Inventario' },
] as const;

const WORD = [...'Restro'].map((c) => ({ c, accent: false })).concat(
  [...'Wizard'].map((c) => ({ c, accent: true })),
);

function shouldPlay(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  // Bots y prerender no necesitan la intro.
  if (/bot|crawler|spider|lighthouse|headless/i.test(navigator.userAgent)) return false;
  try {
    return sessionStorage.getItem(STORAGE_KEY) !== '1';
  } catch {
    return true;
  }
}

/**
 * Animación 3D de bienvenida del home. Se muestra una vez por sesión,
 * se puede saltar (clic, Esc o botón) y respeta prefers-reduced-motion.
 * El contenido de la página se renderiza debajo, así que no afecta SEO.
 */
const HomeIntro3D = () => {
  const [phase, setPhase] = useState<'playing' | 'leaving' | 'done'>(() =>
    shouldPlay() ? 'playing' : 'done',
  );

  const leave = useCallback(() => {
    setPhase((p) => (p === 'playing' ? 'leaving' : p));
  }, []);

  useEffect(() => {
    if (phase === 'done') return;
    try {
      sessionStorage.setItem(STORAGE_KEY, '1');
    } catch {
      /* almacenamiento bloqueado: no pasa nada */
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [phase === 'done']); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (phase === 'playing') {
      const t = window.setTimeout(leave, HOLD_MS);
      const onKey = (e: KeyboardEvent) => e.key === 'Escape' && leave();
      window.addEventListener('keydown', onKey);
      return () => {
        window.clearTimeout(t);
        window.removeEventListener('keydown', onKey);
      };
    }
    if (phase === 'leaving') {
      const t = window.setTimeout(() => setPhase('done'), EXIT_MS);
      return () => window.clearTimeout(t);
    }
  }, [phase, leave]);

  if (phase === 'done') return null;

  return (
    <div
      className={`rw-intro${phase === 'leaving' ? ' rw-intro--leaving' : ''}`}
      onClick={leave}
      aria-hidden="true"
    >
      <div className="rw-intro__stage">
        <div className="rw-intro__shadow" />
        <div className="rw-intro__ring rw-intro__ring--a">
          <div className="rw-intro__orbit">
            <span className="rw-intro__dot" />
          </div>
        </div>
        <div className="rw-intro__ring rw-intro__ring--b">
          <div className="rw-intro__orbit">
            <span className="rw-intro__dot" />
          </div>
        </div>
        <div className="rw-intro__drop">
          <div className="rw-intro__cube">
            {FACES.map(({ side, Icon, label }) => (
              <div key={side} className={`rw-intro__face rw-intro__face--${side}`}>
                <Icon />
                <span>{label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="rw-intro__brand">
        <div className="rw-intro__word">
          {WORD.map(({ c, accent }, i) => (
            <span
              key={i}
              className={`rw-intro__letter${accent ? ' rw-intro__letter--accent' : ''}`}
              style={{ '--i': i } as React.CSSProperties}
            >
              {c}
            </span>
          ))}
        </div>
        <p className="rw-intro__tagline">Tu restaurante. 100% digital.</p>
      </div>

      <button
        type="button"
        className="rw-intro__skip"
        tabIndex={-1}
        onClick={(e) => {
          e.stopPropagation();
          leave();
        }}
      >
        Saltar intro
      </button>
    </div>
  );
};

export default HomeIntro3D;
