import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const cloudEnabled = Boolean(url && key);
export type RoomRole = 'host' | 'guest' | 'screen';
const clients = new Map<RoomRole, SupabaseClient>();

export function cloudClient(role: RoomRole) {
  if (!cloudEnabled) throw new Error('Настройки Supabase отсутствуют');
  let client = clients.get(role);
  if (!client) {
    client = createClient(url, key, {
      auth: {
        storageKey: 'horns:supabase:' + role,
        persistSession: role !== 'screen',
        autoRefreshToken: role !== 'screen',
        detectSessionInUrl: role === 'host',
      },
    });
    clients.set(role, client);
  }
  return client;
}

type CloudError = { code?: string; message: string };

export function cloudMessage(error: CloudError) {
  switch (error.code) {
    case 'PGRST202':
    case 'PGRST205':
      return 'Схема игры ещё не установлена в Supabase.';
    case 'invalid_credentials':
      return 'Проверь email и пароль.';
    case 'email_not_confirmed':
      return 'Подтверди email перед входом.';
    case 'signup_disabled':
      return 'В Supabase пока выключена регистрация новых пользователей.';
    case 'weak_password':
      return 'Выбери более надёжный пароль.';
    case 'email_address_not_authorized':
      return 'Supabase пока не может отправить письмо на эту почту.';
    case 'user_already_exists':
    case 'email_exists':
      return 'Попробуй войти с этой почтой.';
    case 'anonymous_provider_disabled':
      return 'В Supabase пока выключен анонимный вход.';
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return 'Слишком много попыток. Попробуй чуть позже.';
  }
  return /[А-Яа-яЁё]/.test(error.message)
    ? error.message
    : 'Не удалось связаться с Supabase. Попробуй ещё раз.';
}

let guestSignIn: Promise<void> | undefined;

export async function ensureGuestSession() {
  const { auth } = cloudClient('guest');
  const { data, error } = await auth.getSession();
  if (error) throw error;
  if (data.session) return;
  guestSignIn ??= (async () => {
    const { error: signInError } = await auth.signInAnonymously();
    if (signInError) throw signInError;
  })().finally(() => { guestSignIn = undefined; });
  await guestSignIn;
}
