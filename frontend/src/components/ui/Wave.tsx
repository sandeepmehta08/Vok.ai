import React from "react";

const BARS = Array.from({ length: 30 }, (_, i) => ({
  height: Math.round(14 + 80 * Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.23 + 0.4))),
  delay: -((i * 0.17) % 1.3),
}));

/** Voice bars that move while someone is speaking. */
const Wave: React.FC = () => (
  <div className="wave flex h-14 items-center gap-0.5" aria-hidden="true">
    {BARS.map(({ height, delay }, i) => (
      <i key={i} className="flex-1 rounded bg-cobalt" style={{ height: `${height}%`, animationDelay: `${delay}s` }} />
    ))}
  </div>
);

export default Wave;
