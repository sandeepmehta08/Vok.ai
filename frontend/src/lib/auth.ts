import { API_BASE_URL } from './config';

// JWT-based authentication with Google OAuth
export interface User {
  _id: string;
  name: string;
  email: string;
  isDemo?: boolean;
  totalCallsMade: number;
  telegram?: {
    chatId: string | null;
    linkingCode?: {
      code: string | null;
      expiresAt: Date | null;
    };
  };
}

export interface AuthResponse {
  success: boolean;
  user: User;
  token: string;
}

// Token management
export const getStoredToken = (): string | null => {
  return localStorage.getItem('vokai_jwt_token');
};

export const setStoredToken = (token: string) => {
  localStorage.setItem('vokai_jwt_token', token);
};

export const removeStoredToken = () => {
  localStorage.removeItem('vokai_jwt_token');
};

export const getStoredUser = (): User | null => {
  const userStr = localStorage.getItem('vokai_user');
  if (!userStr || !getStoredToken()) return null;
  try {
    return JSON.parse(userStr);
  } catch {
    removeStoredUser(); // unreadable, so ask them to sign in again
    return null;
  }
};

export const setStoredUser = (user: User) => {
  localStorage.setItem('vokai_user', JSON.stringify(user));
};

export const removeStoredUser = () => {
  localStorage.removeItem('vokai_user');
};

// Google OAuth authentication
export const signInWithGoogle = async (accessToken: string): Promise<AuthResponse> => {
  try {
    // The backend asks Google who this token belongs to
    const response = await fetch(`${API_BASE_URL}/auth/google`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ accessToken }),
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || 'Sign-in failed. Please try again.');
    }

    const authResponse: AuthResponse = await response.json();

    if (authResponse.success && authResponse.token) {
      // Store the token and user
      setStoredToken(authResponse.token);
      setStoredUser(authResponse.user);
    }

    return authResponse;
  } catch (error) {
    console.error('Sign in error:', error);
    throw error;
  }
};

// A private demo with sample data; no account needed
export const startDemo = async (): Promise<User> => {
  const response = await fetch(`${API_BASE_URL}/auth/demo`, { method: 'POST' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Could not start the demo');
  setStoredToken(data.token);
  setStoredUser(data.user);
  return data.user;
};

export const signOutUser = async (): Promise<void> => {
  try {
    // Remove stored data
    removeStoredToken();
    removeStoredUser();
  } catch (error) {
    console.error('Sign out error:', error);
    throw error;
  }
};

export const getCurrentUser = (): User | null => {
  return getStoredUser();
};

export const onAuthStateChange = (callback: (user: User | null) => void) => {
  callback(getCurrentUser());

  // Sign out if the saved session has expired, as demos do after a day.
  const token = getStoredToken();
  if (token) {
    fetch(`${API_BASE_URL}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then((response) => {
        if (response.status === 401) signOutUser().then(() => callback(null));
      })
      .catch(() => {});
  }

  // Return a cleanup function
  return () => { };
};

// Module management functions
export interface VoiceModule {
  id?: string;
  _id?: string;
  userId: string;
  name: string;
  questions: Array<{
    question: string;
    order: number;
    required: boolean;
    _id?: string;
  }>;
  systemPrompt?: string;
  createdAt: number;
}

export const addVoiceModule = async (name: string, questions: string[], systemPrompt?: string): Promise<string> => {
  const token = getStoredToken();
  if (!token) throw new Error('No authentication token');

  try {
    const response = await fetch(`${API_BASE_URL}/modules`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify({
        name,
        type: 'custom', // Specify the module type
        systemPrompt: systemPrompt || '',
        questions: questions.map((question, index) => ({
          question: question.trim(),
          order: index,
          required: true
        }))
      }),
    });

    if (response.ok) {
      const data = await response.json();
      return data.module._id;
    }

    // Log the error response for debugging
    const errorData = await response.json().catch(() => ({}));
    console.error('Module creation failed:', errorData);
    throw new Error(errorData.error || 'Failed to create module');
  } catch (error) {
    console.error('Error creating module:', error);
    throw error;
  }
};

export const getUserModules = async (): Promise<VoiceModule[]> => {
  const token = getStoredToken();
  if (!token) return [];

  // Errors are passed on: an empty list would look like the modules were gone.
  try {
    const response = await fetch(`${API_BASE_URL}/modules`, {
      headers: {
        'Authorization': `Bearer ${token}`,
      },
    });

    if (response.ok) {
      const data = await response.json();

      // Transform the backend data to match our interface
      const transformedModules = data.modules.map((module: VoiceModule) => ({
        id: module._id, // Set id to _id for frontend use
        _id: module._id,
        userId: module.userId,
        name: module.name,
        systemPrompt: module.systemPrompt || '',
        questions: module.questions || [],
        createdAt: new Date(module.createdAt).getTime()
      }));

      return transformedModules;
    }

    throw new Error('Failed to load modules');
  } catch (error) {
    console.error('Error fetching modules:', error);
    throw error;
  }
};

export const updateVoiceModule = async (id: string, data: Partial<VoiceModule>): Promise<void> => {
  const token = getStoredToken();
  if (!token) throw new Error('No authentication token');

  try {
    // Transform questions if they're being updated
    const transformedData = { ...data };
    if (data.questions) {
      transformedData.questions = data.questions.map((q, index) => {
        if (typeof q === 'string') {
          return { question: q, order: index, required: true };
        }
        return q;
      });
    }

    const response = await fetch(`${API_BASE_URL}/modules/${id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify(transformedData),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error('Module update failed:', errorData);
      throw new Error(errorData.error || 'Failed to update module');
    }
  } catch (error) {
    console.error('Error updating module:', error);
    throw error;
  }
};

export const deleteVoiceModule = async (id: string): Promise<void> => {
  const token = getStoredToken();
  if (!token) throw new Error('No authentication token');

  if (!id) {
    throw new Error('Module ID is required');
  }

  try {
    const response = await fetch(`${API_BASE_URL}/modules/${id}`, {
      method: 'DELETE',
      headers: {
        'Authorization': `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error('Module deletion failed:', errorData);
      throw new Error(errorData.error || 'Failed to delete module');
    }
  } catch (error) {
    console.error('Error deleting module:', error);
    throw error;
  }
};