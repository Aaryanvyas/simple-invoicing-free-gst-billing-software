import { beforeEach, describe, expect, it, vi } from 'vitest';

const analytics = vi.hoisted(() => ({
  identifyUser: vi.fn(),
  getAnonymousId: vi.fn<() => string | null>(),
  getDistinctId: vi.fn<() => string | null>(),
  aliasAnonymousId: vi.fn(),
}));
vi.mock('./analytics', () => analytics);

const api = vi.hoisted(() => ({ registerAccount: vi.fn() }));
vi.mock('../api/auth', () => api);

const data = vi.hoisted(() => {
  const store: Record<string, string> = {};
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => (key in store ? store[key] : null),
      setItem: (key: string, value: string) => { store[key] = String(value); },
      removeItem: (key: string) => { delete store[key]; },
    },
  });
  return store;
});

import { mergeRememberedAnonymousId, registerAndIdentify, rememberAnonymousId } from './signupIdentity';

const payload = { email: 'new@example.com', full_name: 'New Person' };

beforeEach(() => {
  vi.clearAllMocks();
  for (const key of Object.keys(data)) delete data[key];
});

describe('registerAndIdentify', () => {
  it('identifies by the submitted email once the API accepted the sign-up', async () => {
    api.registerAccount.mockResolvedValue({ detail: 'ok' });
    await expect(registerAndIdentify(payload)).resolves.toEqual({ detail: 'ok' });
    expect(analytics.identifyUser).toHaveBeenCalledExactlyOnceWith('new@example.com', { email: 'new@example.com' });
  });

  it('does not identify when the call fails or is rate limited', async () => {
    api.registerAccount.mockRejectedValue(new Error('429'));
    await expect(registerAndIdentify(payload)).rejects.toThrow('429');
    expect(analytics.identifyUser).not.toHaveBeenCalled();
  });
});

describe('remembered anonymous id', () => {
  it('saves the anonymous id before leaving for Google', () => {
    analytics.getAnonymousId.mockReturnValue('anon-1234');
    rememberAnonymousId();
    expect(data.si_pending_anon_id).toBe('anon-1234');
  });

  it('saves nothing without an anonymous id (analytics off, or already identified)', () => {
    analytics.getAnonymousId.mockReturnValue(null);
    rememberAnonymousId();
    expect(data).toEqual({});
  });

  it('aliases a saved id that differs from the current one, then clears it', () => {
    data.si_pending_anon_id = 'anon-1234';
    analytics.getDistinctId.mockReturnValue('other-browser-id');
    mergeRememberedAnonymousId('new@example.com');
    expect(analytics.aliasAnonymousId).toHaveBeenCalledExactlyOnceWith('anon-1234', 'new@example.com');
    expect(data).toEqual({});
  });

  it('does not alias an id equal to the current one, but still clears it', () => {
    data.si_pending_anon_id = 'anon-1234';
    analytics.getDistinctId.mockReturnValue('anon-1234');
    mergeRememberedAnonymousId('new@example.com');
    expect(analytics.aliasAnonymousId).not.toHaveBeenCalled();
    expect(data).toEqual({});
  });

  it('does nothing when no id was saved', () => {
    mergeRememberedAnonymousId('new@example.com');
    expect(analytics.aliasAnonymousId).not.toHaveBeenCalled();
  });
});
