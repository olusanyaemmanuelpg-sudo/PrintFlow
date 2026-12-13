import { useCallback, useEffect, useState } from 'react';
import { NAIRA } from './common.jsx';
import { DEMO_ORDERS, DEMO_USERS } from './demoAdminData.js';
import { apiRequest } from '../api.js';

const money = (value) => NAIRA(value);
const dateLabel = (value, options = { month: 'short', day: 'numeric' }) =>
  new Intl.DateTimeFormat('en-NG', options).format(
    new Date(value.includes('T') ? value : `${value}T12:00:00`),
  );
const roleLabels = {
  student: 'Student',
  rider: 'Rider',
  shop_owner: 'Print shop',
  staff: 'Staff',
};
const orderStatus = {
  completed: 'Completed',
  processing: 'Processing',
  cancelled: 'Cancelled',
};

function OrderCard({ order, userName }) {
  return (
    <article className="admin-order">
      <div className="admin-order-top">
        <div>
          <strong>{order.id}</strong>
          <span className={`admin-status ${order.status}`}>
            {orderStatus[order.status]}
          </span>
        </div>
        <strong>{money(order.total)}</strong>
      </div>
      <p>{order.item}</p>
      <div className="admin-order-meta">
        <span>
          <b>Student</b> {userName}
        </span>
        <span>
          <b>Shop</b> {order.shop}
        </span>
        <span>
          <b>Rider</b> {order.rider || 'Not assigned'}
        </span>
        <span>
          <b>Date</b> {dateLabel(order.date, { year: 'numeric', month: 'short', day: 'numeric' })}
        </span>
      </div>
    </article>
  );
}

function RiderPreview() {
  return (
    <section className="card rider-preview" aria-labelledby="rider-preview-title">
      <div className="admin-section-heading">
        <div>
          <p className="admin-eyebrow">TEAM PREVIEW</p>
          <h3 id="rider-preview-title">Rider experience</h3>
        </div>
        <span className="admin-status completed">Approved rider</span>
      </div>
      <p className="mute">
        Once approved, the rider entry appears in the main navigation. On a
        phone, it sits alongside the other bottom-navigation buttons.
      </p>
      <div className="rider-preview-content">
        <div className="rider-preview-profile">
          <span className="av2">TA</span>
          <div>
            <strong>Tunde Adeyemi</strong>
            <span className="mute">Campus rider · OAU</span>
          </div>
          <span className="rider-online"><i /> Online</span>
        </div>
        <div className="rider-preview-nav-wrap">
          <span className="admin-eyebrow">HOW RIDER APPEARS IN NAVIGATION</span>
          <div className="rider-preview-desktop-nav" aria-label="Example desktop navigation">
            <span>Home</span>
            <span>Order</span>
            <span>Ticket</span>
            <span className="active">🛵 Rider</span>
            <span>Account</span>
          </div>
          <div className="rider-preview-nav" aria-label="Example mobile bottom navigation">
            <span><i>🏠</i>Home</span>
            <span><i>🖨️</i>Order</span>
            <span><i>🎫</i>Ticket</span>
            <span className="active"><i>🛵</i>Rider</span>
            <span><i>👤</i>Account</span>
          </div>
        </div>
        <div className="rider-preview-stats">
          <div><span className="mute">Earned today</span><strong>{money(2100)}</strong></div>
          <div><span className="mute">Deliveries</span><strong>6</strong></div>
          <div><span className="mute">Next delivery</span><strong>Angola Hall</strong></div>
        </div>
      </div>
    </section>
  );
}

