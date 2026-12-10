import { useCallback, useEffect, useState } from 'react';
import { cloudClient, cloudEnabled, cloudMessage, ensureGuestSession, type RoomRole } from './supabase';

export type Color = 'blue' | 'red';
export type ArenaSize = 'small' | 'medium' | 'large';
export type Settings = { duration: number; arena: ArenaSize };
export type Result = { winner: Color | null; reason: 'ring' | 'time' | 'draw'; at: number };
export type Player = { name: string; connected: boolean; ready: boolean; power: number };
export type Room = {
  code: string;
  phase: 'lobby' | 'countdown' | 'playing' | 'finished';
  settings: Settings;
  players: Record<Color, Player | null>;
  you: Color | null;
  host: boolean;
  now: number;
  version?: number;
  round: { id: string; startsAt: number; endsAt: number; position: number; result: Result | null } | null;
};

export const colors = ['blue', 'red'] as const;
export const colorNames = { blue: 'Синий', red: 'Красный' };
export const resultReasons = { ring: 'Вытолкнул соперника за круг', time: 'Оттеснил соперника дальше к концу раунда', draw: 'Козлы остались у центра арены' };

class RequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, token = '', body?: object): Promise<T> {
  const response = await fetch('/api/rooms' + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(token && { Authorization: 'Bearer ' + token }), ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(4000),
  });
  if (!(response.headers.get('Content-Type') ?? '').includes('application/json')) throw new Error('Unexpected API response');
  const data = await response.json();
  if (!response.ok) throw new RequestError(response.status, typeof data === 'string' ? data : 'Ошибка сервера');
  return data;
}

export function publicLink(path: string) {
  return new URL(path, import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).href;
}

export function guestToken(code: string) {
  const key = 'horns:guest:' + code;
  let token = sessionStorage.getItem(key);
  if (!token) {
    token = Array.from(crypto.getRandomValues(new Uint8Array(24)), byte => byte.toString(16).padStart(2, '0')).join('');
    sessionStorage.setItem(key, token);
  }
  return token;
}

type DisplayState = Pick<Room, 'code' | 'phase' | 'players' | 'round'>;
export type SavedRoom = Pick<Room, 'code' | 'phase'> & { duration: number };

type Credentials = { code: string; token: string };

export async function createRoom(settings: Settings): Promise<Credentials> {
  if (!cloudEnabled) return request<Credentials>('', '', settings);
  const { data, error } = await cloudClient('host').rpc('horns_create', {
    p_duration: settings.duration, p_arena: settings.arena,
  }).abortSignal(AbortSignal.timeout(6000));
  if (error) throw error;
  return { code: data as string, token: '' };
}

export async function listHostRooms() {
  const { data, error } = await cloudClient('host').rpc('horns_host_rooms').abortSignal(AbortSignal.timeout(6000));
  if (error) throw error;
  return data as SavedRoom[];
}

async function loadRoom(code: string, role: RoomRole, token: string, action = 'view', body?: object) {
  if (!cloudEnabled) return request<Room>('/' + code + (action === 'view' ? '' : '/' + action), token, body);
  if (role === 'guest' && action === 'join') await ensureGuestSession();
  const { data, error } = await cloudClient(role).rpc('horns_room', {
    p_code: code, p_action: action, p_body: body ?? {},
  }).abortSignal(AbortSignal.timeout(4500));
  if (error?.code === 'P0002') throw new RequestError(404, 'Комната не найдена');
  if (error) throw error;
  return data as Room;
}

export function errorMessage(error: unknown) {
  if (error instanceof RequestError) return error.message;
  return error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
    ? cloudMessage({ message: error.message, code: 'code' in error && typeof error.code === 'string' ? error.code : undefined })
    : 'Не удалось связаться с комнатой. Попробуй ещё раз.';
}

export function useRoom(code: string, role: RoomRole, token = '') {
  const [room, setRoom] = useState<Room | null>(null);
  const [connected, setConnected] = useState(false);
  const [problem, setProblem] = useState('');
  const [offset, setOffset] = useState(0);

  const accept = useCallback((value: Room, sentAt: number) => {
    setRoom(previous => {
      if (!previous) return value;
      if (value.now < previous.now) return previous;
      if ((value.version ?? 0) < (previous.version ?? 0)) {
        return { ...previous, now: value.now, you: value.you, host: value.host, settings: value.settings };
      }
      return value;
    });
    setOffset(value.now - (sentAt + Date.now()) / 2);
    setConnected(true);
    setProblem('');
    return value;
  }, []);

  const act = useCallback(async (action: string, body: object = {}) => {
    const sentAt = Date.now();
    return accept(await loadRoom(code, role, token, action, body), sentAt);
  }, [accept, code, role, token]);

  useEffect(() => {
    let active = true;
    let polling = false;
    let realtime = false;
    let timer = 0;
    async function poll() {
      if (!active || polling) return;
      window.clearTimeout(timer);
      polling = true;
      const sentAt = Date.now();
      try {
        const data = await loadRoom(code, role, token);
        if (active) accept(data, sentAt);
      } catch (error) {
        if (active) {
          setConnected(false);
          setProblem(errorMessage(error));
          if (error instanceof RequestError && error.status === 404) setRoom(null);
        }
      } finally {
        polling = false;
        if (active) timer = window.setTimeout(poll, realtime ? 850 : 180);
      }
    }
    const client = cloudEnabled ? cloudClient(role) : null;
    const channel = client?.channel('horns:' + role + ':' + code)
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'horns_screen', filter: 'code=eq.' + code,
      }, ({ new: updated }) => {
        const { version, state } = updated as { version: number; state: DisplayState };
        if (!active || !Number.isSafeInteger(version) || state?.code !== code) return;
        setRoom(previous => previous && version > (previous.version ?? -1)
          ? { ...previous, ...state, version } : previous);
      })
      .subscribe(status => {
        realtime = status === 'SUBSCRIBED';
        void poll();
      });
    window.addEventListener('online', poll);
    void poll();
    return () => {
      active = false;
      window.removeEventListener('online', poll);
      window.clearTimeout(timer);
      if (channel) void client?.removeChannel(channel);
    };
  }, [accept, code, role, token]);

  return { room, act, connected, problem, offset };
}

export function useServerTime(offset: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 50);
    return () => window.clearInterval(timer);
  }, []);
  return now + offset;
}
