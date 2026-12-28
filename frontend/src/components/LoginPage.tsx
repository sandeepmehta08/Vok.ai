import React, { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";

const GoogleLogo = () => (
  <svg className="size-5" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

/** The login page, also shown in place of a page that needs an account. */
const LoginPage: React.FC<{ wanted?: string }> = ({ wanted }) => {
  const { user, signIn, startDemo, loading } = useAuth();
  const [demoStatus, setDemoStatus] = useState<'idle' | 'starting' | 'failed'>('idle');

  if (user) return <Navigate to={user.isDemo ? "/call" : "/modules"} replace />;

  const handleDemo = async () => {
    setDemoStatus('starting');
    try {
      await startDemo();
    } catch {
      setDemoStatus('failed');
    }
  };

  return (
    <div className="relative grid min-h-screen place-items-center overflow-hidden px-5 py-8">
      <img className="sway absolute -top-5 right-[4%] hidden w-[170px] lg:block xl:right-[11%]" src="/phone.png" alt="" />
      <main className="panel relative w-[min(390px,100%)] sm:p-7">
        <Link to="/" className="text-lg font-semibold tracking-tight">Vok.AI</Link>
        <h1 className="display mt-6 mb-2 text-[44px] leading-none"><em>Welcome</em></h1>
        <p className="mb-5 leading-normal text-sub">
          {wanted
            ? `To open ${wanted}, try the demo with sample data, or log in to see your own.`
            : 'Try the demo with sample data, or log in to see your own leads.'}
        </p>
        <div className="flex flex-col gap-2.5">
          <button type="button" className="pill" onClick={handleDemo} disabled={demoStatus === 'starting'}>
            {demoStatus === 'starting' ? 'Starting demo...' : 'Try the demo'}
          </button>
          <button type="button" className="pill pill-light border border-field" onClick={() => signIn().catch(() => {})} disabled={loading}>
            <GoogleLogo /> {loading ? 'Signing in...' : 'Continue with Google'}
          </button>
        </div>
        {demoStatus === 'failed' && <p role="alert" className="notice notice-error mt-4">The demo could not start. Please try again in a minute.</p>}
        <p className="mt-4 text-[13px] leading-normal text-sub">By continuing, you agree to our <Link to="/terms" className="text-cobalt underline underline-offset-3">Terms of Service</Link> and <Link to="/privacy" className="text-cobalt underline underline-offset-3">Privacy Policy</Link>.</p>
      </main>
    </div>
  );
};

export default LoginPage;