function Overview({ users, orders }) {
  const completed = orders.filter((order) => order.status === 'completed');
  const revenue = completed.reduce((sum, order) => sum + order.total, 0);
  const latestDate = orders.reduce(
    (latest, order) => (order.date > latest ? order.date : latest),
    orders[0]?.date || '2026-12-09',
  );
  const latest = new Date(`${latestDate}T12:00:00`);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(latest);
    date.setDate(latest.getDate() - (6 - index));
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const dailyOrders = orders.filter((order) => order.date === key);
    return {
      key,
      label: dateLabel(key, { weekday: 'short' }),
      count: dailyOrders.length,
      value: dailyOrders
        .filter((order) => order.status === 'completed')
        .reduce((sum, order) => sum + order.total, 0),
    };
  });
  const maxCount = Math.max(1, ...days.map((day) => day.count));
  const popularShops = [...new Set(orders.map((order) => order.shop))]
    .map((shop) => ({
      shop,
      count: orders.filter((order) => order.shop === shop).length,
    }))
    .sort((a, b) => b.count - a.count);

  return (
    <>
      <div className="admin-metrics">
        <article className="card admin-metric">
          <span className="mute">Users</span><strong>{users.length}</strong>
          <small>Demo accounts</small>
        </article>
        <article className="card admin-metric">
          <span className="mute">Orders</span><strong>{orders.length}</strong>
          <small>{completed.length} completed</small>
        </article>
        <article className="card admin-metric">
          <span className="mute">Completed order value</span><strong>{money(revenue)}</strong>
          <small>Completed demo orders</small>
        </article>
        <article className="card admin-metric">
          <span className="mute">Completion rate</span>
          <strong>{orders.length ? Math.round((completed.length / orders.length) * 100) : 0}%</strong>
          <small>Of all demo orders</small>
        </article>
      </div>

      <div className="admin-analytics-grid">
        <section className="card admin-analytics">
          <div className="admin-section-heading">
            <div><p className="admin-eyebrow">ACTIVITY</p><h3>Orders over 7 days</h3></div>
            <span className="mute">Latest demo data</span>
          </div>
          <div className="admin-chart" role="img" aria-label="Daily order counts for the last seven demo days">
            {days.map((day) => (
              <div className="admin-chart-day" key={day.key}>
                <span className="admin-chart-count">{day.count}</span>
                <div className="admin-chart-track">
                  <i style={{ height: `${Math.max(8, (day.count / maxCount) * 100)}%` }} />
                </div>
                <span>{day.label}</span>
              </div>
            ))}
          </div>
          <div className="admin-chart-legend">
            <span>Completed value by day</span>
            <strong>{money(revenue)}</strong>
          </div>
        </section>
        <section className="card admin-analytics">
          <div className="admin-section-heading">
            <div><p className="admin-eyebrow">SHOPS</p><h3>Order volume</h3></div>
          </div>
          <div className="admin-shop-rank">
            {popularShops.map(({ shop, count }) => (
              <div key={shop}>
                <span>{shop}</span>
                <strong>{count} {count === 1 ? 'order' : 'orders'}</strong>
              </div>
            ))}
          </div>
          <p className="admin-insight">
            Analytics here are calculated from the sample orders shown in this demo.
          </p>
        </section>
      </div>
      <RiderPreview />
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

function OrdersView({ orders, users }) {
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const userById = new Map(users.map((user) => [user.id, user]));
  const visibleOrders = orders.filter((order) => {
    const term = search.trim().toLowerCase();
    const name = userById.get(order.userId)?.name || '';
    const matchesSearch =
      !term ||
      [order.id, order.item, order.shop, order.rider, name].some((value) =>
        value?.toLowerCase().includes(term),
      );
    return matchesSearch && (status === 'all' || order.status === status);
  }).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

  return (
    <section className="admin-panel">
      <div className="admin-toolbar">
        <label className="admin-search">
          <span className="sr-only">Search orders</span>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search order, student, shop or rider" />
        </label>
        <label className="admin-filter">
          <span className="sr-only">Filter orders by status</span>
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="all">All orders</option>
            <option value="completed">Completed</option>
            <option value="processing">Processing</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </label>
      </div>
      <div className="admin-order-list">
        {visibleOrders.map((order) => (
          <OrderCard
            key={order.id}
            order={order}
            userName={userById.get(order.userId)?.name || 'Unknown user'}
          />
        ))}
        {!visibleOrders.length && <div className="card empty">No orders match those filters.</div>}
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

export function Admin({
  staff,
  onSignOut,
  users = DEMO_USERS,
  orders = DEMO_ORDERS,
}) {
  const [tab, setTab] = useState('overview');
  const [signOutError, setSignOutError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const tabs = [
    ['overview', 'Overview'],
    ['users', 'Users'],
    ['orders', 'Orders'],
    ['applications', 'Applications'],
  ];

  return (
    <section className="view on" id="v-admin">
      <div className="pg">
        <div className="wrap">
          <div className="admin-shell">
            <header className="admin-header">
              <div>
                <p className="admin-eyebrow">PRINTFLOW OAU · OPERATIONS</p>
                <h2>Admin dashboard</h2>
                <p className="mute">Signed in as {staff.name}, {staff.role}</p>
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
            <div className="admin-demo-notice">
              <strong>Partial prototype</strong>
              <span>User directory and application review are live. Orders and analytics remain sample records.</span>
            </div>
            <div className="admin-tabs" role="tablist" aria-label="Admin dashboard sections">
              {tabs.map(([value, label]) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === value}
                  className={tab === value ? 'on' : ''}
                  key={value}
                  onClick={() => {
                    setTab(value);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === 'overview' ? (
              <Overview users={users} orders={orders} />
            ) : tab === 'users' ? (
              <UsersView />
            ) : tab === 'orders' ? (
              <OrdersView users={users} orders={orders} />
            ) : (
              <ApplicationsView
                staff={staff}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export default Admin;
