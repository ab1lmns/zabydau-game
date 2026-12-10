import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import QRCode from 'qrcode';
import type { User } from '@supabase/supabase-js';
import { colorNames, colors, createRoom, errorMessage, guestToken, listHostRooms, publicLink, resultReasons, useRoom, useServerTime, type ArenaSize, type Color, type Player, type Room, type SavedRoom, type Settings } from './room';
import { useMotion } from './motion';
import { gameTitle, Home } from './home';
import { cloudClient, cloudEnabled } from './supabase';
import { Confetti, Garland, Impact, RingBurst, SkidSnow, Snowfall } from './arena-effects';
import './styles.css';

const images = { blue: '/art/goat.png', red: '/art/red.png' };
const defaultSettings: Settings = { duration: 20, arena: 'medium' };

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    trophy: <><path d="M8 4h8v5a4 4 0 0 1-8 0V4Zm4 9v4m-4 3h8M8 6H4v2a3 3 0 0 0 4 3m8-5h4v2a3 3 0 0 1-4 3"/></>,
    snow: <path d="M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7M8 4l4 3 4-3M8 20l4-3 4 3M3 11l4-1-.5-4M21 13l-4 1 .5 4M3 13l4 1-.5 4M21 11l-4-1 .5-4" />,
    screen: <><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></>,
    settings: <><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="currentColor"/><circle cx="15" cy="17" r="2" fill="currentColor"/></>,
    copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></>,
    arrow: <path d="M5 12h14m-6-6 6 6-6 6" />,
    play: <path d="M8 5l12 7-12 7z" fill="currentColor" stroke="none" />,
    signal: <path d="M4 19v-3m5 3v-7m5 7V8m5 11V4" />,
    phone: <><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 17h2M4 7l-2 3m20 4-2 3"/></>,
    people: <><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m1-15a3 3 0 0 1 0 6m2 3a4 4 0 0 1 3 4v2"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function Topbar({ right }: { right?: ReactNode }) {
  return <header className="topbar">
    <a className="brand" href="/"><span className="brand-mark"><Icon name="snow" size={20}/></span>{gameTitle}</a>
    <Garland/>
    {right}
  </header>;
}

function Qr({ code, className = '' }: { code: string; className?: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(publicLink('/join/' + code), { width: 440, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#111b2a', light: '#ffffff' } })
      .then(data => { if (active) setUrl(data); })
      .catch(() => { if (active) setUrl(''); });
    return () => { active = false; };
  }, [code]);
  return <a className={'qr ' + className} href={publicLink('/join/' + code)} aria-label="Открыть страницу игрока">
    {url ? <img src={url} alt="QR-код для входа в игру"/> : <span>Загрузка QR…</span>}
  </a>;
}

function Meter({ power }: { power: number }) {
  return <div className="meter" role="meter" aria-label="Сила" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(power * 100)}>
    <div style={{ width: power * 100 + '%' }}/>
  </div>;
}

