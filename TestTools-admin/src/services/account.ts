import { apiFetch, API_URL, authHeaders } from './api.ts';

/**
 * Passwords: the browser sends SHA-256(password), never the password itself; the server stores BCrypt of that digest.
 * Because the server only ever sees the digest, length/complexity rules must be checked here, on the real password.
 */
export const sha256Hex = async (text: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
};

export interface SystemParameter { id: number; name: string; value: string; description?: string }
export interface PasswordPolicyConfig { minLength: number; isStrong: boolean }

export const getSystemParameters = async (): Promise<SystemParameter[]> => {
  const r = await fetch(`${API_URL}/systemConf`, { headers: authHeaders() });
  if (!r.ok) throw new Error('Failed to load system parameters');
  return r.json();
};

export const getPasswordPolicyConfig = async (): Promise<PasswordPolicyConfig> => {
  const map: Record<string, string> = {};
  (await getSystemParameters()).forEach((c) => { map[c.name] = c.value; });
  return {
    minLength: parseInt(map['Password Length'] ?? '', 10) || 6,
    isStrong: (map['Password Complexity'] ?? 'weak').trim().toLowerCase() === 'strong',
  };
};

/** Returns a translation key (with its arguments) describing the violated policy, or null when the password is fine. */
export const checkPasswordAgainstPolicy = (password: string, policy: PasswordPolicyConfig): { key: string; args: Record<string, any> } | null => {
  const lengthOk = !!password && password.length >= policy.minLength;
  const complexityOk = !policy.isStrong || (/[A-Z]/.test(password) && /[a-z]/.test(password) && /[0-9]/.test(password));
  if (lengthOk && complexityOk) return null;
  return { key: policy.isStrong ? 'account.policyStrong' : 'account.policyWeak', args: { min: policy.minLength } };
};

export const changePassword = async (currentPassword: string, newPassword: string): Promise<void> => {
  const [current, next] = await Promise.all([sha256Hex(currentPassword), sha256Hex(newPassword)]);
  const r = await fetch(`${API_URL}/auth/change-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ currentPassword: current, newPassword: next }),
  });
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    const error: any = new Error(body.message || 'Failed to change password');
    error.errorCode = body.errorCode;
    throw error;
  }
};

/** v1 endpoints for user administration take the digest as well. */
export const digestBody = async (password: string) => ({ password: await sha256Hex(password) });

export { apiFetch };
