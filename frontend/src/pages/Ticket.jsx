import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { apiRequest } from '../api.js';
import { NAIRA } from './common.jsx';
import { TrackingMap } from './TrackingMap.jsx';

const label = (value) =>
  value
    ? value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
    : 'Unavailable';

function trackingDestination(destination) {
  if (typeof destination === 'string') return destination;
  return destination?.hostel || destination?.address || 'Delivery';
}

export function Ticket({ orderId }) {
  const [latestOrderId, setLatestOrderId] = useState('');
  const selectedOrderId = orderId || latestOrderId;
  const [order, setOrder] = useState(null);
  const [events, setEvents] = useState([]);
  const [tracking, setTracking] = useState(null);
  const [reports, setReports] = useState([]);
  const [error, setError] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportMessage, setReportMessage] = useState('');

  useEffect(() => {
    let active = true;
    if (orderId) {
      return () => {
        active = false;
      };
    }

    apiRequest('/orders?limit=1')
      .then(({ orders }) => {
        if (!active) return;
        if (!orders?.length) {
          setError('No orders were found for this account.');
          setLoading(false);
          return;
        }
        setLatestOrderId(orders[0].id);
      })
      .catch((requestError) => {
        if (!active) return;
        setError(
          requestError instanceof Error
            ? requestError.message
            : 'Could not find your latest order.',
        );
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [orderId]);

  useEffect(() => {
    let active = true;
    let refreshing = false;
    if (!selectedOrderId) {
      return undefined;
    }

    const load = async (includeReports = false) => {
      if (refreshing) return;
      refreshing = true;
      try {
        let orderResult = await apiRequest(
          `/orders/${encodeURIComponent(selectedOrderId)}`,
        );
        if (
          includeReports &&
          ['pending', 'failed'].includes(orderResult.order.payment_status)
        ) {
          try {
            await apiRequest(
              `/orders/${encodeURIComponent(selectedOrderId)}/payments/verify`,
              { method: 'POST' },
            );
            orderResult = await apiRequest(
              `/orders/${encodeURIComponent(selectedOrderId)}`,
            );
            if (active) setPaymentError('');
          } catch (verificationError) {
            if (active) {
              setPaymentError(
                verificationError instanceof Error
                  ? verificationError.message
                  : 'Payment verification is temporarily unavailable.',
              );
            }
          }
        }
        const [eventResult, reportResult] = await Promise.all([
          apiRequest(`/orders/${encodeURIComponent(selectedOrderId)}/events`),
          includeReports
            ? apiRequest(`/orders/${encodeURIComponent(selectedOrderId)}/reports`)
            : Promise.resolve(null),
        ]);
        const currentOrder = orderResult.order;
        const trackingResult =
          currentOrder.fulfillment_mode === 'delivery' &&
          currentOrder.payment_status === 'paid'
            ? await apiRequest(
                `/orders/${encodeURIComponent(selectedOrderId)}/tracking`,
              )
            : null;
        if (active) {
          setOrder(currentOrder);
          setEvents(eventResult.events);
          if (reportResult) setReports(reportResult.reports);
          setTracking(trackingResult?.tracking || null);
          setError('');
        }
      } catch (requestError) {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load this order.',
          );
        }
      } finally {
        refreshing = false;
        if (active) setLoading(false);
      }
    };

    load(true);
    const timer = window.setInterval(() => load(), 10_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [selectedOrderId]);

  const startPayment = async () => {
    setPaymentBusy(true);
    setPaymentError('');
    try {
      const result = await apiRequest(
        `/orders/${encodeURIComponent(selectedOrderId)}/payments`,
        {
          method: 'POST',
          headers: { 'Idempotency-Key': crypto.randomUUID() },
        },
      );
      if (!result.payment_url) {
        throw new Error('Novac checkout is not ready. Try again shortly.');
      }
      window.location.assign(result.payment_url);
    } catch (requestError) {
      setPaymentError(
        requestError instanceof Error
          ? requestError.message
          : 'Payment checkout could not be started.',
      );
    } finally {
      setPaymentBusy(false);
    }
  };

  const checkPayment = async () => {
    setPaymentBusy(true);
    setPaymentError('');
    try {
      await apiRequest(
        `/orders/${encodeURIComponent(selectedOrderId)}/payments/verify`,
        { method: 'POST' },
      );
      const result = await apiRequest(`/orders/${encodeURIComponent(selectedOrderId)}`);
      setOrder(result.order);
    } catch (requestError) {
      setPaymentError(
        requestError instanceof Error
          ? requestError.message
          : 'Payment verification is temporarily unavailable.',
      );
    } finally {
      setPaymentBusy(false);
    }
  };

  const submitReport = async (event) => {
    event.preventDefault();
    setReportBusy(true);
    setReportMessage('');
    setError('');
    const form = new FormData(event.currentTarget);
    try {
      await apiRequest(`/orders/${encodeURIComponent(selectedOrderId)}/reports`, {
        method: 'POST',
        body: JSON.stringify({
          category: form.get('category'),
          message: form.get('message'),
        }),
      });
      setReportMessage('Your report was sent to PrintFlow support.');
      setReportOpen(false);
      const result = await apiRequest(`/orders/${encodeURIComponent(selectedOrderId)}/reports`);
      setReports(result.reports);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Your report could not be submitted.',
      );
    } finally {
      setReportBusy(false);
    }
  };

  const displayError = error;
  const delivery = order?.fulfillment_mode === 'delivery';
  return (
    <section className="view on" id="v-ticket">
      <div className="pg">
        <div className="wrap">
          <h2>Your order ticket</h2>
          <p className="mute">
            {loading
              ? 'Loading your order…'
              : order
                ? 'Order information and updates are loaded from PrintFlow.'
                : 'Order details are available to the account that placed the order.'}
          </p>
          {displayError && (
            <div className="rapp">
              <p className="er" role="alert">{displayError}</p>
              <a className="btn ghost" href="#order">Back to order</a>
            </div>
          )}
          {order && (
            <div className={`tk${delivery ? ' d' : ''}`}>
              <div className="ticket">
                <div className="hd">
                  <b>PrintFlow OAU</b>
                  <span className="tag" style={{ background: '#fff', color: '#0B3D2B' }}>
                    {label(order.payment_status)}
                  </span>
                </div>
                <div className="bd">
                  <div className="code">{order.order_number}</div>
                  <div className="mute" style={{ fontSize: '14px' }}>Order number</div>
                  {order.delivery_ticket ? (
                    <div className="card" style={{ textAlign: 'center', marginTop: '16px' }}>
                      <p><b>Delivery handoff ticket</b></p>
                      <QRCodeSVG
                        value={order.delivery_ticket.token}
                        size={192}
                        level="M"
                        title="Private delivery handoff QR code"
                      />
                      <p className="note">
                        Show this to your assigned rider at drop-off. It expires
                        {' '}{new Date(order.delivery_ticket.expires_at).toLocaleTimeString()}.
                        Keep it private; the rider must also verify your six-digit delivery code.
                      </p>
                    </div>
                  ) : (
                    <p className="note">
                      A handoff QR appears for a paid delivery after a rider accepts it.
                    </p>
                  )}
                  <div className="perf" style={{ marginTop: '18px' }} />
                  <dl>
                    <div><dt>Shop</dt><dd>{order.shop_name}</dd></div>
                    <div><dt>Status</dt><dd>{label(order.status)}</dd></div>
                    <div><dt>Fulfilment</dt><dd>{delivery ? `Delivery to ${trackingDestination(order.destination)}` : 'Shop pickup'}</dd></div>
                    <div><dt>Total</dt><dd>{NAIRA(Number(order.total_kobo) / 100)}</dd></div>
                  </dl>
                  <div className="note">
                    {order.specs?.page_count} pages · {order.specs?.copies} copies · {order.specs?.paper_size} · {label(order.specs?.print_type)}
                  </div>
                  {order.delivery_code && (
                    <div className="code2">
                      <small>Your delivery code</small>
                      <b>{order.delivery_code}</b>
                      <small>Share it only when the documents reach you.</small>
                    </div>
                  )}
                  {order.payment_status === 'pending' && (
                    <p className="note">
                      Payment is being confirmed by Novac. The shop cannot begin
                      fulfillment until the backend verifies it.
                    </p>
                  )}
                  {order.payment_status === 'unpaid' && (
                    <p className="note">
                      This order is unpaid. The shop cannot begin fulfillment
                      until payment is confirmed.
                    </p>
                  )}
                  {order.payment_status === 'failed' && (
                    <p className="note">
                      Novac did not confirm the previous attempt. Verify its
                      status before starting another payment.
                    </p>
                  )}
                  {order.payment_status === 'refunded' && (
                    <p className="note">
                      This payment was reversed. Contact PrintFlow support
                      before continuing.
                    </p>
                  )}
                  {order.payment_status === 'review_required' && (
                    <p className="note">
                      Payment was received after this order was cancelled.
                      PrintFlow support must review it; no fulfillment was started.
                    </p>
                  )}
                  {paymentError && (
                    <p className="er" role="alert">{paymentError}</p>
                  )}
                  {order.payment_status === 'pending' && (
                    <button
                      className="btn ghost w"
                      type="button"
                      onClick={startPayment}
                      disabled={paymentBusy}
                    >
                      {paymentBusy ? 'Opening checkout…' : 'Continue to payment'}
                    </button>
                  )}
                  {order.payment_status === 'pending' && (
                    <button
                      className="btn ghost w"
                      type="button"
                      onClick={checkPayment}
                      disabled={paymentBusy}
                    >
                      {paymentBusy ? 'Checking…' : 'Check payment status'}
                    </button>
                  )}
                  {['unpaid', 'failed'].includes(order.payment_status) &&
                    order.status !== 'cancelled' && (
                      <button
                        className="btn w"
                        type="button"
                        onClick={startPayment}
                        disabled={paymentBusy}
                      >
                        {paymentBusy ? 'Preparing checkout…' : 'Pay with Novac sandbox'}
                      </button>
                    )}
                </div>
              </div>
              <div className="card">
                <h3>Order progress</h3>
                <ol className="tl">
                  {events.map((event) => (
                    <li className="cur" key={event.id}>
                      <span className="d" />
                      <div>
                        <b>{label(event.new_status)}</b>
                        <small>{new Date(event.created_at).toLocaleString()}</small>
                        {event.reason && <small>{event.reason}</small>}
                      </div>
                    </li>
                  ))}
                </ol>
                {delivery && order.payment_status === 'paid' && (
                  <section aria-label="Delivery tracking">
                    <h3>Delivery tracking</h3>
                    {tracking?.sharing && tracking.location ? (
                      <>
                        <TrackingMap
                          location={tracking.location}
                          destination={order.destination}
                        />
                        <p className="note">
                          Latest location: {Number(tracking.location.latitude).toFixed(5)},
                          {' '}{Number(tracking.location.longitude).toFixed(5)} · updated{' '}
                          {new Date(tracking.location.observed_at).toLocaleTimeString()}
                        </p>
                      </>
                    ) : (
                      <p className="note">
                        {tracking?.sharing
                          ? 'Location sharing is enabled, but no fresh GPS point has arrived yet. The rider needs to allow location access and keep the rider page open. This page checks every 10 seconds.'
                          : 'Live location is not currently being shared.'}
                      </p>
                    )}
                  </section>
                )}
                <div className="row">
                  <a className="btn ghost" href="#order">New order</a>
                  <button className="btn ghost" onClick={() => setReportOpen(true)}>
                    Report a problem
                  </button>
                </div>
                {reportMessage && <p className="ok" role="status">{reportMessage}</p>}
                {reports.length > 0 && (
                  <div className="note">
                    {reports.length} support {reports.length === 1 ? 'report' : 'reports'} submitted.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      {reportOpen && (
        <div
          className="sheet on"
          role="dialog"
          aria-modal="true"
          aria-label="Report a problem"
          onClick={(event) => {
            if (event.target === event.currentTarget && !reportBusy) setReportOpen(false);
          }}
        >
          <form className="card fm" onSubmit={submitReport}>
            <h3>Report a problem</h3>
            <label>
              Category
              <select name="category" defaultValue="order">
                <option value="order">Order</option>
                <option value="payment">Payment</option>
                <option value="printing">Printing</option>
                <option value="delivery">Delivery</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label>
              What happened?
              <textarea name="message" minLength={5} maxLength={2000} required rows={5} />
            </label>
            {error && <p className="er" role="alert">{error}</p>}
            <button className="btn w" disabled={reportBusy}>
              {reportBusy ? 'Sending…' : 'Submit report'}
            </button>
            <button
              className="btn ghost w"
              type="button"
              disabled={reportBusy}
              onClick={() => setReportOpen(false)}
            >
              Close
            </button>
          </form>
        </div>
      )}
    </section>
  );
}

export default Ticket;
