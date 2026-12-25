import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { formatKobo, formatShortDate } from '../banks.js';
import { WithdrawalSection } from './Withdrawals.jsx';

const PRICE_FIELDS = [
  ['black_white_per_page_kobo', 'Black & white / page'],
  ['colour_per_page_kobo', 'Colour / page'],
  ['spiral_per_copy_kobo', 'Spiral binding / copy'],
  ['hardcover_per_copy_kobo', 'Hardcover / copy'],
];

function getNextOrderAction(order) {
  if (order.payment_status !== 'paid') return null;
  if (order.status === 'paid') return { status: 'accepted', label: 'Accept order' };
  if (order.status === 'accepted') return { status: 'printing', label: 'Start printing' };
  if (order.status === 'printing') return { status: 'ready', label: 'Mark as ready' };
  if (order.status === 'ready') {
    return order.fulfillment_mode === 'delivery'
      ? { status: 'handed_to_rider', label: 'Handed to rider' }
      : { status: 'collected', label: 'Mark as collected' };
  }
  return null;
}

const PAST_STATUSES = new Set(['delivered', 'collected', 'cancelled']);

function orderColumn(status) {
  if (['placed', 'paid'].includes(status)) return 0;
  if (['accepted', 'printing'].includes(status)) return 1;
  if (['ready', 'handed_to_rider'].includes(status)) return 2;
  return -1;
}

