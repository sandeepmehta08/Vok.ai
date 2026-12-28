export const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5001/api';

export const LIVE_CALL_URL = `${API_BASE_URL.replace(/^http/, 'ws').replace(/\/api\/?$/, '')}/live-call`;
