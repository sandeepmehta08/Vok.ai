import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import * as auth from "../lib/auth";
import { api } from "../lib/api";
import { COLORS } from "../lib/verdict";
import Page from "./ui/Page";
import Dot from "./ui/Dot";

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-3 border-t border-line py-3.5 sm:grid-cols-[130px_minmax(0,1fr)]">
    <dt className="text-sub">{label}</dt>
    <dd className="[overflow-wrap:anywhere]">{children}</dd>
  </div>
);

const SettingsPage: React.FC = () => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [config, setConfig] = useState<{ callingEnabled: boolean; reason: string | null } | null>(null);
  const [configFailed, setConfigFailed] = useState(false);

  useEffect(() => {
    const token = auth.getStoredToken();
    if (token) api.getCallConfig(token).then(setConfig).catch(() => setConfigFailed(true));
  }, []);

  const handleSignOut = () => {
    navigate('/');
    signOut().catch(() => {});
  };

  return (
    <Page title="Settings" subtitle="Your account and calling status." width={960}>
      <div className="grid gap-3 md:grid-cols-2">
        <section className="panel">
          <h2 className="display mb-3.5 text-2xl">Account</h2>
          <dl>
            <Row label="Name">{user?.name}</Row>
            {user?.email && <Row label="Email">{user.email}</Row>}
            <Row label="Type">{user?.isDemo ? "Demo, deleted after 24 hours" : "Google account"}</Row>
          </dl>
          <button type="button" className="pill mt-3.5" onClick={handleSignOut}>{user?.isDemo ? "Leave demo" : "Sign out"}</button>
        </section>
        <section className="panel">
          <h2 className="display mb-3.5 text-2xl">Calling</h2>
          <dl>
            <Row label="Simulated calls"><Dot color={COLORS.yes}>Ready</Dot></Row>
            <Row label="Real calls">
              {config
                ? config.callingEnabled ? <Dot color={COLORS.yes}>Ready</Dot> : `Not available. ${config.reason ?? ''}`
                : configFailed ? "Could not check. Please try again in a minute." : "Checking..."}
            </Row>
          </dl>
        </section>
      </div>
    </Page>
  );
};

export default SettingsPage;
