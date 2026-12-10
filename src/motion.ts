import { useCallback, useEffect, useRef, useState } from 'react';

type Phase = 'idle' | 'quiet' | 'shake' | 'ready' | 'error';
type Vector = [number, number, number];

function vector(data: DeviceMotionEventAcceleration | null): Vector | null {
  if (!data || data.x === null || data.y === null || data.z === null) return null;
  return [data.x, data.y, data.z].every(Number.isFinite) ? [data.x, data.y, data.z] : null;
}

export function useMotion(demo: boolean) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [power, setPower] = useState(0);
  const [message, setMessage] = useState('');
  const state = useRef({
    phase: 'idle' as Phase, power: 0, received: 0, enabledAt: 0, quietAt: 0, movingMs: 0,
    gravity: null as Vector | null, noise: 0, demoPower: 0, enabled: false,
  });

  const changePhase = useCallback((next: Phase, text = '') => {
    state.current.phase = next;
    setPhase(next);
    setMessage(text);
  }, []);

  const begin = useCallback(() => {
    Object.assign(state.current, {
      power: 0, received: 0, enabledAt: performance.now(), quietAt: 0, movingMs: 0, gravity: null, noise: 0, demoPower: 0, enabled: true,
    });
    setPower(0);
    changePhase('quiet');
  }, [changePhase]);

  const fail = useCallback((message: string) => {
    state.current.enabled = false;
    state.current.power = 0;
    setPower(0);
    changePhase('error', message);
  }, [changePhase]);

  async function enable() {
    if (!demo) {
      if (!window.isSecureContext) return fail('Открой ссылку по HTTPS, чтобы браузер разрешил доступ к датчикам.');
      const sensor = window.DeviceMotionEvent as (typeof DeviceMotionEvent & { requestPermission?: () => Promise<string> }) | undefined;
      if (!sensor) return fail('Браузер или устройство не поддерживает датчик движения.');
      try {
        if (sensor.requestPermission && await sensor.requestPermission() !== 'granted') {
          return fail('Разреши доступ к движению в браузере и повтори проверку.');
        }
      } catch {
        return fail('Не удалось включить доступ к движению. Проверь разрешения сайта.');
      }
    }
    begin();
  }

  useEffect(() => {
    function sample(now: number, amount: number, manual = false) {
      const current = state.current;
      const dt = current.received ? Math.min(60, now - current.received) : 0;
      current.received = now;
      if (current.phase === 'quiet') {
        if (amount > 1.8) {
          current.quietAt = now;
          current.noise = 0;
        } else {
          if (!current.quietAt) current.quietAt = now;
          current.noise = current.noise * 0.95 + amount * 0.05;
          if (now - current.quietAt >= 900) changePhase('shake');
        }
      }

      const normalized = manual ? amount : Math.min(1, Math.max(0, (amount - Math.max(0.85, current.noise + 0.55)) / 7));
      const weight = 1 - Math.exp(-dt / (normalized > current.power ? 80 : 130));
      current.power += (normalized - current.power) * weight;
      if (current.phase === 'shake') {
        if (normalized >= 0.18) current.movingMs += dt;
        if (current.movingMs >= 360) changePhase('ready');
      }
    }

    function motion(event: DeviceMotionEvent) {
      const current = state.current;
      if (demo || !current.enabled || document.hidden) return;
      const now = performance.now();
      const acceleration = vector(event.acceleration);
      const gravityInclusive = vector(event.accelerationIncludingGravity);
      if (acceleration) {
        sample(now, Math.hypot(...acceleration));
      } else if (gravityInclusive) {
        const gravity = current.gravity ?? gravityInclusive;
        const delta = Math.min(60, now - (current.received || now));
        const weight = 1 - Math.exp(-delta / 180);
        const residual = gravityInclusive.map((value, axis) => value - gravity[axis]);
        current.gravity = gravityInclusive.map((value, axis) => value - residual[axis] * (1 - weight)) as Vector;
        // A tilt rotates gravity but barely changes its magnitude.
        const linear = Math.hypot(...residual) * (1 - weight);
        const magnitudeChange = Math.abs(Math.hypot(...gravityInclusive) - Math.hypot(...gravity));
        sample(now, Math.min(linear, magnitudeChange * 2.5 + 0.35));
      }
    }

    function visibility() {
      const current = state.current;
      if (!current.enabled || demo) return;
      if (document.hidden) {
        current.demoPower = 0;
        current.power = 0;
        setPower(0);
        changePhase('quiet');
      } else {
        begin();
      }
    }

    const timer = window.setInterval(() => {
      const current = state.current;
      if (!current.enabled || (document.hidden && !demo)) return;
      const now = performance.now();
      if (demo) sample(now, current.demoPower, true);
      if (now - (current.received || current.enabledAt) > 2400) {
        fail('Датчик не присылает показания. Проверь разрешения и попробуй ещё раз.');
        return;
      }
      if (now - current.received > 100) current.power *= 0.72;
      setPower(current.power);
    }, 50);

    window.addEventListener('devicemotion', motion);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('devicemotion', motion);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [begin, changePhase, demo, fail]);

  return { phase, power, message, enable, setDemoPower: (value: number) => { state.current.demoPower = value; }, read: () => ({ ready: state.current.phase === 'ready' && (demo || !document.hidden), power: state.current.power }) };
}
