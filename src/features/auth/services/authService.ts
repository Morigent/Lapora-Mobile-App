import * as Crypto from 'expo-crypto';

import { STORAGE_KEYS } from '@/lib/constants';
import { readJson, writeJson } from '@/storage/jsonStore';
import { deleteSecret, getSecret, setSecret } from '@/storage/secureStorage';
import { type UserProfile } from '@/types/report';

export type AuthError = { code: 'email_taken' | 'invalid_credentials' | 'validation' | 'storage'; message: string };

export type AuthResult = { ok: true; profile: UserProfile } | { ok: false; error: AuthError };

type StoredAccount = {
  profile: UserProfile;
  salt: string;
  passwordHash: string;
  createdAt: string;
};

type SessionToken = { token: string; userId: string; createdAt: string };

function getApiBaseUrl(): string {
  return process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '') ?? '';
}

function normalizeErrorMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object') return fallback;
  const msg = (payload as { message?: unknown }).message;
  if (Array.isArray(msg) && typeof msg[0] === 'string') return msg[0];
  if (typeof msg === 'string' && msg.trim()) return msg;
  return fallback;
}

async function apiRequest<T>(
  path: string,
  options: RequestInit & { token?: string } = {},
): Promise<{ ok: true; data: T } | { ok: false; status: number; message: string }> {
  const baseUrl = getApiBaseUrl();
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    };
    const response = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers: { ...headers, ...(options.headers as Record<string, string> | undefined) },
    });
    const body = (await response.json().catch(() => null)) as unknown;
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        message: normalizeErrorMessage(body, 'Terjadi kesalahan pada server.'),
      };
    }
    return { ok: true, data: body as T };
  } catch {
    return {
      ok: false,
      status: 0,
      message: 'Tidak dapat terhubung ke server backend. Periksa koneksi atau alamat API.',
    };
  }
}

