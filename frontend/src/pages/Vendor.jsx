import { useState } from 'react'
import { NAIRA } from './common.jsx'

export function Vendor({ shopName }) {
  const initial = [
    {
      id: '0190',
      f: 'Thesis ch1-3.pdf',
      s: 'B&W, A4, ×3, hardcover',
      a: 7800,
      w: 'Tolu A.',
      st: 0,
      d: 'Moremi Hall',
    },
    {
      id: '0189',
      f: 'GST 112 Notes.pdf',
      s: 'B&W, A4, ×1',
      a: 480,
      w: 'Chidi E.',
      st: 0,
    },
    {
      id: '0188',
      f: 'Poster A3.pdf',
      s: 'Colour, A3, ×2',
      a: 1920,
      w: 'Amaka O.',
      st: 0,
    },
    {
      id: '0187',
      f: 'CSC 402 Seminar.pdf',
      s: 'Colour, A4, ×2, spiral',
      a: 6560,
      w: 'You',
      st: 1,
      d: 'Angola Hall',
    },
    {
      id: '0186',
      f: 'Lab report.docx',
      s: 'B&W, A4, ×2, spiral',
      a: 1760,
      w: 'Seun B.',
      st: 1,
      d: 'Fajuyi Hall',
    },
    {
      id: '0185',
      f: 'Project proposal.pdf',
      s: 'Colour, A4, ×1',
      a: 2880,
      w: 'Bisi K.',
      st: 2,
    },
  ];
  const [orders, setOrders] = useState(initial),
    [online, setOnline] = useState(false),
    [deliveryType, setDeliveryType] = useState('own'),
    [saved, setSaved] = useState(false);
  const labels = ['New orders', 'Printing', 'Ready to hand over'],
    buttons = ['Start printing', 'Mark as ready', 'Confirm pickup'];
  const advance = (id) =>
    setOrders((list) =>
      list.flatMap((o) =>
        o.id !== id ? [o] : o.st + 1 > 2 ? [] : [{ ...o, st: o.st + 1 }],
      ),
    );
  const counts = [0, 1, 2].map((k) => orders.filter((o) => o.st === k).length);
  return (
    <section className="view on" id="v-vendor">
      <div className="pg">
        <div className="wrap">
          <div className="rh">
            <div>
              <h2>{shopName || 'Moremi Print Hub'}</h2>
              <p className="mute">Today’s orders and prices.</p>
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
          <div className="ok">
            {online
              ? 'You’re online. Students can see and compare your prices.'
              : 'You’re offline. Students can’t see your shop yet. Check your prices, then go online.'}
          </div>
          <div className="stats">
            <div className="card">
              <span className="mute">New orders</span>
              <b>{counts[0]}</b>
            </div>
            <div className="card">
              <span className="mute">Printing</span>
              <b>{counts[1]}</b>
            </div>
            <div className="card">
              <span className="mute">Ready to hand over</span>
              <b>{counts[2]}</b>
            </div>
            <div className="card">
              <span className="mute">Paid today</span>
              <b>{NAIRA(orders.reduce((a, o) => a + o.a, 0))}</b>
            </div>
          </div>
          <div className="vend">
            <div className="kan">
              {[0, 1, 2].map((column) => {
                const list = orders.filter((o) => o.st === column);
                return (
                  <div className="col" key={column}>
                    <h3>
                      {labels[column]}
                      <span>{list.length}</span>
                    </h3>
                    {list.length ? (
                      list.map((o) => (
                        <div className="oc" key={o.id}>
                          <b>
                            PF-{o.id}, {o.w}
                          </b>
                          <span>{o.f}</span>
                          <span className="mute">{o.s}</span>
                          <span className="am">{NAIRA(o.a)} paid</span>
                          <span>
                            {o.d ? (
                              <span className="tag f">Deliver to {o.d}</span>
                            ) : (
                              <span className="tag">Pickup</span>
                            )}
                          </span>
                          <button onClick={() => advance(o.id)}>
                            {column === 2 && o.d
                              ? 'Hand to rider'
                              : buttons[column]}
                          </button>
                        </div>
                      ))
                    ) : (
                      <div className="empty">Nothing here right now.</div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="card">
              <h3>My prices</h3>
              <p className="mute" style={{ fontSize: '14px' }}>
                Per page, in naira. Students see these when comparing.
              </p>
              <div className="pi">
                <label htmlFor="p1">Black &amp; white</label>
                <input id="p1" defaultValue="20" />
              </div>
              <div className="pi">
                <label htmlFor="p2">Colour</label>
                <input id="p2" defaultValue="120" />
              </div>
              <div className="pi">
                <label htmlFor="p3">Spiral binding</label>
                <input id="p3" defaultValue="400" />
              </div>
              <div className="pi">
                <label htmlFor="p4">Hardcover</label>
                <input id="p4" defaultValue="2000" />
              </div>
              <div
                className="pi"
                style={{ gridTemplateColumns: '1fr', marginTop: '18px' }}
              >
                <b>Who delivers for you?</b>
                <div className="seg">
                  <button
                    className={deliveryType === 'own' ? 'on' : ''}
                    onClick={() => setDeliveryType('own')}
                  >
                    My own runner
                  </button>
                  <button
                    className={deliveryType === 'net' ? 'on' : ''}
                    onClick={() => setDeliveryType('net')}
                  >
                    Campus riders
                  </button>
                </div>
                <span className="mute">
                  Students pay a hostel delivery fee on top of printing. It goes
                  to whoever delivers.
                </span>
              </div>
              <button
                className="btn w"
                onClick={() => {
                  setSaved(true);
                  setTimeout(() => setSaved(false), 1600);
                }}
                style={{ marginTop: '16px' }}
              >
                {saved ? 'Prices saved' : 'Save prices'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default Vendor;