function RoundTime({ room, now }: { room: Room; now: number }) {
  const time = room.round ? Math.max(0, Math.ceil((room.round.endsAt - now) / 1000)) : room.settings.duration;
  return <span className="clock">{Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0')}</span>;
}

function Arena({ room, now, projector = false }: { room: Room | null; now: number; projector?: boolean }) {
  const result = room?.round?.result;
  const position = room?.round?.position ?? 0;
  const phase = room?.phase ?? 'lobby';
  const startsAt = room?.round?.startsAt ?? 0;
  const countdown = phase === 'countdown' ? Math.max(1, Math.ceil((startsAt - now) / 1000)) : null;
  const playing = phase === 'playing';
  const go = playing && now - startsAt < 700;
  const power = { blue: room?.players.blue?.power ?? 0, red: room?.players.red?.power ?? 0 };
  const pressure = Math.min(1, Math.abs(power.blue - power.red) * 1.2);
  const contact = Math.min(1, (power.blue + power.red) * .62);
  const ringLoser = result?.reason === 'ring' ? result.winner === 'blue' ? 'red' : 'blue' : null;
  const victoryBurst = result?.winner && room?.round && now - result.at < 4200;

  return <div className={`arena ${phase}${projector ? ' projector-arena' : ''}`} style={{
    '--position': position,
    '--edge-blue': Math.max(0, (-position - .56) / .44),
    '--edge-red': Math.max(0, (position - .56) / .44),
  } as CSSProperties}>
    <div className="arena-image"/>
    <div className="arena-shade"/>
    <Snowfall layer="far"/>
    <div className="ring"><span className="ring-edge blue"/><span className="ring-edge red"/></div>
    <div className="center-line"/>
    {phase === 'lobby' && !projector && <div className="arena-label"><Icon name="snow" size={15}/> ЗИМНЯЯ АРЕНА</div>}
    {room && phase !== 'lobby' && phase !== 'finished' && <div className="scoreboard">
      {colors.map(color => <div className={'score ' + color} key={color}><strong>{room.players[color]?.name}</strong><Meter power={power[color]}/></div>)}
      <div className="match-clock">{phase === 'countdown' ? 'СТАРТ' : <RoundTime room={room} now={now}/>}</div>
    </div>}
    <div className="goat-pair">
      {colors.map(color => {
        const opponent = color === 'blue' ? 'red' : 'blue';
        const recoil = Math.max(0, power[opponent] - power[color]);
        const style = { '--drive': power[color], '--recoil': recoil } as CSSProperties;
        return <div key={color} className={`goat ${color}${result?.winner === color ? ' winner' : ''}${ringLoser === color ? ' ejected' : ''}`} style={style}>
          <div className="goat-shadow"/>
          <div className="goat-pose"><img src={images[color]} alt={colorNames[color] + ' козёл'} draggable="false"/></div>
          {playing && pressure > .1 && <SkidSnow strength={Math.max(pressure * .52, recoil)}/>}
          {room?.players[color] && <span className="goat-name">{room.players[color]?.name}</span>}
        </div>;
      })}
      {go ? <Impact key="first-hit" strength={1} oneShot/> : playing && contact > .27 && <Impact key="pressing" strength={contact}/>}
    </div>
    {ringLoser && <RingBurst key={'burst-' + room?.round?.id} loser={ringLoser}/>}
    <Snowfall layer="near"/>
    {(countdown || go) && <div className={`countdown${go ? ' countdown-go' : ''}`} key={go ? 'go' : countdown}>{go ? 'БОДАЙСЯ!' : countdown}</div>}
    {result && <div className={`result${result.winner ? ' result-win' : ''}`} role="status" key={'result-' + room?.round?.id}>
      <span className="result-icon"><Icon name={result.winner ? 'trophy' : 'snow'} size={24}/></span>
      <h2>{result.winner ? 'Победил ' + room?.players[result.winner]?.name + '!' : 'Ничья!'}</h2>
      <p>{resultReasons[result.reason]}</p>
    </div>}
    {victoryBurst && <Confetti key={'confetti-' + room?.round?.id}/>}
  </div>;
}

function Seat({ color, player, onRelease }: { color: Color; player?: Player | null; onRelease?: () => void }) {
  return <div className={'seat ' + color}>
    <div className="seat-icon"><Icon name="people" size={19}/></div>
    <div className="seat-text"><strong>{player?.name ?? 'Свободное место'}</strong><small>{player ? !player.connected ? 'Нет связи' : player.ready ? 'Готов к старту' : 'Проверяет движение' : colorNames[color] + ' козёл'}</small></div>
    {player && <span className={'status-dot ' + (player.connected && player.ready ? 'on' : '')} />}
    {onRelease && <button className="icon-button release" type="button" title="Освободить место" aria-label={'Освободить место: ' + player?.name} onClick={onRelease}>×</button>}
  </div>;
}

function SettingsFields({ value, onChange, disabled }: { value: Settings; onChange: (settings: Settings) => void; disabled?: boolean }) {
  return <fieldset className="settings-fields" disabled={disabled}>
    <label>Длительность <span className="duration"><input aria-label="Длительность раунда в секундах" type="number" min={5} max={60} value={value.duration || ''} onChange={event => onChange({ ...value, duration: Number(event.target.value) })}/> сек</span></label>
    <label>Размер арены <select value={value.arena} onChange={event => onChange({ ...value, arena: event.target.value as ArenaSize })}>
      <option value="small">Малая</option><option value="medium">Средняя</option><option value="large">Большая</option>
    </select></label>
  </fieldset>;
}

type HostSession = { code: string; token: string };
const phaseNames = { lobby: 'Лобби', countdown: 'Отсчёт', playing: 'Поединок', finished: 'Раунд завершён' };

function HostLayout({ side, children, account }: { side: ReactNode; children: ReactNode; account?: ReactNode }) {
  return <><Topbar right={account ?? <span className="header-label"><Icon name="screen" size={17}/> Режим ведущего</span>}/>
    <main className="host">
      <div className="host-title"><div><h1>{gameTitle}</h1><p>Новогодний поединок для двоих</p></div></div>
      <div className="host-grid"><section className="preview">{children}</section><aside className="host-side">{side}</aside></div>
    </main></>;
}

function HostPreview() {
  return <>
    <div className="panel arena-panel"><Arena room={null} now={0}/></div>
    <div className="seats">{colors.map(color => <Seat color={color} key={color}/>)}</div>
  </>;
}

function Host() {
  return cloudEnabled ? <HostAccount/> : <HostWorkspace/>;
}

function HostAccount() {
  const [user, setUser] = useState<User | null>();
  const [registering, setRegistering] = useState(false);
  const [notice, setNotice] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');
  const { auth } = cloudClient('host');

  useEffect(() => {
    const { data: { subscription } } = auth.onAuthStateChange((_event, session) => {
      setUser(session?.user.email && !session.user.is_anonymous ? session.user : null);
    });
    return () => subscription.unsubscribe();
  }, [auth]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setProblem('');
    setNotice('');
    try {
      const credentials = { email: email.trim(), password };
      if (registering) {
        const { data, error } = await auth.signUp({
          ...credentials,
          options: { emailRedirectTo: publicLink('/host') },
        });
        if (error) throw error;
        if (!data.session) {
          setNotice('Проверь почту. После подтверждения адреса можно войти.');
          setRegistering(false);
        }
      } else {
        const { error } = await auth.signInWithPassword(credentials);
        if (error) throw error;
      }
      setPassword('');
    } catch (cause) {
      setProblem(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  async function logout() {
    setPending(true);
    setProblem('');
    try {
      const { error } = await auth.signOut({ scope: 'local' });
      if (error) throw error;
    } catch (cause) {
      setProblem(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  if (user) return <HostWorkspace key={user.id} owner={user.id} account={<div className="host-account">
    <span className="header-label" title={user.email}>{user.email}</span>
    {problem && <span className="error" role="alert">{problem}</span>}
    <button className="secondary" onClick={logout} disabled={pending}>Выйти</button>
  </div>}/>;

  return <HostLayout side={<form className="panel setup login-form" onSubmit={submit}>
    <span className="panel-icon"><Icon name="people"/></span>
    <h2>{registering ? 'Регистрация ведущего' : 'Вход ведущего'}</h2>
    {user === undefined ? <p role="status">Проверяем сессию…</p> : <>
      <label htmlFor="host-email">Email</label>
      <input id="host-email" type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="username" required/>
      <label htmlFor="host-password">Пароль</label>
      <input id="host-password" type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete={registering ? "new-password" : "current-password"} minLength={registering ? 6 : undefined} required/>
      <button className="primary wide" disabled={pending || !email.trim() || !password}>{pending ? 'Проверяем…' : registering ? 'Создать аккаунт' : 'Войти'}<Icon name="arrow" size={18}/></button>
      <button className="secondary wide" type="button" disabled={pending} onClick={() => {
        setRegistering(value => !value);
        setPassword('');
        setProblem('');
        setNotice('');
      }}>{registering ? 'Уже есть аккаунт' : 'Зарегистрироваться'}</button>
    </>}
    {notice && <p role="status">{notice}</p>}
    {problem && <p className="error" role="alert">{problem}</p>}
  </form>}><HostPreview/></HostLayout>;
}

function HostWorkspace({ owner, account }: { owner?: string; account?: ReactNode }) {
  const storageKey = owner ? 'horns:host-room:' + owner : 'horns:host';
  const [session, setSession] = useState<HostSession | null>(() => {
    try { return JSON.parse(localStorage.getItem(storageKey) ?? 'null') as HostSession | null; } catch { return null; }
  });
  const [settings, setSettings] = useState(defaultSettings);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [rooms, setRooms] = useState<SavedRoom[] | null>(null);
  const [listError, setListError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!owner || session) return;
    let active = true;
    setRooms(null);
    setListError('');
    void listHostRooms().then(data => {
      if (active) setRooms(data);
    }).catch(cause => {
      if (active) setListError(errorMessage(cause));
    });
    return () => { active = false; };
  }, [owner, reload, session]);

  function remember(next: HostSession) {
    localStorage.setItem(storageKey, JSON.stringify(next));
    setSession(next);
  }

  function close() {
    localStorage.removeItem(storageKey);
    setSession(null);
  }

  async function open(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      remember(await createRoom(settings));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  if (session) return <HostRoom session={session} close={close} account={account} canList={Boolean(owner)}/>;
  return <HostLayout account={account} side={<>
    <form className="panel setup" onSubmit={open}>
      <span className="panel-icon"><Icon name="settings"/></span>
      <h2>Новая комната</h2>
      <p>Настрой раунд и пригласи двух игроков по QR-коду.</p>
      <SettingsFields value={settings} onChange={setSettings} disabled={pending}/>
      <button className="primary wide" disabled={pending || Boolean(owner && !rooms) || settings.duration < 5 || settings.duration > 60}>{pending ? 'Создаём…' : 'Создать комнату'}<Icon name="arrow" size={18}/></button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
    {owner && <section className="panel controls saved-rooms">
      <div className="panel-heading"><h2>Мои комнаты</h2></div>
      {listError ? <>
        <p className="error" role="alert">{listError}</p>
        <button className="secondary" onClick={() => setReload(value => value + 1)}>Проверить снова</button>
      </> : !rooms ? <p role="status">Загружаем комнаты…</p> : rooms.length === 0 ? <p>У тебя пока нет комнат.</p> :
        <ul>{rooms.map(room => <li key={room.code}>
          <button className="secondary" onClick={() => remember({ code: room.code, token: '' })}>
            <span className="room-code">{room.code}</span><span>{phaseNames[room.phase]} · {room.duration} с</span><Icon name="arrow" size={15}/>
          </button>
        </li>)}</ul>}
    </section>}
  </>}><HostPreview/></HostLayout>;
}

function HostRoom({ session, close, account, canList }: { session: HostSession; close: () => void; account?: ReactNode; canList: boolean }) {
  const { room, act, connected, problem, offset } = useRoom(session.code, 'host', session.token);
  const now = useServerTime(offset);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<Settings | null>(null);
  const active = room?.phase === 'countdown' || room?.phase === 'playing';
  const ready = colors.every(color => room?.players[color]?.ready);

  async function run(action: string, body?: object) {
    setPending(true);
    setError('');
    try { await act(action, body); } catch (cause) { setError(errorMessage(cause)); } finally { setPending(false); }
  }

  async function copy() {
    const link = publicLink('/join/' + session.code);
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(link);
      else {
        const input = document.createElement('textarea');
        input.value = link;
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.append(input);
        try {
          input.select();
          if (!document.execCommand('copy')) throw new Error();
        } finally { input.remove(); }
      }
      setCopied(true);
      setError('');
    } catch { setError('Скопируй ссылку вручную: ' + link); }
  }

  if (!room) return <HostLayout account={account} side={<div className="panel setup"><h2>{problem || 'Подключаемся…'}</h2><button className="secondary" onClick={close}>{canList ? 'Мои комнаты' : 'К созданию комнаты'}</button></div>}><Arena room={null} now={0}/></HostLayout>;
  const settings = settingsDraft ?? room.settings;

  return <HostLayout account={account} side={<>
    {canList && <button className="secondary wide" onClick={close}>Мои комнаты</button>}
    <div className="panel invite">
      <div className="panel-heading"><h2>Пригласить игроков</h2><span className="room-code">{room.code}</span></div>
      <Qr code={room.code}/>
      <button className="secondary wide" onClick={copy}><Icon name="copy" size={17}/>{copied ? 'Ссылка скопирована' : 'Скопировать ссылку'}</button>
      <a className="secondary wide" href={'/screen/' + room.code} target="_blank" rel="noreferrer"><Icon name="screen" size={17}/>Открыть экран проектора</a>
    </div>
    <div className="panel controls">
      <div className="panel-heading"><h2>Настройки раунда</h2><Icon name="settings" size={18}/></div>
      <form onSubmit={async event => { event.preventDefault(); try { await act('settings', settings); setSettingsDraft(null); setError(''); } catch (cause) { setError(errorMessage(cause)); } }}>
        <SettingsFields value={settings} onChange={setSettingsDraft} disabled={active || !connected || !room.host}/>
        {settingsDraft && !active && <button className="secondary wide" disabled={!connected || settings.duration < 5 || settings.duration > 60}>Сохранить настройки</button>}
      </form>
      {room.host && <div className="round-actions">
        {active ? <button className="danger wide" disabled={pending || !connected} onClick={() => run('abort')}>Прервать раунд</button> : <>
          <button className="primary wide" disabled={pending || !ready || !connected || !!settingsDraft} onClick={() => run('start')}><Icon name="play" size={18}/>{room.phase === 'finished' ? 'Реванш' : 'Начать'}</button>
          {!ready && <small>Оба игрока должны пройти проверку движения</small>}
          {room.phase === 'finished' && <button className="secondary wide" disabled={pending || !connected} onClick={() => run('reset')}>Новая пара</button>}
        </>}
      </div>}
      {(error || !connected || !room.host) && <p className="error" role="alert">{error || (!room.host ? 'Сессия ведущего недоступна' : 'Связь с комнатой потеряна')}</p>}
    </div>
  </>}>
    <div className="panel arena-panel"><Arena room={room} now={now}/></div>
    <div className="seats">{colors.map(color => <Seat key={color} color={color} player={room.players[color]} onRelease={room.host && room.phase === 'lobby' && room.players[color] && connected && !pending ? () => { void run('release', { color }); } : undefined}/>)}</div>
  </HostLayout>;
}

function Projector({ code }: { code: string }) {
  const { room, problem, connected, offset } = useRoom(code, 'screen');
  const now = useServerTime(offset);
  return <main className={'projector ' + (room?.phase === 'lobby' ? 'projector-lobby' : '')}>
    <Arena room={room} now={now} projector/>
    <div className="projector-top"><span className="brand"><span className="brand-mark"><Icon name="snow"/></span>{gameTitle}</span><span className="room-code">{code}</span></div>
    {!room && <div className="projector-message">{problem || 'Подключаемся…'}</div>}
    {room?.phase === 'lobby' && <><div className="projector-invite"><h1>{gameTitle}</h1><Qr code={code}/><p>Отсканируй QR, чтобы играть</p></div><div className="projector-seats">{colors.map(color => <Seat key={color} color={color} player={room.players[color]}/>)}</div></>}
    {room && !connected && <p className="projector-connection" role="status">Переподключение…</p>}
  </main>;
}

function Join({ code }: { code: string }) {
  const [token] = useState(() => cloudEnabled ? '' : guestToken(code));
  const { room, connected, problem, act, offset } = useRoom(code, 'guest', token);
  const now = useServerTime(offset);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const you = room?.you;
  const roundId = room?.round?.id ?? null;
  const demo = new URLSearchParams(window.location.search).has('demo');

  async function join(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError('');
    try { await act('join', { name }); } catch (cause) { setError(errorMessage(cause)); } finally { setPending(false); }
  }

  return <div className="guest"><Snowfall layer="phone"/><Topbar right={<span className="room-code">{code}</span>}/>
    <main className="guest-main">
      {you ? <Controller key={you} room={room} you={you} act={act} connected={connected} now={now} roundId={roundId} demo={demo}/> :
        <form className="panel guest-card" onSubmit={join}>
          <span className="panel-icon"><Icon name="people" size={24}/></span>
          <h1>{gameTitle}</h1>
          {!room ? <p role="status">{problem || 'Подключаемся…'}</p> : room.players.blue && room.players.red ? <p role="status">Оба места заняты</p> : <>
            <p>Введи имя, чтобы занять место на арене.</p>
            <label htmlFor="guest-name">Твоё имя</label>
            <input id="guest-name" value={name} onChange={event => setName(event.target.value)} required maxLength={24} autoComplete="given-name" placeholder="Например, Аян"/>
            <button className="primary wide" disabled={pending || !connected || !name.trim()}>Войти в игру <Icon name="arrow" size={18}/></button>
          </>}
          {error && <p className="error" role="alert">{error}</p>}
        </form>}
    </main>
  </div>;
}

function Controller({ room, you, act, connected, now, roundId, demo }: {
  room: Room; you: Color; act: (action: string, body?: object) => Promise<Room>;
  connected: boolean; now: number; roundId: string | null; demo: boolean;
}) {
  const motion = useMotion(demo);
  const read = useRef(motion.read);
  read.current = motion.read;
  const seq = useRef(Date.now() * 1000);
  const result = room.round?.result;

  useEffect(() => {
    let busy = false;
    const signal = async () => {
      if (busy) return;
      busy = true;
      seq.current = Math.max(seq.current + 1, Date.now() * 1000);
      const { ready, power } = read.current();
      try { await act('signal', { roundId, ready, power: ready ? power : 0, seq: seq.current }); } catch { /* The room polling reports the connection state. */ } finally { busy = false; }
    };
    const timer = window.setInterval(signal, 200);
    document.addEventListener('visibilitychange', signal);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', signal);
    };
  }, [act, roundId]);

  const ready = motion.phase === 'ready';
  const active = room.phase === 'playing';
  const go = active && room.round && now - room.round.startsAt < 700;
  const title = result ? result.winner === null ? 'Ничья!' : result.winner === you ? 'Ты победил!' : 'Ты уступил в этом раунде'
    : room.phase === 'countdown' && room.round ? String(Math.max(1, Math.ceil((room.round.startsAt - now) / 1000)))
      : go ? 'БОДАЙСЯ!' : active ? 'В атаке!' : room.players[you]?.name;
  const hint = result ? resultReasons[result.reason] : motion.phase === 'quiet' ? 'Подержи телефон спокойно' : motion.phase === 'shake' ? (demo ? 'Нажми и удерживай кнопку силы' : 'Коротко потряси телефоном несколько раз')
    : ready ? (active ? 'Тряси телефон, чтобы толкаться сильнее' : 'Готов к старту') : 'Возьми телефон в руку и коротко потряси им, чтобы твой козёл толкался сильнее.';

  return <section className={'panel guest-card controller ' + you}>
    <div className="controller-top"><span className="player-color">{colorNames[you]} козёл</span><span className={'connection ' + (connected ? 'on' : '')}><Icon name="signal" size={14}/>{connected ? 'На связи' : 'Нет связи'}</span></div>
    <div className="guest-goat"><img src={images[you]} alt=""/></div>
    <h1>{title}</h1>
    <p aria-live={active ? 'off' : 'polite'}>{hint}</p>
    <div className="power-label"><span>Сила</span><strong>{Math.round(motion.power * 100)}%</strong></div>
    <Meter power={motion.power}/>
    {['idle', 'error'].includes(motion.phase) && <button className="primary wide" onClick={motion.enable}><Icon name="phone" size={19}/>{motion.phase === 'error' ? 'Повторить проверку' : 'Включить управление'}</button>}
    {motion.message && <p className="error" role="alert">{motion.message}</p>}
    {demo && !['idle', 'error'].includes(motion.phase) && <button className="primary wide demo-control"
      onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); motion.setDemoPower(1); }}
      onPointerUp={() => motion.setDemoPower(0)} onPointerCancel={() => motion.setDemoPower(0)} onLostPointerCapture={() => motion.setDemoPower(0)}
      onKeyDown={event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); motion.setDemoPower(1); } }}
      onKeyUp={() => motion.setDemoPower(0)} onBlur={() => motion.setDemoPower(0)}>Удерживай для толчка</button>}
    {demo && <small className="demo-note">Демонстрация без датчика движения</small>}
  </section>;
}

function App() {
  const path = window.location.pathname.replace(/\/$/, '');
  const match = /^\/(screen|join)\/([a-z2-9]{5})$/i.exec(path);
  if (match) {
    const code = match[2].toUpperCase();
    return match[1].toLowerCase() === 'screen' ? <Projector code={code}/> : <Join code={code}/>;
  }
  if (path === '') return <Home/>;
  if (path === '/host') return <Host/>;
  return <><Topbar/><main className="guest-main"><section className="panel guest-card"><h1>Страница не найдена</h1><a className="primary" href="/host">К экрану ведущего</a></section></main></>;
}

createRoot(document.getElementById('root')!).render(<App/>);
