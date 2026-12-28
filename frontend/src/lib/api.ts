import { API_BASE_URL } from './config';

const request = async (token: string, path: string, method = 'GET', body?: unknown) => {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { httpStatus: response.status, ...await response.json() };
};

export const api = {
  getCallConfig: (token: string): Promise<{ callingEnabled: boolean; reason: string | null }> =>
    request(token, '/calls/config'),

  initiateCall: (token: string, moduleId: string, phoneNumber: string, customerName: string, selectedVoice?: string, selectedLanguage?: string) =>
    request(token, '/calls/initiate', 'POST', { moduleId, phoneNumber, customerName, selectedVoice, selectedLanguage }),

  simulateCall: (token: string, moduleId: string, customerName: string) =>
    request(token, '/calls/simulate', 'POST', { moduleId, customerName }),

  /** Every call, newest first. The server hands them out 200 at a time. */
  getCallHistory: async (token: string) => {
    const page = (number: number) => request(token, `/calls/history?limit=200&page=${number}`);
    const first = await page(1);
    if (!first.success) return first;
    const rest = await Promise.all(Array.from({ length: first.pagination.pages - 1 }, (_, i) => page(i + 2)));
    const failed = rest.find(result => !result.success);
    if (failed) return failed;
    // A call that starts in between moves the pages along by one, so the same call can come twice.
    const calls = [first, ...rest].flatMap(result => result.calls) as { _id: string }[];
    return { ...first, calls: [...new Map(calls.map(call => [call._id, call])).values()] };
  },

  translate: (token: string, text: string) => request(token, '/modules/translate', 'POST', { text }),

  getCall: (token: string, callId: string) => request(token, `/calls/${callId}`),

  deleteCall: (token: string, callId: string) => request(token, `/calls/${callId}`, 'DELETE'),
};
