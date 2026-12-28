import { useEffect } from 'react';
import { Navigate, Routes, Route, useLocation } from 'react-router-dom';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { AuthProvider } from './contexts/AuthContext';
import Sky from './components/ui/Sky';
import Hero from "./components/Hero";
import LoginPage from './components/LoginPage';
import ModulesPage from './components/ModulesPage';
import NewModulePage from './components/NewModulePage';
import StartCallPage from './components/StartCallPage';
import CallPage from './components/CallPage';
import AnalyticsPage from './components/AnalyticsPage';
import SettingsPage from './components/SettingsPage';
import ProtectedRoute from './components/ProtectedRoute';
import { PrivacyPage, TermsPage } from './components/LegalPages';
import { API_BASE_URL } from './lib/config';

/** A new page starts at its top. */
const ScrollToTop = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname]);
  return null;
};

function App() {
  // Updated for Vercel deployment with proper environment variables
  const googleClientId = import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID || "YOUR_GOOGLE_OAUTH_CLIENT_ID_HERE";

  // The server sleeps when nobody uses it. Wake it now, so the first click does not have to wait.
  useEffect(() => {
    fetch(`${API_BASE_URL}/health`).catch(() => {});
  }, []);

  return (
    <GoogleOAuthProvider clientId={googleClientId}>
      <AuthProvider>
        <ScrollToTop />
        <Sky />
        <Routes>
          <Route path="/" element={<Hero />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/modules" element={<ProtectedRoute name="voice modules"><ModulesPage /></ProtectedRoute>} />
          <Route path="/modules/new" element={<ProtectedRoute name="voice modules"><NewModulePage /></ProtectedRoute>} />
          <Route path="/call" element={<ProtectedRoute name="calls"><StartCallPage /></ProtectedRoute>} />
          <Route path="/calls/:id" element={<ProtectedRoute name="calls"><CallPage /></ProtectedRoute>} />
          <Route path="/analytics" element={<ProtectedRoute name="analytics"><AnalyticsPage /></ProtectedRoute>} />
          <Route path="/settings" element={<ProtectedRoute name="settings"><SettingsPage /></ProtectedRoute>} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </GoogleOAuthProvider>
  );
}

export default App;
