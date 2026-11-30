import { registerAccount } from '../api/auth';
import type { RegisterRequest } from '../types/api';
import { aliasAnonymousId, getAnonymousId, getDistinctId, identifyUser } from './analytics';

/**
 * Ties the browser that starts a sign-up to the person who signs up.
 *
 * Identity used to be set only in setSession, after the email link or the Google
 * return, which is often another browser: the pageviews, UTM tags and replay of
 * the sign-up visit then stayed on an orphan anonymous person. Every function
 * here is a no-op when PostHog is not configured.
 */

const PENDING_ANON_KEY = 'si_pending_anon_id';

/**
 * Email sign-up: identifies only after the API accepted the request, so a failed
 * or rate-limited call never merges this browser into the typed address.
 */
export async function registerAndIdentify(payload: RegisterRequest) {
  const res = await registerAccount(payload);
  identifyUser(payload.email, { email: payload.email });
  return res;
}

/**
 * Google sign-up: the email is unknown until the round trip ends, so keep this
 * browser's anonymous id to merge on return. Call just before leaving for Google.
 */
export function rememberAnonymousId() {
  const anonymousId = getAnonymousId();
  if (!anonymousId) {
    return;
  }
  try {
    localStorage.setItem(PENDING_ANON_KEY, anonymousId);
  } catch {
    // Storage blocked: the server-side merge via the login URL still applies.
  }
}

/**
 * After identifying, links the remembered anonymous id to the person (a no-op on
 * the same browser, where identify has already merged it) and forgets it.
 */
export function mergeRememberedAnonymousId(email: string) {
  let anonymousId: string | null = null;
  try {
    anonymousId = localStorage.getItem(PENDING_ANON_KEY);
    localStorage.removeItem(PENDING_ANON_KEY);
  } catch {
    return;
  }
  if (anonymousId && anonymousId !== getDistinctId()) {
    aliasAnonymousId(anonymousId, email);
  }
}
