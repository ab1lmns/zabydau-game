import { memo, type CSSProperties } from 'react';

const holidayColors = ['#ffeac0', '#ff9fab', '#a2eed6', '#9edaff', '#fff7e9'];
const snowflakes = Array.from({ length: 48 }, (_, index) => ({
  '--x': (index * 31.73 % 108 - 7) + '%',
  '--size': (index < 32 ? 1.4 + index % 4 * .55 : 3 + index % 5 * .85) + 'px',
  '--delay': -(index * 2.17 % 11) + 's',
  '--speed': (index < 32 ? 9 + index % 7 : 5.6 + index % 5) + 's',
  '--drift': (index < 32 ? 10 + index % 9 * 2 : 30 + index % 8 * 3.4) + 'px',
  '--alpha': .3 + index % 6 * .1,
} as CSSProperties));

export const Snowfall = memo(function Snowfall({ layer }: { layer: 'far' | 'near' | 'phone' }) {
  const particles = layer === 'far' ? snowflakes.slice(0, 32)
    : layer === 'near' ? snowflakes.slice(32) : snowflakes.slice(8, 28);
  return <div className={'snow-field snow-' + layer} aria-hidden="true">
    {particles.map((style, index) => <i key={index} style={style}/>)}
  </div>;
});

export function Garland() {
  return <div className="garland" aria-hidden="true">
    {Array.from({ length: 13 }, (_, index) => <i key={index} style={{
      '--bulb': holidayColors[index % holidayColors.length],
      '--sag': Math.sin(index / 12 * Math.PI) * 10 + 'px',
      '--delay': -(index * .71) + 's',
    } as CSSProperties}/>)}
  </div>;
}

export function SkidSnow({ strength }: { strength: number }) {
  return <div className="skid-snow" style={{ '--spray': strength } as CSSProperties} aria-hidden="true">
    {Array.from({ length: 11 }, (_, index) => <i key={index} style={{
      '--x': 17 + index * 6 + '%',
      '--travel': 15 + index % 5 * 7 + 'px',
      '--rise': -7 - index % 4 * 5 + 'px',
      '--delay': -(index % 7) * .115 + 's',
      '--size': 3 + index % 4 * 1.4 + 'px',
    } as CSSProperties}/>)}
  </div>;
}

export function Impact({ strength, oneShot = false }: { strength: number; oneShot?: boolean }) {
  return <div className={'impact' + (oneShot ? ' first-hit' : '')} style={{ '--hit': strength } as CSSProperties} aria-hidden="true">
    <div className="impact-core"/>
    <div className="impact-wave"/>
    {Array.from({ length: 12 }, (_, index) => <i key={index} style={{
      '--angle': index * 30 + index % 3 * 8 + 'deg',
      '--reach': 3.2 + index % 4 * 1.65 + 'cqw',
      '--delay': (oneShot ? index % 4 * .035 : -(index % 4) * .15) + 's',
      '--spark': index % 3 === 0 ? '#ffe2a1' : '#defaff',
    } as CSSProperties}/>)}
  </div>;
}

export function RingBurst({ loser }: { loser: 'blue' | 'red' }) {
  return <div className={'ring-burst ' + loser} aria-hidden="true">
    <div className="ring-burst-cloud"/>
    {Array.from({ length: 15 }, (_, index) => <i key={index} style={{
      '--angle': index * 24 + 'deg',
      '--reach': 4 + index % 5 * 1.9 + 'cqw',
      '--delay': index % 5 * .024 + 's',
      '--size': 3 + index % 4 + 'px',
    } as CSSProperties}/>)}
  </div>;
}

export function Confetti() {
  return <div className="confetti" aria-hidden="true">
    {Array.from({ length: 66 }, (_, index) => <i key={index} style={{
      '--x': index * 43.17 % 103 + '%',
      '--delay': index % 11 * .12 + 's',
      '--speed': 2 + index % 7 * .24 + 's',
      '--turn': 260 + index % 9 * 79 + 'deg',
      '--drift': index % 2 === 0 ? 10 + index % 7 * 5 + 'px' : -10 - index % 7 * 5 + 'px',
      '--piece': holidayColors[index % holidayColors.length],
    } as CSSProperties}/>)}
  </div>;
}
