import { useState } from 'react'
import { NAIRA } from './common.jsx'
import { LiveMap } from './components.jsx'

export function Rider({ userName }) {
  const [online, setOnline] = useState(true),
    [job, setJob] = useState({
      id: '0187',
      shop: 'Moremi Print Hub',
      loc: 'Near Moremi Gate',
      to: 'Angola Hall',
      fee: 300,
      st: 0,
    }),
    [offers, setOffers] = useState([
      {
        id: '0191',
        shop: 'Awolowo Gate Prints',
        to: 'Fajuyi Hall',
        fee: 400,
        km: '1.2 km',
      },
      {
        id: '0192',
        shop: 'Ajose Copy Centre',
        to: 'Mozambique Hall',
        fee: 300,
        km: '0.8 km',
      },
    ]),
    [earned, setEarned] = useState(2100),
    [deliveries, setDeliveries] = useState(6),
    [code, setCode] = useState(''),
    [error, setError] = useState(false),
    [message, setMessage] = useState('');
  const accept = (o) => {
    setJob({ id: o.id, shop: o.shop, loc: '', to: o.to, fee: o.fee, st: 0 });
    setOffers((v) => v.filter((x) => x.id !== o.id));
    setMessage('');
  };
  const confirm = () => {
    if (code === '4821') {
      setEarned((e) => e + job.fee);
      setDeliveries((d) => d + 1);
      setMessage(`Delivered. ${NAIRA(job.fee)} added to today’s earnings.`);
      setJob(null);
      setError(false);
      setCode('');
    } else setError(true);
  };
  return (
    <section className="view on" id="v-rider">
      <div className="pg">
        <div className="wrap">
          <div className="rapp">
            <div className="rh">
              <div>
                <h2 style={{ fontSize: '30px' }}>Hi {userName || 'Tunde'}</h2>
                <p className="mute">Campus rider, OAU</p>
              </div>
              <button
                className="sw"
                role="switch"
                aria-checked={online}
                onClick={() => setOnline((v) => !v)}
              >
                <span />
                <em style={{ fontStyle: 'normal' }}>
                  {online ? 'Online' : 'Offline'}
                </em>
              </button>
            </div>
            <div className="rst">
              <div className="card">
                <span className="mute">Earned today</span>
                <b>{NAIRA(earned)}</b>
              </div>
              <div className="card">
                <span className="mute">Deliveries</span>
                <b>{deliveries}</b>
              </div>
            </div>
            {job ? (
              <div className="card job">
                <div className="jh">
                  <b>PF-{job.id}</b>
                  <span className="tag">You earn {NAIRA(job.fee)}</span>
                </div>
                <ol className="tl" style={{ marginTop: '14px' }}>
                  <li className={job.st ? 'done' : 'cur'}>
                    <span className="d">{job.st ? '✓' : ''}</span>
                    <div>
                      <b>Pick up</b>
                      <small>
                        {job.shop}
                        {job.loc ? `, ${job.loc}` : ''}
                      </small>
                    </div>
                  </li>
                  <li className={job.st ? 'cur' : ''}>
                    <span className="d" />
                    <div>
                      <b>Drop off</b>
                      <small>{job.to}</small>
                    </div>
                  </li>
                </ol>
                {job.st ? (
                  <>
                    <div className="chip">
                      <i />
                      Sharing live location with the student
                    </div>
                    <LiveMap label="Drop-off" />
                    <p
                      className="mute"
                      style={{ fontSize: '14px', marginTop: '12px' }}
                    >
                      Ask the student for their 4-digit delivery code. Demo
                      code: 4821.
                    </p>
                    <input
                      className="cin"
                      inputMode="numeric"
                      maxLength="4"
                      placeholder="••••"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      aria-label="Delivery code"
                    />
                    {error && (
                      <p className="er">
                        That code doesn’t match. Ask the student to check their
                        ticket.
                      </p>
                    )}
                    <button className="btn w" onClick={confirm}>
                      Confirm delivery
                    </button>
                  </>
                ) : (
                  <>
                    <p className="note" style={{ margin: '0 0 12px' }}>
                      Location sharing starts when you pick up the documents and
                      stops at drop-off.
                    </p>
                    <button
                      className="btn w"
                      onClick={() => setJob((j) => ({ ...j, st: 1 }))}
                    >
                      I’ve picked up the documents
                    </button>
                  </>
                )}
              </div>
            ) : (
              <>
                {message && <div className="ok">{message}</div>}
                <div className="card empty">
                  No active delivery. Accept a request below.
                </div>
              </>
            )}
            <h3 style={{ margin: '26px 0 12px' }}>New requests</h3>
            <div className="stack">
              {!online ? (
                <div className="card empty">
                  You’re offline. Go online to get delivery requests.
                </div>
              ) : offers.length ? (
                offers.map((o) => (
                  <div className="card" key={o.id}>
                    <div className="jh">
                      <b style={{ font: "800 24px 'Bricolage Grotesque'" }}>
                        {NAIRA(o.fee)}
                      </b>
                      <span className="mute">{o.km} away</span>
                    </div>
                    <p>
                      {o.shop} to {o.to}
                    </p>
                    <button
                      className="btn w"
                      style={{ marginTop: '12px' }}
                      onClick={() => accept(o)}
                      disabled={Boolean(job)}
                    >
                      {job
                        ? 'Finish current delivery first'
                        : 'Accept delivery'}
                    </button>
                  </div>
                ))
              ) : (
                <div className="card empty">
                  No requests right now. We’ll alert you when one comes in.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default Rider;
