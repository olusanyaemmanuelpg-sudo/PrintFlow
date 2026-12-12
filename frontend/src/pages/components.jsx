import { SHOPS, NAIRA, total } from './common.jsx'

export function Brand() {
  return (
    <a className="brand" href="#home">
      <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
        <rect width="30" height="30" rx="8" fill="#0F5D3F" />
        <path d="M9 6h8l5 5v13H9z" fill="#fff" />
        <path d="M17 6v5h5" fill="#BFE3D0" />
        <rect x="12" y="15" width="7" height="2" fill="#0F5D3F" />
        <rect x="12" y="19" width="7" height="2" fill="#D6246E" />
      </svg>
      PrintFlow <small>OAU</small>
    </a>
  );
}

export function Seg({ dataKey, values, current, setSpecs }) {
  return (
    <div className="seg">
      {values.map((v) => (
        <button
          type="button"
          key={String(v.value)}
          className={String(current) === String(v.value) ? 'on' : ''}
          onClick={() =>
            setSpecs((s) => ({
              ...s,
              [dataKey]: dataKey === 'color' ? Number(v.value) : v.value,
            }))
          }
        >
          {v.label}
        </button>
      ))}
    </div>
  );
}

export function ShopList({
  specs,
  selected,
  actionable,
  onSelect,
  shops = SHOPS,
}) {
  const totals = shops.map((s) => total(s, specs)),
    mn = Math.min(...totals),
    mt = Math.min(...shops.filter((s) => Number.isFinite(s.t)).map((s) => s.t));
  return (
    <div className="shops">
      {shops.map((s, i) => {
        const Tag = actionable ? 'button' : 'div';
        return (
          <Tag
            key={s.id}
            type={actionable ? 'button' : undefined}
            className={`shop${actionable && selected === s.id ? ' sel' : ''}`}
            onClick={actionable ? () => onSelect(s.id) : undefined}
          >
            <span>
              <b>{s.n}</b>
              {totals[i] === mn && <span className="tag">Cheapest</span>}
              {Number.isFinite(s.t) && s.t === mt && (
                <span className="tag f">Fastest</span>
              )}
            </span>
            <span className="pr">{NAIRA(totals[i])}</span>
            <small>
              {s.l}
              {s.r ? `, rated ${s.r}` : ''}
              {Number.isFinite(s.q) ? `, ${s.q} in queue` : ''}
              {Number.isFinite(s.t) ? `, ready in about ${s.t} min` : ''}
            </small>
          </Tag>
        );
      })}
    </div>
  );
}

export function QR() {
  const rects = [];
  let x = 7;
  for (let i = 0; i < 21; i++)
    for (let j = 0; j < 21; j++) {
      const finder = (i < 7 && j < 7) || (i > 13 && j < 7) || (i < 7 && j > 13);
      let on;
      if (finder) {
        const a = i % 14,
          b = j % 14,
          e = a === 0 || a === 6 || b === 0 || b === 6;
        on = e || (a > 1 && a < 5 && b > 1 && b < 5);
      } else {
        x = (x * 1103515245 + 12345) & 0x7fffffff;
        on = (x >> 8) % 2 === 0;
      }
      if (on)
        rects.push(<rect key={`${i}-${j}`} x={i} y={j} width="1" height="1" />);
    }
  return (
    <svg
      viewBox="0 0 21 21"
      shapeRendering="crispEdges"
      role="img"
      aria-label="QR code for order PF-0187"
      fill="#0B3D2B"
    >
      {rects}
    </svg>
  );
}

export function LiveMap({ label }) {
  return (
    <svg
      className="mp"
      viewBox="0 0 360 200"
      role="img"
      aria-label="Live map of the delivery route"
    >
      <rect className="bg" width="360" height="200" />
      <path
        className="st"
        d="M0 60H360M0 140H360M80 0V200M200 0V200M300 0V200"
        strokeWidth="10"
        fill="none"
      />
      <path
        className="rt"
        d="M40 160C90 160 100 100 160 100S250 50 315 45"
        fill="none"
        strokeWidth="4"
        strokeDasharray="2 8"
        strokeLinecap="round"
      />
      <circle
        cx="40"
        cy="160"
        r="8"
        fill="#fff"
        stroke="#12201A"
        strokeWidth="3"
      />
      <text x="40" y="184" textAnchor="middle">
        Print shop
      </text>
      <rect x="303" y="33" width="24" height="24" rx="6" fill="#D6246E" />
      <text x="315" y="26" textAnchor="middle">
        {label}
      </text>
      <g transform="translate(105 112)">
        <circle r="15" fill="#F5B800" opacity=".35" />
        <circle r="7" fill="#F5B800" stroke="#fff" strokeWidth="2.5" />
      </g>
    </svg>
  );
}
