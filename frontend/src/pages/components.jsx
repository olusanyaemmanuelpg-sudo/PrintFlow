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
