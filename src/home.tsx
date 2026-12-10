import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Garland, Snowfall } from './arena-effects';

export const gameTitle = 'Новогодняя битва';
const [titleFirst, titleSecond] = gameTitle.split(' ');
const introVersion = 'goats-clashing';
const introSeenKey = 'novogodnyaya-bitva:intro-seen:' + introVersion;
const roomCodePattern = /^[A-Z2-9]{5}$/;

function shouldPlayIntro() {
  try {
    if (sessionStorage.getItem(introSeenKey)) return false;
  } catch {
    // The menu and the intro also work when browser storage is restricted.
  }
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function Intro({ finish }: { finish: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);
  const [needsPlay, setNeedsPlay] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const player = video.current;
    if (!player) return;
    let active = true;
    void player.play().catch(() => { if (active) setNeedsPlay(true); });
    return () => { active = false; };
  }, []);

  function start() {
    void video.current?.play().then(() => setNeedsPlay(false)).catch(() => setNeedsPlay(true));
  }

  function toggleSound() {
    const player = video.current;
    if (!player) return;
    player.muted = !player.muted;
    setMuted(player.muted);
    if (player.paused) start();
  }

  return <main className="game-intro" aria-label="Заставка игры" onKeyDown={event => {
    if (event.key === 'Escape') finish();
  }}>
    <div className="intro-frame">
      <video ref={video} src={'/art/intro.mp4?v=' + introVersion} poster={'/art/intro-poster.jpg?v=' + introVersion} autoPlay muted={muted} playsInline
        preload="auto" onEnded={finish} onError={finish} onPlaying={() => setNeedsPlay(false)}
        onTimeUpdate={({ currentTarget }) => {
          if (Number.isFinite(currentTarget.duration) && currentTarget.duration > 0) {
            setProgress(currentTarget.currentTime / currentTarget.duration);
          }
        }}/>
      {needsPlay && <button className="primary intro-play" onClick={start}><span aria-hidden="true">▶</span> Смотреть интро</button>}
    </div>
    <div className="intro-toolbar">
      <div className="intro-progress" aria-hidden="true"><span style={{ width: progress * 100 + '%' }}/></div>
      <div className="intro-actions">
        <button className="secondary" onClick={toggleSound} aria-pressed={!muted}>{muted ? 'Включить звук' : 'Выключить звук'}</button>
        <button className="primary" onClick={finish}>Пропустить <span aria-hidden="true">→</span></button>
      </div>
    </div>
  </main>;
}

export function Home() {
  const [showIntro, setShowIntro] = useState(shouldPlayIntro);
  const [code, setCode] = useState('');

  function finish() {
    try {
      sessionStorage.setItem(introSeenKey, '1');
    } catch {
      // Finishing still works when browser storage is restricted.
    }
    setShowIntro(false);
  }

  function join(event: FormEvent) {
    event.preventDefault();
    if (roomCodePattern.test(code)) window.location.assign('/join/' + code);
  }

  if (showIntro) return <Intro finish={finish}/>;

  return <main className="game-home">
    <div className="home-landscape" aria-hidden="true"/>
    <Snowfall layer="phone"/>
    <header className="home-header">
      <span className="home-crest" aria-hidden="true">❄</span>
      <Garland/>
      <button className="home-replay" onClick={() => setShowIntro(true)}>
        <span aria-hidden="true">▶</span> Смотреть интро
      </button>
    </header>
    <div className="home-layout">
      <div className="home-art" aria-hidden="true">
        <div className="home-goat home-goat-blue"><img src="/art/goat.png" alt="" /></div>
        <div className="home-goat home-goat-red"><img src="/art/red.png" alt="" /></div>
      </div>
      <section className="home-content">
        <h1><span>{titleFirst}</span> <span>{titleSecond}</span></h1>
        <p>Новогодний поединок для двоих</p>
        <a className="primary home-host" href="/host">Кабинет ведущего <span aria-hidden="true">→</span></a>
        <form className="home-join" onSubmit={join}>
          <label htmlFor="home-room-code">Войти по коду комнаты</label>
          <div className="home-join-fields">
            <input id="home-room-code" value={code} onChange={event => setCode(event.target.value.toUpperCase().replace(/[^A-Z2-9]/g, '').slice(0, 5))}
              placeholder="КОД" autoComplete="off" spellCheck={false} autoCapitalize="characters" enterKeyHint="go"/>
            <button className="secondary" disabled={!roomCodePattern.test(code)}>Войти <span aria-hidden="true">→</span></button>
          </div>
        </form>
      </section>
    </div>
  </main>;
}
