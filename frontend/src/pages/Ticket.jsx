import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { NAIRA } from './common.jsx';

const label = (value) =>
  value
    ? value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
    : 'Unavailable';

export function Ticket({ orderId }) {
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(Boolean(orderId));
  const [report, setReport] = useState(false);

  useEffect(() => {
    let active = true;
    if (!orderId) return undefined;
    apiRequest(`/orders/${encodeURIComponent(orderId)}`)
      .then((result) => {
        if (active) setOrder(result.order);
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load this order.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [orderId]);

  const displayError =
    error ||
    (!orderId ? 'No order was selected. Order checkout is not yet available.' : '');
  const displayOrder = orderId && !loading ? order : null;
  const delivery = order?.fulfillment_mode === 'delivery';
  return (
    <section className="view on" id="v-ticket">
      <div className="pg">
        <div className="wrap">
          <h2>Your order ticket</h2>
          <p className="mute">
            {loading
              ? 'Loading your order…'
              : displayOrder
                ? 'Show your order number when you collect.'
                : 'Order details are loaded securely from PrintFlow.'}
          </p>
          {displayError && (
            <div className="rapp">
              <p className="er" role="alert">{displayError}</p>
              <a className="btn ghost" href="#order">Back to order</a>
            </div>
          )}
          {displayOrder && (
            <div className={`tk${delivery ? ' d' : ''}`}>
              <div className="ticket">
                <div className="hd">
                  <b>PrintFlow OAU</b>
                  <span
                    className="tag"
                    style={{ background: '#fff', color: '#0B3D2B' }}
                  >
                    {label(order.payment_status)}
                  </span>
                </div>
                <div className="bd">
                  <div className="code">{order.order_number}</div>
                  <div className="mute" style={{ fontSize: '14px' }}>
                    Order number
                  </div>
                  <p className="note">
                    QR tickets are not currently provided by the backend.
                  </p>
                  <div className="perf" style={{ marginTop: '18px' }} />
                  <dl>
                    <div>
                      <dt>Status</dt>
                      <dd>{label(order.status)}</dd>
                    </div>
                    <div>
                      <dt>Fulfilment</dt>
                      <dd>{delivery ? 'Delivery' : 'Shop pickup'}</dd>
                    </div>
                    <div>
                      <dt>Total</dt>
                      <dd>{NAIRA(Number(order.total_kobo) / 100)}</dd>
                    </div>
                  </dl>
                  {order.delivery_code && (
                    <div className="code2">
                      <small>Your delivery code</small>
                      <b>{order.delivery_code}</b>
                      <small>Share it only when the documents reach you.</small>
                    </div>
                  )}
                </div>
              </div>
              <div className="card">
                <h3>Order progress</h3>
                <p className="mute">
                  Payment: {label(order.payment_status)} · Order: {label(order.status)}
                </p>
                <ol className="tl">
                  <li className="cur">
                    <span className="d" />
                    <div>
                      <b>{label(order.status)}</b>
                      <small>
                        {order.delivery_status
                          ? `Delivery: ${label(order.delivery_status)}`
                          : 'Latest status from PrintFlow'}
                      </small>
                    </div>
                  </li>
                </ol>
                <div className="row">
                  <a className="btn ghost" href="#order">
                    New order
                  </a>
                  <button className="btn ghost" onClick={() => setReport(true)}>
                    Report a problem
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      {report && (
        <div
          className="sheet on"
          role="dialog"
          aria-modal="true"
          aria-label="Report a problem"
          onClick={(event) => {
            if (event.target === event.currentTarget) setReport(false);
          }}
        >
          <div className="card">
            <h3>Report a problem</h3>
            <p className="mute" style={{ margin: '8px 0 16px' }}>
              Problem reports cannot be submitted because the backend does not
              currently provide a support endpoint.
            </p>
            <button className="btn w" onClick={() => setReport(false)}>
              Close
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export default Ticket;
