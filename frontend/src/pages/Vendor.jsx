import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { NAIRA } from './common.jsx';

const PRICE_FIELDS = [
  ['black_white_per_page_kobo', 'Black & white / page'],
  ['colour_per_page_kobo', 'Colour / page'],
  ['spiral_per_copy_kobo', 'Spiral binding / copy'],
  ['hardcover_per_copy_kobo', 'Hardcover / copy'],
];

const NEXT_TRANSITION = {
  paid: 'accepted',
  accepted: 'printing',
  printing: 'ready',
};

const NEXT_LABEL = {
  paid: 'Accept order',
  accepted: 'Start printing',
  printing: 'Mark as ready',
};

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
  const [prices, setPrices] = useState(null);
  const [availability, setAvailability] = useState('offline');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyOrder, setBusyOrder] = useState('');
  const [downloadingOrder, setDownloadingOrder] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadShopData = useCallback(async () => {
    const result = await apiRequest('/shops/me');
    const approvedShop = result.shops.find(
      (item) => item.approval_status === 'approved',
    );
    if (!approvedShop) {
      setShop(null);
      setOrders([]);
      return;
    }
    const [orderResult, priceResult, dashboardResult] = await Promise.all([
      apiRequest(`/shops/${encodeURIComponent(approvedShop.id)}/orders`),
      apiRequest(`/shops/${encodeURIComponent(approvedShop.id)}/prices`),
      apiRequest(`/shops/${encodeURIComponent(approvedShop.id)}/dashboard`),
    ]);
    setShop(approvedShop);
    setOrders(orderResult.orders);
    setDashboard(dashboardResult.dashboard);
    setAvailability(approvedShop.availability_status);
    setPrices(
      Object.fromEntries(
        PRICE_FIELDS.map(([key]) => [
          key,
          priceResult.prices
            ? (Number(priceResult.prices[key]) / 100).toFixed(2)
            : '0.00',
        ]),
      ),
    );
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

  const advanceOrder = async (order) => {
    const status = NEXT_TRANSITION[order.status];
    if (!status || order.payment_status !== 'paid') return;
    setError('');
    setNotice('');
    setBusyOrder(order.id);
    try {
      await apiRequest(`/orders/${encodeURIComponent(order.id)}/transitions`, {
        method: 'POST',
        body: JSON.stringify({ status }),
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
        <div className="pg"><div className="wrap"><div className="card empty">No approved shop is linked to this account yet.</div></div></div>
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
            <div className="card"><span className="mute">Total orders</span><b>{dashboard?.order_count ?? '—'}</b></div>
            <div className="card"><span className="mute">Active orders</span><b>{dashboard?.active_orders ?? '—'}</b></div>
            <div className="card"><span className="mute">Completed</span><b>{dashboard?.completed_orders ?? '—'}</b></div>
            <div className="card"><span className="mute">Paid revenue</span><b>{NAIRA(Number(dashboard?.paid_revenue_kobo || 0) / 100)}</b></div>
          </div>

          <div className="vend">
            <div className="kan">
              {columns.map((column) => {
                const list = orders.filter((order) => orderColumn(order.status) === column.status);
                return (
                  <div className="col" key={column.status}>
                    <h3>{column.title}<span>{list.length}</span></h3>
                    {list.length ? list.map((order) => (
                      <article className="oc" key={order.id}>
                        <b>{order.order_number}</b>
                        <span>{order.fulfillment_mode === 'delivery' ? 'Delivery' : 'Shop pickup'}</span>
                        <span className="mute">{order.status.replaceAll('_', ' ')} · {order.payment_status}</span>
                        <span className="am">{NAIRA(Number(order.total_kobo) / 100)}</span>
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
                        {NEXT_TRANSITION[order.status] && (
                          <button
                            disabled={order.payment_status !== 'paid' || busyOrder === order.id}
                            onClick={() => advanceOrder(order)}
                            title={order.payment_status !== 'paid' ? 'Payment must be confirmed before fulfillment.' : ''}
                          >
                            {busyOrder === order.id ? 'Saving…' : NEXT_LABEL[order.status]}
                          </button>
                        )}
                        {order.payment_status !== 'paid' && <small className="note">Waiting for confirmed payment; do not begin printing.</small>}
                      </article>
                    )) : <div className="empty">Nothing here right now.</div>}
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
        </div>
      </div>
    </section>
  );
}

export default Vendor;
