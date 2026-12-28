import React, { useEffect, useRef } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";

const NAV_ITEMS = [
  { name: "Voice modules", path: "/modules" },
  { name: "Analytics", path: "/analytics" },
  { name: "Settings", path: "/settings" },
];

/** A small menu that closes on a click outside it or on Escape. */
const Dropdown: React.FC<{ label: string; button: React.ReactNode; className?: string; children: React.ReactNode }> = ({ label, button, className, children }) => {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !ref.current?.contains(event.target as Node)) {
        ref.current?.removeAttribute('open');
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, []);

  return (
    <details ref={ref} className={`relative ${className ?? ''}`}>
      <summary aria-label={label} className="list-none [&::-webkit-details-marker]:hidden">{button}</summary>
      <div className="absolute right-0 top-[calc(100%+10px)] flex w-52 flex-col rounded-[10px] border border-line bg-white px-4 py-1 shadow-xl" onClick={() => ref.current?.removeAttribute('open')}>{children}</div>
    </details>
  );
};

const Navbar: React.FC = () => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    navigate('/');
    try {
      await signOut();
    } catch (error) {
      console.error("Sign out error:", error);
    }
  };

  const links = NAV_ITEMS.map(({ name, path }) => (
    <NavLink key={path} to={path} className={({ isActive }) => `py-2 hover:text-ink ${isActive ? 'font-medium text-ink' : 'text-sub'}`}>
      {name}
    </NavLink>
  ));

  const account = user && (
    <>
      <span className="truncate py-2 text-sub">{user.name}</span>
      <button type="button" onClick={handleSignOut} className="border-t border-line py-2.5 text-left">{user.isDemo ? 'Leave demo' : 'Sign out'}</button>
    </>
  );

  return (
    <nav aria-label="Main" className="nav sticky top-0 z-20 mx-auto flex w-[min(660px,calc(100%-24px))] items-center gap-3 rounded-b-[10px] bg-white py-1.5 pr-1.5 pl-4 text-sm shadow-[0_8px_22px_-14px_rgba(16,42,84,.6)] md:gap-6">
      <Link to="/" className="mr-auto text-[17px] font-semibold tracking-tight">Vok.AI</Link>
      <div className="hidden items-center gap-6 md:flex">{links}</div>
      <Dropdown label="Menu" className="md:hidden" button={<span className="block px-1.5 py-2">Menu</span>}>
        {links}
        {account && <div className="flex flex-col border-t border-line">{account}</div>}
      </Dropdown>
      {user && (
        <Dropdown label={`Account: ${user.name}`} className="hidden md:block" button={<span className="grid size-8 place-items-center rounded-full bg-tint font-medium text-cobalt">{user.name?.trim().charAt(0).toUpperCase() || 'A'}</span>}>
          {account}
        </Dropdown>
      )}
      {user ? <Link to="/call" className="pill min-h-9 rounded-[7px] px-3.5 text-sm md:-ml-3">New call</Link> : <Link to="/login" className="pill min-h-9 rounded-[7px] px-3.5 text-sm">Log in</Link>}
    </nav>
  );
};

export default Navbar;
