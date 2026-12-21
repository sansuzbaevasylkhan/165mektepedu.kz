import { useEffect, useState } from 'react';

const SNOW = Array.from({ length: 28 }, (_, index) => ({
  id: index,
  left: `${(index * 37 + 5) % 100}%`,
  size: `${2 + (index * 7) % 6}px`,
  duration: `${13 + (index * 11) % 19}s`,
  delay: `${-((index * 5) % 32)}s`,
  drift: `${((index * 13) % 70) - 35}px`,
}));

function kazakhstanDate() {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Almaty', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date()).map(({ type, value }) => [type, value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function isHolidayWindow() {
  const date = kazakhstanDate();
  return date >= '2026-12-21' && date <= '2027-01-10';
}

function HolidayTree({ side }: { side: 'left' | 'right' }) {
  return (
    <div className={`holiday-tree holiday-tree-${side}`} aria-hidden="true">
      <span className="holiday-tree-star">✦</span>
      <span className="holiday-tree-tier tier-one" />
      <span className="holiday-tree-tier tier-two" />
      <span className="holiday-tree-tier tier-three" />
      {[0, 1, 2, 3, 4, 5].map((light) => <i className={`holiday-light light-${light}`} key={light} />)}
      <span className="holiday-tree-trunk" />
      <span className="holiday-gift">🎁</span>
    </div>
  );
}

export function HolidayGreeting() {
  const [active, setActive] = useState(isHolidayWindow);
  useEffect(() => {
    const timer = window.setInterval(() => setActive(isHolidayWindow()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  if (!active) return null;
  return (
    <section className="holiday-greeting" aria-label="Жаңа жылдық құттықтау">
      <span className="holiday-greeting-kicker">165 MEKTEP · 2027</span>
      <h2>🎄 Жаңа жылдарыңызбен!</h2>
      <h3>Қош келдің, 2027 жыл!</h3>
      <p>Жаңа жыл әр шаңыраққа бақыт, береке және жаңа жетістіктер әкелсін!</p>
    </section>
  );
}

export default function HolidayTheme() {
  const [active, setActive] = useState(isHolidayWindow);
  useEffect(() => {
    const timer = window.setInterval(() => setActive(isHolidayWindow()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  if (!active) return null;

  return (
    <div className="holiday-theme" aria-hidden="true">
      <div className="holiday-garland"><span /><span /><span /><span /><span /><span /><span /><span /><span /></div>
      <div className="holiday-snow">
        {SNOW.map((flake) => (
          <i key={flake.id} style={{
            left: flake.left, width: flake.size, height: flake.size,
            animationDuration: flake.duration, animationDelay: flake.delay,
            '--snow-drift': flake.drift,
          } as React.CSSProperties} />
        ))}
      </div>
      <HolidayTree side="left" />
      <HolidayTree side="right" />
      <span className="holiday-santa">🎅</span>
      <span className="holiday-star holiday-star-one">✦</span>
      <span className="holiday-star holiday-star-two">✧</span>
    </div>
  );
}
