import React from "react";

/** A coloured dot with its label, so colour is never the only sign. */
const Dot: React.FC<{ color: string; children: React.ReactNode }> = ({ color, children }) => (
  <span className="inline-flex items-center gap-2">
    <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: color }} />
    {children}
  </span>
);

export default Dot;
