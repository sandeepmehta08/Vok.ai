import React, { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useGoogleLogin } from '@react-oauth/google';
import * as auth from '../lib/auth';

interface AuthContextType {
  user: auth.User | null;
  loading: boolean;
  signIn: () => Promise<void>;
  startDemo: () => Promise<void>;
  signOut: () => Promise<void>;
  setUser: (user: auth.User | null) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

interface AuthProviderProps {
  children: ReactNode;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const [user, setUser] = useState<auth.User | null>(null);
  const [loading, setLoading] = useState(true);
  const [signInError, setSignInError] = useState('');

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChange((user) => {
      setUser(user);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const googleLogin = useGoogleLogin({
    onSuccess: async (response) => {
      try {
        const authResponse = await auth.signInWithGoogle(response.access_token);
        if (authResponse.success) {
          setUser(authResponse.user);
        }
      } catch (error) {
        console.error('Google login error:', error);
        setSignInError(error instanceof TypeError
          ? 'Could not reach the server. Please try again in a minute.'
          : error instanceof Error ? error.message : 'Sign-in failed. Please try again.');
      }
    },
    onError: (error) => {
      console.error('Google login error:', error);
      setSignInError(error.error_description || 'Google sign-in failed. Please try again.');
    },
    onNonOAuthError: (error) => {
      if (error.type === 'popup_failed_to_open') setSignInError('Your browser blocked the Google window. Allow pop-ups and try again.');
    }
  });

  const signIn = async () => {
    setSignInError('');
    try {
      googleLogin();
    } catch (error) {
      console.error('Sign in error:', error);
      throw error;
    }
  };

  const startDemo = async () => setUser(await auth.startDemo());

  const signOut = async () => {
    try {
      await auth.signOutUser();
      setUser(null);
    } catch (error) {
      console.error('Sign out error:', error);
      throw error;
    }
  };

  const value = {
    user,
    loading,
    signIn,
    startDemo,
    signOut,
    setUser,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
      {signInError && (
        <div role="alert" className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[10000] flex items-center gap-3 w-max max-w-[calc(100vw-2rem)] rounded-2xl bg-white px-5 py-3 text-[15px] text-no shadow-xl">
          {signInError}
          <button type="button" onClick={() => setSignInError('')} className="text-sub hover:text-ink" aria-label="Dismiss">✕</button>
        </div>
      )}
    </AuthContext.Provider>
  );
}; 