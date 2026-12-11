import { useState } from 'react'
import { SHOPS, NAIRA, specText, total } from './common.jsx'
import { QR, LiveMap } from './components.jsx'

export function Ticket({ paidSpecs }) {
  const shop = SHOPS.find((s) => s.id === paidSpecs.shop),
    delivered = paidSpecs.mode === 'del',
    [report, setReport] = useState(false),
    [sent, setSent] = useState(false);
  return (
    <section className="view on" id="v-ticket">
      <div className="pg">
        <div className="wrap">
          <h2>Your order ticket</h2>
          <p className="mute">
            Show the QR code or order number when you collect.
          </p>
          <div className={`tk${delivered ? ' d' : ''}`}>
            <div className="ticket">
              <div className="hd">
                <b>PrintFlow OAU</b>
                <span
                  className="tag"
                  style={{ background: '#fff', color: '#0B3D2B' }}
                >
                  Paid
                </span>
              </div>
              <div className="bd">
                <QR />
                <div className="code">PF-0187</div>
                <div className="mute" style={{ fontSize: '14px' }}>
                  Order number
                </div>
                <div className="perf" style={{ marginTop: '18px' }} />
                <dl>
                  <div>
                    <dt>Shop</dt>
                    <dd>{shop.n}</dd>
                  </div>
                  <div>
                    <dt>File</dt>
                    <dd>{paidSpecs.file}</dd>
                  </div>
                  <div>
                    <dt>Specs</dt>
                    <dd>{specText(paidSpecs)}</dd>
                  </div>
                  <div>
                    <dt>Get it</dt>
                    <dd>
                      {delivered
                        ? `Delivery, ${paidSpecs.host}`
                        : `Pick up, ${shop.l}`}
                    </dd>
                  </div>
                  <div>
                    <dt>Paid via Novac</dt>
                    <dd>{NAIRA(total(shop, paidSpecs))}</dd>
                  </div>
                </dl>
              </div>
            </div>
            <div className="card">
              <h3>Order progress</h3>
              <p className="mute">
                {delivered
                  ? 'Your documents are on the way'
                  : 'Estimated ready time: 12 minutes'}
              </p>
              {delivered && (
                <>
                  <div className="rider">
                    <span className="av">TA</span>
                    <div style={{ flex: 1 }}>
                      <b>Tunde A., campus rider</b>
                      <small>Verified OAU student, rated 4.9</small>
                    </div>
                    <a className="ib" href="tel:+2340000000000">
                      Call
                    </a>
                  </div>
                  <div className="code2">
                    <small>Your delivery code</small>
                    <b>4821</b>
                    <small>Share it only when the documents reach you.</small>
                  </div>
                  <div>
                    <div className="jh" style={{ margin: '6px 0 8px' }}>
                      <b>Live location</b>
                      <span className="tag">Arriving in 14 min</span>
                    </div>
                    <LiveMap label="Your hostel" />
                    <p className="note" style={{ marginBottom: '16px' }}>
                      Illustrated map. Tunde’s phone shares his location only
                      while he is on your delivery.
                    </p>
                  </div>
                </>
              )}
              <ol className="tl">
                <li className="done">
                  <span className="d">✓</span>
                  <div>
                    <b>Payment confirmed</b>
                    <small>2:14 PM, verified with Novac</small>
                  </div>
                </li>
                <li className="done">
                  <span className="d">✓</span>
                  <div>
                    <b>Shop received your order</b>
                    <small>2:14 PM</small>
                  </div>
                </li>
                <li className="cur">
                  <span className="d" />
                  <div>
                    <b>Printing</b>
                    <small>You’re 2nd in the queue</small>
                  </div>
                </li>
                {delivered && (
                  <li>
                    <span className="d" />
                    <div>
                      <b>Rider picks up from shop</b>
                      <small>Tunde A. accepted the delivery</small>
                    </div>
                  </li>
                )}
                <li>
                  <span className="d" />
                  <div>
                    <b>{delivered ? 'On the way' : 'Ready for collection'}</b>
                    <small>
                      {delivered
                        ? `Tunde is bringing it to ${paidSpecs.host}`
                        : 'We’ll notify you'}
                    </small>
                  </div>
                </li>
                <li>
                  <span className="d" />
                  <div>
                    <b>{delivered ? 'Delivered' : 'Collected'}</b>
                    <small>
                      {delivered
                        ? 'You give Tunde your delivery code'
                        : 'Shop scans your QR code'}
                    </small>
                  </div>
                </li>
              </ol>
              <div className="row">
                <a className="btn ghost" href="#order">
                  New order
                </a>
                <button
                  className="btn ghost"
                  onClick={() => {
                    setReport(true);
                    setSent(false);
                  }}
                >
                  Report a problem
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
      {report && (
        <div
          className="sheet on"
          role="dialog"
          aria-modal="true"
          aria-label="Report a problem"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReport(false);
          }}
        >
          <div className="card">
            {sent ? (
              <>
                <h3>Report sent</h3>
                <p className="mute" style={{ margin: '8px 0 16px' }}>
                  Support will call you within 10 minutes. Your order stays
                  active.
                </p>
                <button className="btn w" onClick={() => setReport(false)}>
                  Done
                </button>
              </>
            ) : (
              <>
                <h3>What went wrong?</h3>
                <div
                  className="seg"
                  style={{ flexDirection: 'column', margin: '14px 0' }}
                >
                  {[
                    'Rider can’t find me',
                    'Pages missing or wrong',
                    'Print quality',
                    'Something else',
                  ].map((t) => (
                    <button key={t} onClick={() => setSent(true)}>
                      {t}
                    </button>
                  ))}
                </div>
                <button
                  className="btn ghost w"
                  onClick={() => setReport(false)}
                >
                  Close
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export default Ticket;