async function hashPassword(password: string, salt: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${password}`);
}

async function readAccounts(): Promise<StoredAccount[]> {
  return readJson<StoredAccount[]>(STORAGE_KEYS.accounts, []);
}

export async function registerAccount(input: {
  name: string;
  email: string;
  phone: string;
  password: string;
  isPublic: boolean;
  notifyOnStatus: boolean;
}): Promise<AuthResult> {
  if (getApiBaseUrl()) {
    const res = await apiRequest<{ token: string; profile: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: input.name.trim(),
        email: input.email.trim().toLowerCase(),
        phone: input.phone.trim(),
        password: input.password,
        isPublic: input.isPublic,
        notifyOnStatus: input.notifyOnStatus,
      }),
    });
    if (!res.ok) {
      return {
        ok: false,
        error: {
          code: res.status === 409 ? 'email_taken' : 'storage',
          message: res.message,
        },
      };
    }
    await startSession(res.data.profile, res.data.token);
    return { ok: true, profile: res.data.profile };
  }

  const email = input.email.trim().toLowerCase();
  const accounts = await readAccounts();
  if (accounts.some((a) => a.profile.email === email)) {
    return {
      ok: false,
      error: { code: 'email_taken', message: 'Email ini sudah terdaftar. Masuk dengan akun tersebut.' },
    };
  }
  const salt = Crypto.randomUUID();
  const account: StoredAccount = {
    profile: {
      id: Crypto.randomUUID(),
      name: input.name.trim(),
      email,
      phone: input.phone.trim(),
      isPublic: input.isPublic,
      notifyOnStatus: input.notifyOnStatus,
    },
    salt,
    passwordHash: await hashPassword(input.password, salt),
    createdAt: new Date().toISOString(),
  };
  try {
    await writeJson(STORAGE_KEYS.accounts, [...accounts, account]);
  } catch {
    return {
      ok: false,
      error: { code: 'storage', message: 'Akun gagal disimpan di perangkat. Coba lagi.' },
    };
  }
  await startSession(account.profile);
  return { ok: true, profile: account.profile };
}

export async function loginAccount(email: string, password: string): Promise<AuthResult> {
  if (getApiBaseUrl()) {
    const res = await apiRequest<{ token: string; profile: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: email.trim().toLowerCase(),
        password,
      }),
    });
    if (!res.ok) {
      return {
        ok: false,
        error: {
          code: res.status === 401 ? 'invalid_credentials' : 'storage',
          message: res.message,
        },
      };
    }
    await startSession(res.data.profile, res.data.token);
    return { ok: true, profile: res.data.profile };
  }

  const accounts = await readAccounts();
  const account = accounts.find((a) => a.profile.email === email.trim().toLowerCase());
  const invalid: AuthError = {
    code: 'invalid_credentials',
    message: 'Email atau kata sandi tidak cocok.',
  };
  if (!account) return { ok: false, error: invalid };
  const hash = await hashPassword(password, account.salt);
  if (hash !== account.passwordHash) return { ok: false, error: invalid };
  await startSession(account.profile);
  return { ok: true, profile: account.profile };
}

async function startSession(profile: UserProfile, token = Crypto.randomUUID()): Promise<void> {
  const session: SessionToken = {
    token,
    userId: profile.id,
    createdAt: new Date().toISOString(),
  };
  await setSecret(STORAGE_KEYS.session, JSON.stringify(session));
  await writeJson(STORAGE_KEYS.profile, profile);
}

/**
 * Persists the preferences that drive behaviour (discoverability, notifications).
 * `isPublic` decides whether new reports reach the public map, so it must survive
 * a reload rather than living only in the in-memory store.
 */
export async function updatePreferences(
  userId: string,
  patch: Partial<Pick<UserProfile, 'isPublic' | 'notifyOnStatus'>>,
): Promise<AuthResult> {
  if (getApiBaseUrl()) {
    const raw = await getSecret(STORAGE_KEYS.session);
    if (!raw) {
      return {
        ok: false,
        error: { code: 'storage', message: 'Sesi berakhir. Masuk ulang untuk melanjutkan.' },
      };
    }
    let session: SessionToken;
    try {
      session = JSON.parse(raw) as SessionToken;
    } catch {
      return {
        ok: false,
        error: { code: 'storage', message: 'Sesi tidak valid. Masuk ulang untuk melanjutkan.' },
      };
    }
    const res = await apiRequest<UserProfile>('/api/auth/preferences', {
      method: 'PATCH',
      token: session.token,
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      return { ok: false, error: { code: 'storage', message: res.message } };
    }
    await writeJson(STORAGE_KEYS.profile, res.data);
    return { ok: true, profile: res.data };
  }

  const accounts = await readAccounts();
  const index = accounts.findIndex((account) => account.profile.id === userId);
  if (index === -1) {
    return {
      ok: false,
      error: { code: 'storage', message: 'Akun tidak ditemukan di perangkat. Masuk ulang untuk melanjutkan.' },
    };
  }
  const profile: UserProfile = { ...accounts[index].profile, ...patch };
  const next = [...accounts];
  next[index] = { ...accounts[index], profile };
  try {
    await writeJson(STORAGE_KEYS.accounts, next);
    await writeJson(STORAGE_KEYS.profile, profile);
  } catch {
    return {
      ok: false,
      error: { code: 'storage', message: 'Preferensi gagal disimpan di perangkat. Coba lagi.' },
    };
  }
  return { ok: true, profile };
}

export async function restoreSession(): Promise<UserProfile | null> {
  const raw = await getSecret(STORAGE_KEYS.session);
  if (!raw) return null;
  let session: SessionToken;
  try {
    session = JSON.parse(raw) as SessionToken;
  } catch {
    return null;
  }
  if (getApiBaseUrl()) {
    const res = await apiRequest<UserProfile>('/api/auth/me', {
      method: 'GET',
      token: session.token,
    });
    if (res.ok) {
      await writeJson(STORAGE_KEYS.profile, res.data);
      return res.data;
    }
    if (res.status === 401) {
      await deleteSecret(STORAGE_KEYS.session);
      return null;
    }
    return readJson<UserProfile | null>(STORAGE_KEYS.profile, null);
  }
  const accounts = await readAccounts();
  return accounts.find((a) => a.profile.id === session.userId)?.profile ?? null;
}

export async function getSessionToken(): Promise<string | null> {
  const raw = await getSecret(STORAGE_KEYS.session);
  if (!raw) return null;
  try {
    const session = JSON.parse(raw) as SessionToken;
    return session.token || null;
  } catch {
    return null;
  }
}

export async function signOut(): Promise<void> {
  await deleteSecret(STORAGE_KEYS.session);
}

export const DEMO_ACCOUNT = { email: 'rani@lapora.id', password: 'lapora123', name: 'Rani' } as const;

/**
 * Local-only demo login: registers the sample citizen on first use, then signs
 * in. No server involved; the UI labels this as a local account.
 */
export async function loginDemo(): Promise<AuthResult> {
  const existing = await loginAccount(DEMO_ACCOUNT.email, DEMO_ACCOUNT.password);
  if (existing.ok) return existing;
  return registerAccount({
    name: DEMO_ACCOUNT.name,
    email: DEMO_ACCOUNT.email,
    phone: '081234567890',
    password: DEMO_ACCOUNT.password,
    isPublic: true,
    notifyOnStatus: true,
  });
}