export function Vendor() {
  const [shop, setShop] = useState(null);
  const [orders, setOrders] = useState([]);
  const [dashboard, setDashboard] = useState(null);
  const [withdrawals, setWithdrawals] = useState([]);
  const [prices, setPrices] = useState(null);
  const [availability, setAvailability] = useState('offline');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyOrder, setBusyOrder] = useState('');
  const [downloadingOrder, setDownloadingOrder] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [seoTitle, setSeoTitle] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');

  const loadShopData = useCallback(async () => {
    const result = await apiRequest('/shops/me');
    const approvedShop = result.shops.find(
      (item) => item.approval_status === 'approved',
    );
    if (!approvedShop) {
      setShop(null);
      setOrders([]);
      setDashboard(null);
      setWithdrawals([]);
      return;
    }
    setShop(approvedShop);
    setAvailability(approvedShop.availability_status);
    setSeoTitle(approvedShop.seo_title || '');
    setSeoDescription(approvedShop.seo_description || '');
    setLatitude(approvedShop.latitude == null ? '' : String(approvedShop.latitude));
    setLongitude(approvedShop.longitude == null ? '' : String(approvedShop.longitude));
    const [orderRes, priceRes, dashboardRes, withdrawalRes] = await Promise.allSettled([
      apiRequest(`/shops/${encodeURIComponent(approvedShop.id)}/orders`),
      apiRequest(`/shops/${encodeURIComponent(approvedShop.id)}/prices`),
      apiRequest(`/shops/${encodeURIComponent(approvedShop.id)}/dashboard`),
      apiRequest(`/shops/${encodeURIComponent(approvedShop.id)}/withdrawals`),
    ]);
    if (orderRes.status === 'fulfilled') setOrders(orderRes.value.orders || []);
    if (dashboardRes.status === 'fulfilled') setDashboard(dashboardRes.value.dashboard || null);
    if (withdrawalRes.status === 'fulfilled') setWithdrawals(withdrawalRes.value.withdrawals || []);
    const priceData = priceRes.status === 'fulfilled' ? priceRes.value.prices : null;
    setPrices(
      Object.fromEntries(
        PRICE_FIELDS.map(([key]) => [
          key,
          priceData ? (Number(priceData[key]) / 100).toFixed(2) : '0.00',
        ]),
      ),
    );
    const failed = [orderRes, priceRes, dashboardRes, withdrawalRes].find(
      (r) => r.status === 'rejected',
    );
    if (failed) {
      setError(
        failed.reason instanceof Error
          ? failed.reason.message
          : 'Some shop data could not be loaded.',
      );
    } else {
      setError('');
    }
  }, []);

  useEffect(() => {
    let active = true;
    loadShopData()
      .catch((requestError) => {
        if (active) {
          setError(requestError instanceof Error ? requestError.message : 'Could not load shop data.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadShopData]);

  const updateAvailability = async () => {
    if (!shop) return;
    const next = availability === 'online' ? 'offline' : 'online';
    setError('');
    setNotice('');
    setSaving(true);
    try {
      await apiRequest(`/shops/${encodeURIComponent(shop.id)}/availability`, {
        method: 'PATCH',
        body: JSON.stringify({ availability_status: next }),
      });
      setAvailability(next);
      setNotice(`Shop is now ${next}.`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not update shop availability.');
    } finally {
      setSaving(false);
    }
  };

  const savePrices = async (event) => {
    event.preventDefault();
    if (!shop || !prices) return;
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const payload = Object.fromEntries(
        PRICE_FIELDS.map(([key]) => {
          const amount = Number(prices[key]);
          if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000) {
            throw new Error('Enter valid non-negative prices in naira.');
          }
          return [key, Math.round(amount * 100)];
        }),
      );
      await apiRequest(`/shops/${encodeURIComponent(shop.id)}/prices`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setNotice('Prices saved. New quotes will use this price version.');
      await loadShopData();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not save prices.');
    } finally {
      setSaving(false);
    }
  };

  const saveShopProfile = async (event) => {
    event.preventDefault();
    if (!shop) return;
    const hasLatitude = latitude.trim() !== '';
    const hasLongitude = longitude.trim() !== '';
    if (hasLatitude !== hasLongitude) {
      setError('Enter both coordinates, or clear both fields.');
      return;
    }
    const coordinates = hasLatitude
      ? { latitude: Number(latitude), longitude: Number(longitude) }
      : { latitude: null, longitude: null };
    if (
      hasLatitude &&
      (!Number.isFinite(coordinates.latitude) ||
        !Number.isFinite(coordinates.longitude) ||
        coordinates.latitude < -90 ||
        coordinates.latitude > 90 ||
        coordinates.longitude < -180 ||
        coordinates.longitude > 180)
    ) {
      setError('Enter valid latitude and longitude coordinates.');
      return;
    }
    setError('');
    setNotice('');
    setProfileSaving(true);
    try {
      const result = await apiRequest(
        `/shops/${encodeURIComponent(shop.id)}/profile`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            seo_title: seoTitle,
            seo_description: seoDescription,
            ...coordinates,
          }),
        },
      );
      setShop((current) => ({ ...current, ...result.shop }));
      setNotice('Public shop profile saved.');
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not save your public shop profile.',
      );
    } finally {
      setProfileSaving(false);
    }
  };

  const captureShopLocation = () => {
    setError('');
    if (!navigator.geolocation) {
      setError('Location services are not available in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLatitude(String(coords.latitude));
        setLongitude(String(coords.longitude));
        setNotice('Location captured. Save your profile to publish this shop pin.');
      },
      (locationError) => {
        setError(
          locationError.code === locationError.PERMISSION_DENIED
            ? 'Allow location access to capture this shop’s pin.'
            : 'Could not get this device’s location. Enter coordinates manually.',
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  const updateOrderStatus = async (order, status, reason) => {
    if (!status) return;
    setError('');
    setNotice('');
    setBusyOrder(order.id);
    try {
      await apiRequest(`/orders/${encodeURIComponent(order.id)}/transitions`, {
        method: 'POST',
        body: JSON.stringify(reason ? { status, reason } : { status }),
      });
      await loadShopData();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not update this order.');
    } finally {
      setBusyOrder('');
    }
  };

  const downloadOrderDocument = async (order) => {
    if (!order.upload_id || order.payment_status !== 'paid') return;
    setError('');
    setNotice('');
    setDownloadingOrder(order.id);
    try {
      const result = await apiRequest(
        `/uploads/${encodeURIComponent(order.upload_id)}/download`,
      );
      window.open(result.download_url, '_blank', 'noopener,noreferrer');
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not download the customer document.',
      );
    } finally {
      setDownloadingOrder('');
    }
  };

  if (loading) {
    return <section className="view on"><div className="pg"><div className="wrap"><p>Loading shop dashboard…</p></div></div></section>;
  }
  if (!shop) {
    return (
      <section className="view on">
        <div className="pg">
          <div className="wrap">
            {error ? (
              <div className="card">
                <p className="er" role="alert">{error}</p>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    setError('');
                    setLoading(true);
                    loadShopData()
                      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load shop data.'))
                      .finally(() => setLoading(false));
                  }}
                >
                  Retry
                </button>
              </div>
            ) : (
              <div className="card empty">No approved shop is linked to this account yet.</div>
            )}
          </div>
        </div>
      </section>
    );
  }

  const columns = [
    { title: 'New orders', status: 0 },
    { title: 'Printing', status: 1 },
    { title: 'Ready to hand over', status: 2 },
  ];

  return (
    <section className="view on" id="v-vendor">
      <div className="pg">
        <div className="wrap">
          <div className="rh">
            <div>
              <h2>{shop.name}</h2>
              <p className="mute">Live shop orders, prices, and availability.</p>
            </div>
            <button
              className="sw"
              role="switch"
              aria-checked={availability === 'online'}
              disabled={saving}
              onClick={updateAvailability}
            >
              <span />
              <em style={{ fontStyle: 'normal' }}>
                {saving ? 'Saving…' : availability === 'online' ? 'Online' : 'Offline'}
              </em>
            </button>
          </div>
          {error && <p className="er" role="alert">{error}</p>}
          {notice && <p className="ok" role="status">{notice}</p>}
          <div className="stats">
            <div className="card">
              <span className="mute">Available balance</span>
              <b>{dashboard ? formatKobo(dashboard.available_balance_kobo) : '—'}</b>
            </div>
            <div className="card">
              <span className="mute">Pending settlement</span>
              <b>{dashboard ? formatKobo(dashboard.pending_balance_kobo) : '—'}</b>
              <small className="mute" style={{ display: 'block', fontSize: 12, marginTop: 2 }}>
                Settles on delivery / pickup
              </small>
            </div>
            <div className="card">
              <span className="mute">Paid print revenue</span>
              <b>{dashboard ? formatKobo(dashboard.paid_revenue_kobo) : '—'}</b>
            </div>
            <div className="card">
              <span className="mute">Active / Completed</span>
              <b>{dashboard ? `${dashboard.active_orders} / ${dashboard.completed_orders}` : '—'}</b>
            </div>
          </div>

          <div className="vend">
            <div className="kan">
              {columns.map((column) => {
                const list = orders.filter((order) => orderColumn(order.status) === column.status);
                return (
                  <div className="col" key={column.status}>
                    <h3>{column.title}<span>{list.length}</span></h3>
                    {list.length ? list.map((order) => {
                      const nextAction = getNextOrderAction(order);
                      const canCancelUnpaid =
                        order.status === 'placed' && order.payment_status !== 'paid';
                      return (
                        <article className="oc" key={order.id}>
                          <b>{order.order_number}</b>
                          <span>{order.fulfillment_mode === 'delivery' ? 'Delivery' : 'Shop pickup'}</span>
                          <span className="mute">{order.status.replaceAll('_', ' ')} · {order.payment_status}</span>
                          <span className="am">
                            {formatKobo(order.subtotal_kobo ?? order.total_kobo)}
                            {Number(order.delivery_fee_kobo) > 0 && (
                              <small className="mute" style={{ display: 'block', fontSize: 12, fontWeight: 500 }}>
                                Print subtotal (+ {formatKobo(order.delivery_fee_kobo)} rider fee)
                              </small>
                            )}
                          </span>
                          {order.payment_status === 'paid' && order.upload_id && (
                            <button
                              type="button"
                              className="btn ghost"
                              disabled={downloadingOrder === order.id}
                              onClick={() => downloadOrderDocument(order)}
                            >
                              {downloadingOrder === order.id
                                ? 'Preparing document…'
                                : 'Download document'}
                            </button>
                          )}
                          {nextAction && (
                            <button
                              type="button"
                              disabled={busyOrder === order.id}
                              onClick={() => updateOrderStatus(order, nextAction.status)}
                            >
                              {busyOrder === order.id ? 'Saving…' : nextAction.label}
                            </button>
                          )}
                          {canCancelUnpaid && (
                            <button
                              type="button"
                              className="btn ghost"
                              disabled={busyOrder === order.id}
                              onClick={() =>
                                updateOrderStatus(
                                  order,
                                  'cancelled',
                                  'Cancelled by print shop while unpaid',
                                )
                              }
                            >
                              {busyOrder === order.id ? 'Cancelling…' : 'Cancel unpaid order'}
                            </button>
                          )}
                          {order.payment_status !== 'paid' && (
                            <small className="note">
                              Waiting for confirmed payment; do not begin printing.
                            </small>
                          )}
                        </article>
                      );
                    }) : <div className="empty">Nothing here right now.</div>}
                  </div>
                );
              })}
            </div>

            <form className="card" onSubmit={savePrices}>
              <h3>My prices</h3>
              <p className="mute" style={{ fontSize: '14px' }}>
                Prices are saved in kobo. Existing quotes keep their original price version.
              </p>
              {PRICE_FIELDS.map(([key, label]) => (
                <div className="pi" key={key}>
                  <label htmlFor={key}>{label} (₦)</label>
                  <input
                    id={key}
                    type="number"
                    min="0"
                    step="0.01"
                    value={prices[key]}
                    onChange={(event) => setPrices((current) => ({
                      ...current,
                      [key]: event.target.value,
                    }))}
                  />
                </div>
              ))}
              <button className="btn w" disabled={saving}>
                {saving ? 'Saving…' : 'Save new price version'}
              </button>
            </form>
          </div>

          <form className="card role" onSubmit={saveShopProfile}>
            <h3>Public shop profile &amp; SEO</h3>
            <p className="mute">
              Add searchable page details and a location pin. Premium billing is not enabled yet.
            </p>
            <div className="pi">
              <label htmlFor="shop-seo-title">Search title (up to 70 characters)</label>
              <input
                id="shop-seo-title"
                maxLength={70}
                value={seoTitle}
                onChange={(event) => setSeoTitle(event.target.value)}
              />
            </div>
            <div className="pi">
              <label htmlFor="shop-seo-description">Search description (up to 160 characters)</label>
              <textarea
                id="shop-seo-description"
                maxLength={160}
                rows={3}
                value={seoDescription}
                onChange={(event) => setSeoDescription(event.target.value)}
              />
            </div>
            <div className="pi">
              <label htmlFor="shop-latitude">Latitude</label>
              <input
                id="shop-latitude"
                type="number"
                min="-90"
                max="90"
                step="any"
                value={latitude}
                onChange={(event) => setLatitude(event.target.value)}
              />
            </div>
            <div className="pi">
              <label htmlFor="shop-longitude">Longitude</label>
              <input
                id="shop-longitude"
                type="number"
                min="-180"
                max="180"
                step="any"
                value={longitude}
                onChange={(event) => setLongitude(event.target.value)}
              />
            </div>
            <div className="row">
              <button type="button" className="btn ghost" onClick={captureShopLocation}>
                Use this device’s location
              </button>
              <button type="submit" className="btn" disabled={profileSaving}>
                {profileSaving ? 'Saving…' : 'Save public profile'}
              </button>
              <a className="btn ghost" href={`#shop?id=${encodeURIComponent(shop.id)}`}>
                Preview public page
              </a>
            </div>
          </form>

          <div className="vend-extra">
            <WithdrawalSection
              title="Withdraw shop earnings"
              subtitle="Print revenue moves to available balance once an order is collected or delivered."
              availableKobo={dashboard?.available_balance_kobo || 0}
              withdrawnKobo={dashboard?.withdrawn_kobo || 0}
              withdrawals={withdrawals}
              endpoint={`/shops/${encodeURIComponent(shop.id)}/withdrawals`}
              onSuccess={loadShopData}
            />

            <div className="card hist-card">
              <h3>Past & completed orders</h3>
              {orders.filter((order) => PAST_STATUSES.has(order.status)).length === 0 ? (
                <p className="mute" style={{ marginTop: 8 }}>
                  Delivered, collected, and cancelled orders will appear here.
                </p>
              ) : (
                <div className="hist-list">
                  {orders
                    .filter((order) => PAST_STATUSES.has(order.status))
                    .map((order) => (
                      <div className="hist-row" key={order.id}>
                        <div className="min-w-0">
                          <div className="hist-top">
                            <b>{order.order_number}</b>
                            <span className="pill">{order.status.replaceAll('_', ' ')}</span>
                          </div>
                          <div className="mute">
                            {order.fulfillment_mode === 'delivery' ? 'Delivery' : 'Shop pickup'}
                            {' · '}
                            {order.payment_status}
                            {order.updated_at || order.created_at
                              ? ` · ${formatShortDate(order.updated_at || order.created_at)}`
                              : ''}
                          </div>
                        </div>
                        <b className="hist-amt">
                          {formatKobo(order.subtotal_kobo ?? order.total_kobo)}
                        </b>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default Vendor;
