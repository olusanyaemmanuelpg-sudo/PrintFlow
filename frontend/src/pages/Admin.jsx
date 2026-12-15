import { useCallback, useEffect, useState } from 'react';
import { NAIRA } from './common.jsx';
import { apiRequest } from '../api.js';

const koboMoney = (value) => NAIRA(Number(value || 0) / 100);
const label = (value) =>
  value
    ? value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
    : 'Unavailable';
const dateLabel = (value, options = { month: 'short', day: 'numeric' }) =>
  new Intl.DateTimeFormat('en-NG', options).format(
    new Date(value.includes('T') ? value : `${value}T12:00:00`),
  );
const roleLabels = {
  student: 'Student',
  rider: 'Rider',
  shop_owner: 'Print shop',
  staff: 'Staff',
  administrator: 'Administrator',
  reviewer: 'Application reviewer',
  support: 'Support specialist',
};

function Overview() {
  const [analytics, setAnalytics] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiRequest('/admin/analytics')
      .then(({ analytics: result }) => {
        if (active) setAnalytics(result);
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load analytics.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <div className="card empty">Loading live analytics…</div>;
  if (error) return <p className="er" role="alert">{error}</p>;
  if (!analytics) return <div className="card empty">Analytics are unavailable.</div>;

  const { summary, daily, shops } = analytics;
  const maxCount = Math.max(1, ...daily.map((day) => day.order_count));
  const completionRate = summary.order_count
    ? Math.round((summary.completed_orders / summary.order_count) * 100)
    : 0;

  return (
    <>
      <div className="admin-metrics">
        <article className="card admin-metric">
          <span className="mute">All orders</span><strong>{summary.order_count}</strong>
          <small>{summary.unpaid_orders} unpaid</small>
        </article>
        <article className="card admin-metric">
          <span className="mute">Active orders</span><strong>{summary.active_orders}</strong>
          <small>Awaiting fulfillment</small>
        </article>
        <article className="card admin-metric">
          <span className="mute">Verified paid order value</span>
          <strong>{koboMoney(summary.verified_paid_order_value_kobo)}</strong>
          <small>{summary.paid_orders} paid orders</small>
        </article>
        <article className="card admin-metric">
          <span className="mute">Completed orders</span><strong>{summary.completed_orders}</strong>
          <small>{completionRate}% of all orders</small>
        </article>
      </div>

      <div className="admin-analytics-grid">
        <section className="card admin-analytics">
          <div className="admin-section-heading">
            <div><p className="admin-eyebrow">ACTIVITY</p><h3>Orders over 7 days</h3></div>
            <span className="mute">Live PostgreSQL data</span>
          </div>
          <div className="admin-chart" role="img" aria-label="Daily order counts for the last seven days">
            {daily.map((day) => (
              <div className="admin-chart-day" key={String(day.day)}>
                <span className="admin-chart-count">{day.order_count}</span>
                <div className="admin-chart-track">
                  <i style={{ height: `${Math.max(8, (day.order_count / maxCount) * 100)}%` }} />
                </div>
                <span>{dateLabel(String(day.day), { weekday: 'short' })}</span>
              </div>
            ))}
          </div>
          <div className="admin-chart-legend">
            <span>Verified paid order value</span>
            <strong>
              {koboMoney(
                daily.reduce(
                  (sum, day) => sum + Number(day.verified_paid_order_value_kobo),
                  0,
                ),
              )}
            </strong>
          </div>
        </section>
        <section className="card admin-analytics">
          <div className="admin-section-heading">
            <div><p className="admin-eyebrow">SHOPS</p><h3>Order volume</h3></div>
          </div>
          <div className="admin-shop-rank">
            {shops.map((shop) => (
              <div key={shop.shop_id}>
                <span>{shop.shop_name}</span>
                <strong>{shop.order_count} {shop.order_count === 1 ? 'order' : 'orders'}</strong>
              </div>
            ))}
            {!shops.length && <p className="mute">No shop orders yet.</p>}
          </div>
        </section>
      </div>
      <p className="note">
        Only provider-verified paid orders are included in paid-order value. This dashboard does not initiate or reconcile payments.
      </p>
    </>
  );
}

function UsersView() {
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('all');
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [selectedUser, setSelectedUser] = useState(null);
  const limit = 25;

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      const params = new URLSearchParams({
        limit: String(limit),
        offset: String(offset),
      });
      if (search.trim()) params.set('search', search.trim());
      if (role !== 'all') params.set('role', role);
      try {
        const result = await apiRequest(`/admin/users?${params}`);
        if (active) {
          setUsers(result.users);
          setTotal(result.pagination.total);
          setSelectedUser(null);
        }
      } catch (requestError) {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load users.',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [limit, offset, refreshVersion, role, search]);

  if (selectedUser) {
    return (
      <UserDetails
        user={selectedUser}
        onBack={() => setSelectedUser(null)}
      />
    );
  }

  return (
    <section className="admin-panel">
      {error && <p className="er" role="alert">{error}</p>}
      <div className="admin-toolbar">
        <label className="admin-search">
          <span className="sr-only">Search users</span>
          <input
            value={search}
            onChange={(event) => {
              setOffset(0);
              setSearch(event.target.value);
            }}
            placeholder="Search name, email, phone or matric number"
          />
        </label>
        <label className="admin-filter">
          <span className="sr-only">Filter users by role</span>
          <select
            value={role}
            onChange={(event) => {
              setOffset(0);
              setRole(event.target.value);
            }}
          >
            <option value="all">All roles</option>
            <option value="student">Student</option>
            <option value="rider">Rider</option>
            <option value="shop_owner">Print shop</option>
            <option value="staff">Staff</option>
          </select>
        </label>
        <button
          className="btn ghost admin-small-btn"
          onClick={() => setRefreshVersion((version) => version + 1)}
          disabled={loading}
        >
          Refresh
        </button>
      </div>
      <p className="note">
        {loading
          ? 'Loading registered users…'
          : `${total} ${total === 1 ? 'user' : 'users'} found`}
      </p>
      <div className="admin-user-list">
        {users.map((user) => {
          const initials = user.full_name
            .split(' ')
            .map((part) => part[0])
            .join('')
            .slice(0, 2);
          return (
            <article className="admin-user-row" key={user.id}>
              <div className="admin-user-identity">
                <span className="av2">{initials}</span>
                <div>
                  <strong>{user.full_name}</strong>
                  <span>{user.email}</span>
                  <span>{user.phone || 'No phone number'}</span>
                </div>
              </div>
              <div className="admin-user-roles">
                {user.roles.map((item) => (
                  <span className="admin-role-chip" key={item}>
                    {roleLabels[item] || item}
                  </span>
                ))}
              </div>
              <div className="admin-user-orders">
                <strong>{user.phone_verified_at ? 'Verified' : 'Unverified'}</strong>
                <span>Phone · Joined {dateLabel(user.created_at)}</span>
              </div>
              <button
                className="btn ghost admin-small-btn"
                onClick={() => setSelectedUser(user)}
              >
                View details
              </button>
            </article>
          );
        })}
        {!loading && !users.length && (
          <div className="card empty">No users match those filters.</div>
        )}
      </div>
      <div className="row" style={{ justifyContent: 'space-between', marginTop: '14px' }}>
        <button
          className="btn ghost"
          onClick={() => setOffset((current) => Math.max(0, current - limit))}
          disabled={loading || offset === 0}
        >
          Previous
        </button>
        <span className="note">
          {total ? `${offset + 1}–${Math.min(offset + limit, total)} of ${total}` : '0 users'}
        </span>
        <button
          className="btn ghost"
          onClick={() => setOffset((current) => current + limit)}
          disabled={loading || offset + limit >= total}
        >
          Next
        </button>
      </div>
    </section>
  );
}

function OrdersView() {
  const [orders, setOrders] = useState([]);
  const [status, setStatus] = useState('all');
  const [paymentStatus, setPaymentStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [orderHistory, setOrderHistory] = useState(null);
  const [historyError, setHistoryError] = useState('');
  const limit = 25;

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      const params = new URLSearchParams({
        limit: String(limit),
        offset: String(offset),
      });
      if (search.trim()) params.set('search', search.trim());
      if (status !== 'all') params.set('status', status);
      if (paymentStatus !== 'all') params.set('payment_status', paymentStatus);
      try {
        const result = await apiRequest(`/admin/orders?${params}`);
        if (active) {
          setOrders(result.orders);
          setTotal(result.pagination.total);
        }
      } catch (requestError) {
        if (active) {
          setError(requestError instanceof Error ? requestError.message : 'Could not load orders.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [limit, offset, paymentStatus, refreshVersion, search, status]);

  useEffect(() => {
    if (!selectedOrderId) return undefined;
    let active = true;
    apiRequest(`/admin/orders/${encodeURIComponent(selectedOrderId)}`)
      .then(({ order }) => {
        if (active) setOrderHistory(order);
      })
      .catch((requestError) => {
        if (active) {
          setHistoryError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load order history.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, [selectedOrderId]);

  if (selectedOrderId) {
    return (
      <section className="admin-panel">
        <button className="btn ghost admin-back" onClick={() => setSelectedOrderId('')}>
          ← All orders
        </button>
        {historyError && <p className="er" role="alert">{historyError}</p>}
        {!orderHistory && !historyError && <div className="card empty">Loading order history…</div>}
        {orderHistory && (
          <article className="card">
            <p className="admin-eyebrow">ORDER HISTORY</p>
            <h3>{orderHistory.order_number}</h3>
            <p>
              {orderHistory.user_name} · {orderHistory.user_email} · {orderHistory.shop_name}
            </p>
            <p className="note">
              {label(orderHistory.status)} · {label(orderHistory.payment_status)} ·
              {' '}{koboMoney(orderHistory.total_kobo)} ·
              {' '}{dateLabel(orderHistory.created_at, { year: 'numeric', month: 'short', day: 'numeric' })}
            </p>
            <p>
              {orderHistory.specs?.page_count} pages · {orderHistory.specs?.copies} copies ·
              {' '}{orderHistory.specs?.paper_size} · {label(orderHistory.specs?.print_type)}
            </p>
            <h4>Status events</h4>
            {orderHistory.events.length ? (
              <ol className="tl">
                {orderHistory.events.map((event) => (
                  <li className="cur" key={event.id}>
                    <span className="d" />
                    <div>
                      <b>{label(event.new_status)}</b>
                      <small>{new Date(event.created_at).toLocaleString()}</small>
                      {event.reason && <small>{event.reason}</small>}
                      {event.actor_user_id && <small>Actor {event.actor_user_id}</small>}
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mute">No status changes recorded.</p>
            )}
            <p className="note">
              This view is read-only. Payment and fulfillment state must only change through authorized workflows.
            </p>
          </article>
        )}
      </section>
    );
  }

  return (
    <section className="admin-panel">
      {error && <p className="er" role="alert">{error}</p>}
      <div className="admin-toolbar">
        <label className="admin-search">
          <span className="sr-only">Search orders</span>
          <input
            value={search}
            onChange={(event) => {
              setOffset(0);
              setSearch(event.target.value);
            }}
            placeholder="Search order, student, email or shop"
          />
        </label>
        <label className="admin-filter">
          <span className="sr-only">Filter orders by status</span>
          <select value={status} onChange={(event) => { setOffset(0); setStatus(event.target.value); }}>
            <option value="all">All order statuses</option>
            {['placed', 'paid', 'accepted', 'printing', 'ready', 'handed_to_rider', 'delivered', 'collected', 'cancelled'].map((value) => (
              <option value={value} key={value}>{label(value)}</option>
            ))}
          </select>
        </label>
        <label className="admin-filter">
          <span className="sr-only">Filter orders by payment status</span>
          <select value={paymentStatus} onChange={(event) => { setOffset(0); setPaymentStatus(event.target.value); }}>
            <option value="all">All payment states</option>
            {['unpaid', 'pending', 'paid', 'failed', 'refunded', 'review_required'].map((value) => (
              <option value={value} key={value}>{label(value)}</option>
            ))}
          </select>
        </label>
        <button className="btn ghost admin-small-btn" onClick={() => setRefreshVersion((v) => v + 1)} disabled={loading}>
          Refresh
        </button>
      </div>
      <p className="note">{loading ? 'Loading orders…' : `${total} ${total === 1 ? 'order' : 'orders'} found`}</p>
      <div className="admin-order-list">
        {orders.map((order) => (
          <article className="admin-order" key={order.id}>
            <div className="admin-order-top">
              <div>
                <strong>{order.order_number}</strong>
                <span className={`admin-status ${order.status}`}>{label(order.status)}</span>
                <span className="admin-role-chip">{label(order.payment_status)}</span>
              </div>
              <strong>{koboMoney(order.total_kobo)}</strong>
            </div>
            <div className="admin-order-meta">
              <span><b>Student</b> {order.user_name} · {order.user_email}</span>
              <span><b>Shop</b> {order.shop_name}</span>
              <span><b>Rider</b> {order.rider_name || 'Not assigned'}</span>
              <span><b>Date</b> {dateLabel(order.created_at, { year: 'numeric', month: 'short', day: 'numeric' })}</span>
            </div>
            <button
              className="btn ghost admin-small-btn"
              onClick={() => {
                setOrderHistory(null);
                setHistoryError('');
                setSelectedOrderId(order.id);
              }}
            >
              View order history
            </button>
          </article>
        ))}
        {!loading && !orders.length && <div className="card empty">No orders match those filters.</div>}
      </div>
      <div className="row" style={{ justifyContent: 'space-between', marginTop: '14px' }}>
        <button className="btn ghost" onClick={() => setOffset((value) => Math.max(0, value - limit))} disabled={loading || offset === 0}>Previous</button>
        <span className="note">{total ? `${offset + 1}–${Math.min(offset + limit, total)} of ${total}` : '0 orders'}</span>
        <button className="btn ghost" onClick={() => setOffset((value) => value + limit)} disabled={loading || offset + limit >= total}>Next</button>
      </div>
    </section>
  );
}

function SupportView() {
  const [reports, setReports] = useState([]);
  const [filter, setFilter] = useState('open');
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [notes, setNotes] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const limit = 25;

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (filter !== 'all') params.set('status', filter);
    apiRequest(`/admin/support/reports?${params}`)
      .then((result) => {
        if (!active) return;
        setReports(result.reports);
        setTotal(result.pagination.total);
        setError('');
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load reports.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filter, limit, offset, refreshVersion]);

  const updateReport = async (report, status) => {
    setError('');
    setNotice('');
    setBusyId(report.id);
    try {
      await apiRequest(`/admin/support/reports/${encodeURIComponent(report.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          resolution_note: notes[report.id] || '',
        }),
      });
      setNotice(`Report ${status.replaceAll('_', ' ')}.`);
      setLoading(true);
      setRefreshVersion((version) => version + 1);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not update this report.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <section className="admin-panel">
      <div className="row">
        <label>
          Report status
          <select
            value={filter}
            onChange={(event) => {
              const nextFilter = event.target.value;
              if (nextFilter !== filter) {
                setOffset(0);
                setError('');
                setLoading(true);
                setFilter(nextFilter);
              }
            }}
          >
            <option value="open">Open</option>
            <option value="in_progress">In progress</option>
            <option value="resolved">Resolved</option>
            <option value="all">All reports</option>
          </select>
        </label>
        <button
          className="btn ghost"
          onClick={() => {
            setError('');
            setLoading(true);
            setRefreshVersion((version) => version + 1);
          }}
          disabled={loading}
        >
          Refresh
        </button>
      </div>
      {error && <p className="er" role="alert">{error}</p>}
      {notice && <p className="ok" role="status">{notice}</p>}
      <p className="note">{loading ? 'Loading support reports…' : `${total} reports found`}</p>
      {reports.map((report) => (
        <article className="card" key={report.id}>
          <div className="jh">
            <b>{report.order_number} · {label(report.category)}</b>
            <span className="tag">{label(report.status)}</span>
          </div>
          <p className="mute">{report.user_name} · {report.user_email} · {report.shop_name}</p>
          <p>{report.message}</p>
          <p className="note">Order {label(report.order_status)} · {label(report.payment_status)} · {new Date(report.created_at).toLocaleString()}</p>
          {report.resolution_note && <p className="note">Resolution: {report.resolution_note}</p>}
          {report.status !== 'resolved' && (
            <>
              <label>
                Resolution note (required to resolve)
                <input
                  maxLength="1000"
                  value={notes[report.id] || ''}
                  onChange={(event) => setNotes((current) => ({ ...current, [report.id]: event.target.value }))}
                />
              </label>
              <div className="row">
                {report.status === 'open' && (
                  <button className="btn ghost" disabled={busyId === report.id} onClick={() => updateReport(report, 'in_progress')}>
                    Take report
                  </button>
                )}
                <button className="btn" disabled={busyId === report.id || (notes[report.id] || '').trim().length < 5} onClick={() => updateReport(report, 'resolved')}>
                  Resolve report
                </button>
              </div>
            </>
          )}
        </article>
      ))}
      {!loading && !reports.length && <div className="card empty">No support reports match this filter.</div>}
      <div className="row" style={{ justifyContent: 'space-between', marginTop: '14px' }}>
        <button className="btn ghost" onClick={() => { setOffset((value) => Math.max(0, value - limit)); setLoading(true); }} disabled={loading || offset === 0}>Previous</button>
        <span className="note">{total ? `${offset + 1}–${Math.min(offset + limit, total)} of ${total}` : '0 reports'}</span>
        <button className="btn ghost" onClick={() => { setOffset((value) => value + limit); setLoading(true); }} disabled={loading || offset + limit >= total}>Next</button>
      </div>
    </section>
  );
}

function StaffView() {
  const [invitationUrl, setInvitationUrl] = useState('');
  const [mfaEnrollmentUri, setMfaEnrollmentUri] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [mfaNotice, setMfaNotice] = useState('');
  const [mfaError, setMfaError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resettingMfa, setResettingMfa] = useState(false);

  const createInvitation = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setInvitationUrl('');
    setSubmitting(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const result = await apiRequest('/admin/staff/invitations', {
        method: 'POST',
        body: JSON.stringify({
          email: form.get('email'),
          staff_role: form.get('staff_role'),
        }),
      });
      setInvitationUrl(result.invitation.url);
      setNotice(`Invitation created for ${result.invitation.email}. It expires ${new Date(result.invitation.expires_at).toLocaleString()}.`);
      formElement.reset();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not create an invitation.');
    } finally {
      setSubmitting(false);
    }
  };

  const resetMfa = async (event) => {
    event.preventDefault();
    setMfaError('');
    setMfaNotice('');
    setMfaEnrollmentUri('');
    setResettingMfa(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const result = await apiRequest('/admin/staff/mfa-reset', {
        method: 'POST',
        body: JSON.stringify({ email: form.get('email') }),
      });
      setMfaEnrollmentUri(result.mfa_enrollment_uri);
      setMfaNotice(`${result.email}: ${result.message}`);
      formElement.reset();
    } catch (requestError) {
      setMfaError(requestError instanceof Error ? requestError.message : 'Could not reset MFA.');
    } finally {
      setResettingMfa(false);
    }
  };

  return (
    <section className="admin-panel">
      <div className="card">
        <h3>Invite staff</h3>
        <p className="note">
          Invite an existing PrintFlow account. The recipient must sign in to that account, accept the single-use link, and enroll an authenticator. Deliver the link securely; this app does not send invitation email.
        </p>
        <form className="fm" onSubmit={createInvitation}>
          <label>
            Account email
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <label>
            Staff role
            <select name="staff_role" defaultValue="reviewer">
              <option value="reviewer">Application reviewer</option>
              <option value="support">Support specialist</option>
              <option value="administrator">Administrator</option>
            </select>
          </label>
          {error && <p className="er" role="alert">{error}</p>}
          {notice && <p className="ok" role="status">{notice}</p>}
          {invitationUrl && (
            <label>
              Single-use invitation link
              <input readOnly value={invitationUrl} onFocus={(event) => event.target.select()} />
            </label>
          )}
          <button className="btn" disabled={submitting}>{submitting ? 'Creating…' : 'Create invitation'}</button>
        </form>
      </div>
      <div className="card">
        <h3>Recover a staff authenticator</h3>
        <p className="note">
          This revokes all sessions for that staff account and replaces its TOTP factor. Deliver the new enrollment URI privately; never send it in a public channel.
        </p>
        <form className="fm" onSubmit={resetMfa}>
          <label>
            Staff account email
            <input name="email" type="email" autoComplete="email" required />
          </label>
          {mfaError && <p className="er" role="alert">{mfaError}</p>}
          {mfaNotice && <p className="ok" role="status">{mfaNotice}</p>}
          {mfaEnrollmentUri && (
            <label>
              Private authenticator enrollment URI
              <textarea
                readOnly
                rows={3}
                value={mfaEnrollmentUri}
                onFocus={(event) => event.target.select()}
              />
            </label>
          )}
          <button className="btn ghost" disabled={resettingMfa}>
            {resettingMfa ? 'Resetting…' : 'Reset authenticator'}
          </button>
        </form>
      </div>
    </section>
  );
}

function UserDetails({ user, onBack }) {
  const initials = user.full_name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2);
  return (
    <section className="admin-panel">
      <button className="btn ghost admin-back" onClick={onBack}>← All users</button>
      <div className="card admin-profile">
        <span className="av2">{initials}</span>
        <div className="admin-profile-main">
          <p className="admin-eyebrow">USER PROFILE · {user.id}</p>
          <h3>{user.full_name}</h3>
          <p>{user.email}</p>
          <p>{user.phone || 'No phone number'}</p>
          {user.matric_number && <p>Matric number: {user.matric_number}</p>}
          <div className="admin-role-list">
            {user.roles.map((role) => (
              <span className="admin-role-chip" key={role}>
                {roleLabels[role] || role}
              </span>
            ))}
          </div>
        </div>
        <div className="admin-profile-stats">
          <div>
            <span className="mute">Phone verification</span>
            <strong>{user.phone_verified_at ? 'Verified' : 'Not verified'}</strong>
          </div>
          <div>
            <span className="mute">Joined</span>
            <strong>{dateLabel(user.created_at, { year: 'numeric', month: 'short', day: 'numeric' })}</strong>
          </div>
        </div>
      </div>
    </section>
  );
}

function ApplicationsView({ staff }) {
  const [applications, setApplications] = useState([]);
  const [filter, setFilter] = useState('pending');
  const [reasons, setReasons] = useState({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadApplications = useCallback(async () => {
    try {
      const query = filter === 'all' ? '' : `?status=${filter}`;
      const result = await apiRequest(`/admin/applications${query}`);
      setApplications(result.applications);
      setError('');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not load applications.');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  const decide = async (item, status) => {
    setError('');
    setNotice('');
    setBusyId(item.id);
    try {
      await apiRequest(`/admin/applications/${encodeURIComponent(item.id)}/decision`, {
        method: 'POST',
        body: JSON.stringify({ status, reason: reasons[item.id] || '' }),
      });
      setNotice(`Application ${status}.`);
      await loadApplications();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not record this decision.');
    } finally {
      setBusyId('');
    }
  };

  const openEvidence = async (uploadId) => {
    setError('');
    try {
      const result = await apiRequest(`/uploads/${encodeURIComponent(uploadId)}/download`);
      window.open(result.download_url, '_blank', 'noopener,noreferrer');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not open this evidence file.');
    }
  };

  return (
    <div className="admin-applications">
      <div className="row">
        <label>
          Application status
          <select
            value={filter}
            onChange={(event) => {
              setLoading(true);
              setFilter(event.target.value);
            }}
          >
            <option value="pending">Awaiting review</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="all">All applications</option>
          </select>
        </label>
        <button
          className="btn ghost"
          onClick={() => {
            setLoading(true);
            loadApplications();
          }}
          disabled={loading}
        >
          Refresh
        </button>
      </div>
      {error && <p className="er" role="alert">{error}</p>}
      {notice && <p className="ok" role="status">{notice}</p>}
      {loading && <div className="card empty">Loading applications…</div>}
      {applications.map((application) => {
        const data = application.submitted_data || {};
        const isRider = application.application_type === 'rider';
        return (
          <article className="card" key={application.id}>
            <div className="jh">
              <b>{isRider ? application.full_name : data.shop_name || application.full_name}</b>
              <span className={`tag${isRider ? '' : ' f'}`}>
                {isRider ? 'Rider' : 'Shop'}
              </span>
            </div>
            <p className="mute">
              {application.full_name} · {application.email} · {data.area || data.address}
              {data.delivery_method ? ` · ${data.delivery_method.replaceAll('_', ' ')}` : ''}
            </p>
            <p className="note">
              Submitted {new Date(application.submitted_at).toLocaleString()} · Policy {application.policy_version}
            </p>
            <div className="row">
              {(application.documents || []).map((document) => (
                <button
                  type="button"
                  className="btn ghost"
                  key={document.id}
                  disabled={document.scan_status !== 'clean' || new Date(document.expires_at) <= new Date()}
                  onClick={() => openEvidence(document.upload_id)}
                >
                  View {document.document_type.replaceAll('_', ' ')}
                </button>
              ))}
            </div>
            {application.status === 'pending' ? (
              <>
                <label>
                  Decision note (required when rejecting)
                  <input
                    value={reasons[application.id] || ''}
                    maxLength={1000}
                    onChange={(event) => setReasons((current) => ({
                      ...current,
                      [application.id]: event.target.value,
                    }))}
                  />
                </label>
                <div className="row admin-decision-actions">
                  <button
                    className="btn"
                    disabled={busyId === application.id || (application.documents || []).some((document) => document.scan_status !== 'clean')}
                    onClick={() => decide(application, 'approved')}
                  >
                    {busyId === application.id ? 'Saving…' : 'Approve'}
                  </button>
                  <button
                    className="btn ghost"
                    disabled={busyId === application.id || (reasons[application.id] || '').trim().length < 5}
                    onClick={() => decide(application, 'rejected')}
                  >
                    Reject
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="tag admin-app-status">
                  {application.status === 'approved' ? 'Approved' : 'Rejected'}
                </span>
                {application.decision_reason && <p className="note">{application.decision_reason}</p>}
              </>
            )}
          </article>
        );
      })}
      {!loading && !applications.length && <div className="card empty">There are no matching applications.</div>}
      <p className="note">Signed in as {staff.name}. Access to evidence and decisions is audited.</p>
    </div>
  );
}

function withdrawalStatusLabel(status) {
  if (status === 'completed') return 'Paid';
  if (status === 'failed') return 'Rejected · refunded';
  if (status === 'processing') return 'Processing';
  return 'Pending';
}

function WithdrawalsView() {
  const [withdrawals, setWithdrawals] = useState([]);
  const [summary, setSummary] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');
  const [typeFilter, setTypeFilter] = useState('all');
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [notes, setNotes] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const limit = 25;

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      const params = new URLSearchParams({
        limit: String(limit),
        offset: String(offset),
      });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (typeFilter !== 'all') params.set('account_type', typeFilter);

      try {
        const result = await apiRequest(`/admin/withdrawals?${params}`);
        if (!active) return;
        setWithdrawals(result.withdrawals || []);
        setSummary(result.summary || null);
        setTotal(result.pagination?.total || 0);
        setError('');
      } catch (requestError) {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load withdrawal requests.',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }, 200);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [limit, offset, refreshVersion, search, statusFilter, typeFilter]);

  const decide = async (item, decision) => {
    const note = (notes[item.id] || '').trim();
    if (decision === 'reject' && note.length < 3) {
      setError('Enter a brief rejection reason (at least 3 characters) before refunding.');
      return;
    }

    setError('');
    setNotice('');
    setBusyId(item.id);
    try {
      await apiRequest(`/admin/withdrawals/${encodeURIComponent(item.id)}/decision`, {
        method: 'POST',
        body: JSON.stringify(
          decision === 'pay'
            ? {
                decision: 'pay',
                ...(note ? { settlement_reference: note } : {}),
              }
            : {
                decision: 'reject',
                failure_reason: note,
              },
        ),
      });
      setNotice(
        decision === 'pay'
          ? `Marked ${item.reference} (${koboMoney(item.amount_kobo)}) as paid.`
          : `Rejected ${item.reference} and refunded ${koboMoney(item.amount_kobo)} to available balance.`,
      );
      setLoading(true);
      setRefreshVersion((v) => v + 1);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not process this withdrawal request.',
      );
    } finally {
      setBusyId('');
    }
  };

  return (
    <section className="admin-panel">
      <div className="admin-metrics">
        <article className="card">
          <span className="mute">Pending requests</span>
          <b>{summary ? summary.pending_count : '—'}</b>
        </article>
        <article className="card">
          <span className="mute">Pending payout volume</span>
          <b>{summary ? koboMoney(summary.pending_amount_kobo) : '—'}</b>
        </article>
        <article className="card">
          <span className="mute">Total paid out</span>
          <b>{summary ? koboMoney(summary.completed_amount_kobo) : '—'}</b>
        </article>
      </div>

      <div className="admin-toolbar">
        <label className="admin-search">
          Search payouts
          <input
            type="search"
            value={search}
            placeholder="Reference, requester, shop, bank, or account name"
            onChange={(event) => {
              setOffset(0);
              setError('');
              setLoading(true);
              setSearch(event.target.value);
            }}
          />
        </label>
        <label className="admin-filter">
          Status
          <select
            value={statusFilter}
            onChange={(event) => {
              setOffset(0);
              setError('');
              setLoading(true);
              setStatusFilter(event.target.value);
            }}
          >
            <option value="pending">Pending payout</option>
            <option value="completed">Paid</option>
            <option value="failed">Rejected</option>
            <option value="all">All statuses</option>
          </select>
        </label>
        <label className="admin-filter">
          Account
          <select
            value={typeFilter}
            onChange={(event) => {
              setOffset(0);
              setError('');
              setLoading(true);
              setTypeFilter(event.target.value);
            }}
          >
            <option value="all">Riders & shops</option>
            <option value="rider">Riders only</option>
            <option value="shop">Print shops only</option>
          </select>
        </label>
      </div>

      {error && <p className="er" role="alert">{error}</p>}
      {notice && <p className="ok" role="status">{notice}</p>}
      {loading && <div className="card empty">Loading withdrawal requests…</div>}

      <div className="admin-orders-list">
        {withdrawals.map((item) => {
          const isPending = item.status === 'pending' || item.status === 'processing';
          return (
            <article className="card admin-order" key={item.id}>
              <div className="admin-order-top">
                <div className="admin-order-heading">
                  <b>{item.reference}</b>
                  <div className="admin-badges">
                    <span className="admin-badge">
                      {item.account_type === 'shop' ? 'Print shop' : 'Rider'}
                    </span>
                    <span className={`admin-badge${item.status === 'completed' ? ' paid' : ''}`}>
                      {withdrawalStatusLabel(item.status)}
                    </span>
                  </div>
                </div>
                <strong className="admin-order-amount">{koboMoney(item.amount_kobo)}</strong>
              </div>

              <div className="admin-order-meta">
                <span>
                  <b>Requester</b>
                  {item.requester_name} · {item.requester_email}
                  {item.shop_name ? ` (${item.shop_name})` : ''}
                </span>
                <span>
                  <b>Bank</b>
                  {item.bank_name} ({item.bank_code})
                </span>
                <span>
                  <b>Account</b>
                  {item.account_number} · {item.account_name}
                </span>
                <span>
                  <b>Requested</b>
                  {dateLabel(item.created_at, {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })}
                </span>
                {item.settlement_reference && (
                  <span>
                    <b>Settlement ref</b>
                    {item.settlement_reference}
                  </span>
                )}
                {item.processed_at && (
                  <span>
                    <b>Processed</b>
                    {dateLabel(item.processed_at, {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    })}
                    {item.processed_by_name ? ` · ${item.processed_by_name}` : ''}
                  </span>
                )}
              </div>

              {item.failure_reason && (
                <p className="er" style={{ marginTop: 8, marginBottom: 0 }}>
                  {item.failure_reason}
                </p>
              )}

              {isPending && (
                <div className="admin-wd-actions">
                  <input
                    type="text"
                    maxLength={120}
                    placeholder="Bank transfer reference (if paying) or rejection reason"
                    value={notes[item.id] || ''}
                    disabled={busyId === item.id}
                    onChange={(event) => {
                      const val = event.target.value;
                      setNotes((prev) => ({ ...prev, [item.id]: val }));
                    }}
                  />
                  <div className="row" style={{ marginTop: 0 }}>
                    <button
                      type="button"
                      className="btn admin-small-btn"
                      disabled={busyId === item.id}
                      onClick={() => decide(item, 'pay')}
                    >
                      {busyId === item.id ? 'Processing…' : 'Mark as paid'}
                    </button>
                    <button
                      type="button"
                      className="btn ghost admin-small-btn"
                      disabled={busyId === item.id}
                      onClick={() => decide(item, 'reject')}
                    >
                      Reject & refund
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
        {!loading && !withdrawals.length && (
          <div className="card empty">No withdrawal requests match those filters.</div>
        )}
      </div>

      <div className="row" style={{ justifyContent: 'space-between', marginTop: '14px' }}>
        <button
          className="btn ghost"
          onClick={() => setOffset((value) => Math.max(0, value - limit))}
          disabled={loading || offset === 0}
        >
          Previous
        </button>
        <span className="note">
          {total ? `${offset + 1}–${Math.min(offset + limit, total)} of ${total}` : '0 withdrawals'}
        </span>
        <button
          className="btn ghost"
          onClick={() => setOffset((value) => value + limit)}
          disabled={loading || offset + limit >= total}
        >
          Next
        </button>
      </div>
    </section>
  );
}

export function Admin({ staff, onSignOut }) {
  const [tab, setTab] = useState('overview');
  const [signOutError, setSignOutError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [staffAccess, setStaffAccess] = useState(null);
  const [accessError, setAccessError] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest('/admin/staff/me')
      .then(({ staff: result }) => {
        if (active) setStaffAccess(result);
      })
      .catch((requestError) => {
        if (active) {
          setAccessError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load staff permissions.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const availableTabs = [
    ['overview', 'Overview', staffAccess?.permissions.analytics],
    ['withdrawals', 'Withdrawals', staffAccess?.permissions.analytics],
    ['users', 'Users', staffAccess?.permissions.users],
    ['orders', 'Orders', staffAccess?.permissions.orders],
    ['applications', 'Applications', staffAccess?.permissions.applications],
    ['support', 'Support', staffAccess?.permissions.support],
    ['staff', 'Staff access', staffAccess?.permissions.staff],
  ];
  const tabs = availableTabs.filter(([, , allowed]) => allowed);
  const activeTab = tabs.some(([value]) => value === tab)
    ? tab
    : tabs[0]?.[0];

  return (
    <section className="view on" id="v-admin">
      <div className="pg">
        <div className="wrap">
          <div className="admin-shell">
            <header className="admin-header">
              <div>
                <p className="admin-eyebrow">PRINTFLOW OAU · OPERATIONS</p>
                <h2>Admin dashboard</h2>
                <p className="mute">
                  Signed in as {staff.name}
                  {staffAccess && ` · ${roleLabels[staffAccess.role] || label(staffAccess.role)}`}
                </p>
              </div>
              <div>
                <button
                  className="btn ghost admin-signout"
                  disabled={signingOut}
                  onClick={async () => {
                    setSignOutError('');
                    setSigningOut(true);
                    try {
                      await onSignOut();
                    } catch {
                      setSignOutError('Could not sign out. Please try again.');
                    } finally {
                      setSigningOut(false);
                    }
                  }}
                >
                  {signingOut ? 'Signing out…' : 'Sign out'}
                </button>
                {signOutError && (
                  <p className="er" role="alert">{signOutError}</p>
                )}
              </div>
            </header>
            {accessError && <p className="er" role="alert">{accessError}</p>}
            {!staffAccess && !accessError && <div className="card empty">Loading staff permissions…</div>}
            {staffAccess && (
              <div className="admin-tabs" role="tablist" aria-label="Admin dashboard sections">
              {tabs.map(([value, tabLabel]) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === value}
                  className={activeTab === value ? 'on' : ''}
                  key={value}
                  onClick={() => {
                    setTab(value);
                  }}
                >
                  {tabLabel}
                </button>
              ))}
            </div>
            )}
            {activeTab === 'overview' ? (
              <Overview />
            ) : activeTab === 'withdrawals' ? (
              <WithdrawalsView />
            ) : activeTab === 'users' ? (
              <UsersView />
            ) : activeTab === 'orders' ? (
              <OrdersView />
            ) : activeTab === 'applications' ? (
              <ApplicationsView staff={staff} />
            ) : activeTab === 'support' ? (
              <SupportView />
            ) : activeTab === 'staff' ? (
              <StaffView />
            ) : (
              staffAccess && !accessError && (
                <div className="card empty">Your staff account has no assigned permissions.</div>
              )
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export default Admin;
