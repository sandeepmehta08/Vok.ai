import React from 'react';
import { useAuth } from '../contexts/AuthContext';
import LoginPage from './LoginPage';

interface ProtectedRouteProps {
  /** What the visitor was trying to open, named on the login page. */
  name: string;
  children: React.ReactNode;
}

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ name, children }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return <div className="grid min-h-screen place-items-center text-lg text-white">Loading...</div>;
  }

  // Shown in place, so the page they asked for appears as soon as they are in.
  if (!user) return <LoginPage wanted={name} />;

  return <>{children}</>;
};

export default ProtectedRoute;
