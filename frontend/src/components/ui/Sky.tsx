import React, { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

/** Where each bird flies: height on the screen, size, seconds to cross, and head start. */
const BIRDS = [
  { top: 13, size: 46, cross: 34, start: 4 },
  { top: 17, size: 34, cross: 34, start: 5.4 },
  { top: 10, size: 30, cross: 34, start: 6.6 },
  { top: 21, size: 26, cross: 34, start: 7.6 },
  { top: 36, size: 22, cross: 48, start: 26 },
  { top: 33, size: 18, cross: 48, start: 27.5 },
  { top: 7, size: 20, cross: 56, start: 40 },
  { top: 28, size: 40, cross: 40, start: 24 },
];

const Bird: React.FC<{ flap: number }> = ({ flap }) => (
  <svg viewBox="0 0 80 40" className="bird" style={{ '--flap': `${flap}s` } as React.CSSProperties}>
    <path className="wing" d="M41 21C35 11 24 5 3 8c14 2 22 7 29 14 3 2 7 2 9-1z" />
    <path className="wing" d="M39 21C45 11 56 5 77 8c-14 2-22 7-29 14-3 2-7 2-9-1z" />
    <path d="M33 21c4-3 11-3 17 0l5 1-5 1c-6 3-13 3-17 1l-6 1z" />
  </svg>
);

/**
 * The moving sky behind every page. It is fixed to the window, so opening a card never stretches it.
 * On the home page, scrolling lifts the clouds away to a lighter sky with birds.
 */
const Sky: React.FC = () => {
  const ref = useRef<HTMLDivElement>(null);
  const isHome = useLocation().pathname === '/';

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const progress = isHome ? Math.min(1, window.scrollY / (window.innerHeight * 0.85)) : 0;
      ref.current?.style.setProperty('--rise', progress.toFixed(4));
      ref.current?.toggleAttribute('data-high', progress > 0.25);
    };
    const queue = () => { frame ||= requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', queue);
    };
  }, [isHome]);

  return (
    <div ref={ref} className="sky" aria-hidden="true">
      <div className="sky-light" />
      <div className="sky-layer sky-puffs"><div className="drift" /></div>
      <div className="sky-layer sky-back"><div className="drift" /></div>
      <div className="sky-layer sky-front"><div className="drift" /></div>
      <div className="sky-layer sky-above"><div className="drift" /></div>
      <div className="birds">
        {BIRDS.map(({ top, size, cross, start }, i) => (
          <div key={i} className="flight" style={{ top: `${top}%`, width: size, animationDuration: `${cross}s`, animationDelay: `-${start}s` }}>
            <Bird flap={0.75 + (i % 4) * 0.13} />
          </div>
        ))}
      </div>
    </div>
  );
};

export default Sky;
