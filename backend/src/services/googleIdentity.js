const TOKEN_INFO_URL = 'https://oauth2.googleapis.com/tokeninfo';
const USER_INFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const TIMEOUT_MS = 8000;

export class GoogleIdentityError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'GoogleIdentityError';
    this.status = status;
  }
}

const callGoogle = async (url, options = {}) => {
  let response;
  try {
    response = await fetch(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new GoogleIdentityError(503, 'Could not reach Google. Please try again.');
  }
  if (response.status >= 500) {
    throw new GoogleIdentityError(503, 'Google sign-in is temporarily unavailable.');
  }
  if (!response.ok) {
    throw new GoogleIdentityError(401, 'Google sign-in is invalid or has expired.');
  }
  return response.json();
};

/**
 * Ask Google who an access token belongs to. Nothing the browser says about
 * the user's identity is trusted; every returned field comes from Google.
 */
export const verifyGoogleAccessToken = async (accessToken) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    throw new GoogleIdentityError(503, 'Google sign-in is not configured on the server.');
  }
  if (typeof accessToken !== 'string' || !accessToken.trim()) {
    throw new GoogleIdentityError(400, 'A Google access token is required.');
  }

  const info = await callGoogle(TOKEN_INFO_URL, {
    method: 'POST',
    body: new URLSearchParams({ access_token: accessToken }),
  });

  // Without this check, a token issued to any other website would work here.
  if (info.aud !== clientId) {
    throw new GoogleIdentityError(401, 'Google sign-in was issued for a different app.');
  }
  // tokeninfo returns this as a string.
  if (!info.sub || !info.email || String(info.email_verified) !== 'true') {
    throw new GoogleIdentityError(401, 'Your Google email address is not verified.');
  }

  const profile = await callGoogle(USER_INFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (profile.sub !== info.sub) {
    throw new GoogleIdentityError(401, 'Google sign-in could not be confirmed.');
  }

  return {
    googleId: info.sub,
    email: info.email.toLowerCase(),
    name: profile.name?.trim() || 'User',
  };
};
