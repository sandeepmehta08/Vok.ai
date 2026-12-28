import React from "react";
import Navbar from "../Navbar";

interface PageProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  width?: number;
  children?: React.ReactNode;
}

/** An inner page: sky, menu, heading and content. */
const Page: React.FC<PageProps> = ({ title, subtitle, action, width = 1120, children }) => (
  <div className="min-h-screen pb-6">
    <Navbar />
    <main className="mx-auto w-full px-4 sm:px-5 pt-7" style={{ maxWidth: width + 40 }}>
      <div className="mb-4 flex flex-wrap items-end gap-x-5 gap-y-3 text-white">
        <div className="mr-auto">
          <h1 className="display text-[clamp(32px,3vw,42px)] leading-none [overflow-wrap:anywhere]">{title}</h1>
          {subtitle && <p className="mt-1.5 leading-normal">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </main>
  </div>
);

export default Page;
