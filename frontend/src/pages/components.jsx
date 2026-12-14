import { SHOPS, NAIRA, total } from './common.jsx';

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
