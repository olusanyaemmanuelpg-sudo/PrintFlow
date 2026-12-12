import { useState } from 'react';
import {
  SHOPS,
  FEES,
  NAIRA,
  printPrice,
  bindingPrice,
  deliveryFee,
  specText,
} from './common.jsx';
import { Seg, ShopList } from './components.jsx';

export function Order({ onPaid }) {
  const [specs, setSpecs] = useState({
      color: 1,
      size: 'A4',
      copies: 2,
      bind: 'sp',
      shop: 'moremi',
      mode: 'del',
      host: 'Angola Hall',
      file: 'CSC 402 Seminar.pdf',
    }),
    [sheet, setSheet] = useState(false),
    [status, setStatus] = useState('');
  const shop = SHOPS.find((s) => s.id === specs.shop),
    printing = printPrice(shop, specs),
    binding = bindingPrice(shop, specs),
    delivery = deliveryFee(specs),
    amount = printing + binding + delivery;
  return (
    <section className="view on" id="v-order">
      <div className="pg">
        <div className="wrap">
          <h2>New print order</h2>
          <p className="mute">Prices update as you change your specs.</p>
          <div className="ord">
            <div className="stack">
              <div className="card">
                <h3>
                  <span>1</span>Upload your document
                </h3>
                <label className="drop">
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx"
                    onChange={(e) => {
                      if (e.target.files[0])
                        setSpecs((s) => ({
                          ...s,
                          file: e.target.files[0].name,
                        }));
                    }}
                  />
                  <div className="pdf">PDF</div>
                  <div>
                    <b>{specs.file}</b>
                    <div className="mute" style={{ fontSize: '14px' }}>
                      24 pages detected. Tap to choose a different file.
                    </div>
                  </div>
                </label>
                <p className="note">
                  Only the shop you choose can see your file. It is deleted 24
                  hours after collection.
                </p>
              </div>
              <div className="card">
                <h3>
                  <span>2</span>Choose your specs
                </h3>
                <div className="fld">
                  <b>Print type</b>
                  <Seg
                    dataKey="color"
                    current={specs.color}
                    setSpecs={setSpecs}
                    values={[
                      { value: 0, label: 'Black & white' },
                      { value: 1, label: 'Colour' },
                    ]}
                  />
                </div>
                <div className="fld">
                  <b>Paper size</b>
                  <Seg
                    dataKey="size"
                    current={specs.size}
                    setSpecs={setSpecs}
                    values={[
                      { value: 'A5', label: 'A5' },
                      { value: 'A4', label: 'A4' },
                      { value: 'A3', label: 'A3' },
                    ]}
                  />
                </div>
                <div className="fld">
                  <b>Copies</b>
                  <div className="step">
                    <button
                      onClick={() =>
                        setSpecs((s) => ({
                          ...s,
                          copies: Math.max(1, s.copies - 1),
                        }))
                      }
                    >
                      −
                    </button>
                    <b>{specs.copies}</b>
                    <button
                      onClick={() =>
                        setSpecs((s) => ({
                          ...s,
                          copies: Math.min(50, s.copies + 1),
                        }))
                      }
                    >
                      +
                    </button>
                  </div>
                </div>
                <div className="fld">
                  <b>Binding</b>
                  <Seg
                    dataKey="bind"
                    current={specs.bind}
                    setSpecs={setSpecs}
                    values={[
                      { value: 'no', label: 'None' },
                      { value: 'sp', label: 'Spiral' },
                      { value: 'hd', label: 'Hardcover' },
                    ]}
                  />
                </div>
                <div className="fld">
                  <b>Get it</b>
                  <Seg
                    dataKey="mode"
                    current={specs.mode}
                    setSpecs={setSpecs}
                    values={[
                      { value: 'pick', label: 'Pick up at shop' },
                      { value: 'del', label: 'Deliver to my hostel' },
                    ]}
                  />
                </div>
                {specs.mode === 'del' && (
                  <div className="fld">
                    <b>Deliver to</b>
                    <div>
                      <select
                        value={specs.host}
                        onChange={(e) =>
                          setSpecs((s) => ({ ...s, host: e.target.value }))
                        }
                      >
                        {Object.keys(FEES).map((h) => (
                          <option key={h}>{h}</option>
                        ))}
                      </select>
                      <p className="note">
                        Fee of {NAIRA(delivery)} is included in your Novac
                        payment. Share your 4-digit code only when the documents
                        reach you.
                      </p>
                    </div>
                  </div>
                )}
              </div>
              <div className="card">
                <h3>
                  <span>3</span>Compare and pick a shop
                </h3>
                <ShopList
                  specs={specs}
                  selected={specs.shop}
                  actionable
                  onSelect={(id) => setSpecs((s) => ({ ...s, shop: id }))}
                />
              </div>
            </div>
            <div className="pbar">
              <div>
                <small className="mute">Total</small>
                <b>{NAIRA(amount)}</b>
              </div>
              <button className="btn" onClick={() => setSheet(true)}>
                Pay with Novac
              </button>
            </div>
            <aside className="card sum" aria-label="Order summary">
              <h3>Your order</h3>
              <dl>
                <div>
                  <dt>File</dt>
                  <dd>{specs.file}</dd>
                </div>
                <div>
                  <dt>Specs</dt>
                  <dd>{specText(specs)}</dd>
                </div>
                <div>
                  <dt>Shop</dt>
                  <dd>{shop.n}</dd>
                </div>
                <div>
                  <dt>Printing</dt>
                  <dd>{NAIRA(printing)}</dd>
                </div>
                <div>
                  <dt>Binding</dt>
                  <dd>{binding ? NAIRA(binding) : 'None'}</dd>
                </div>
                <div>
                  <dt>Delivery</dt>
                  <dd>
                    {specs.mode === 'del'
                      ? `${NAIRA(delivery)} to ${specs.host}`
                      : 'Pick up'}
                  </dd>
                </div>
              </dl>
              <div className="tot">
                <span>Total</span>
                <b>{NAIRA(amount)}</b>
              </div>
              <button className="btn w" onClick={() => setSheet(true)}>
                Pay with Novac
              </button>
              <p className="note">
                You’ll get a QR ticket right after payment. The shop starts
                printing only once payment is confirmed.
              </p>
            </aside>
          </div>
        </div>
      </div>
      {sheet && (
        <div
          className="sheet on"
          role="dialog"
          aria-modal="true"
          aria-label="Novac checkout"
        >
          <div className="card">
            <span className="nv-logo">Novac</span>
            <p className="mute" style={{ margin: '14px 0 4px' }}>
              Pay {shop.n}
            </p>
            <div style={{ font: "800 38px 'Bricolage Grotesque'" }}>
              {NAIRA(amount)}
            </div>
            <p className="note" style={{ margin: '6px 0 20px' }}>
              Order PF-0187. Secure checkout is handled by Novac. This screen is
              a design mock-up.
            </p>
            {status === 'verifying' && (
              <div className="ok">Verifying your payment with Novac…</div>
            )}
            {status === 'failed' && (
              <div className="er">
                Payment didn’t go through. You haven’t been charged. Try again.
              </div>
            )}
            <button
              className="btn w"
              disabled={status === 'verifying'}
              onClick={() => {
                setStatus('verifying');
                setTimeout(() => {
                  setSheet(false);
                  setStatus('');
                  onPaid(specs);
                }, 1300);
              }}
            >
              Confirm payment
            </button>
            <button
              className="btn ghost w"
              onClick={() => setSheet(false)}
              style={{ marginTop: '10px' }}
            >
              Cancel
            </button>
            <button
              className="lnk"
              onClick={() => {
                setStatus('verifying');
                setTimeout(() => setStatus('failed'), 1300);
              }}
            >
              Demo: simulate a failed payment
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export default Order;
