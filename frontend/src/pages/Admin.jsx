import { useMemo, useState } from 'react';
import { NAIRA } from './common.jsx';
import { DEMO_ORDERS, DEMO_USERS } from './demoAdminData.js';

const money = (value) => NAIRA(value);
const dateLabel = (value, options = { month: 'short', day: 'numeric' }) =>
  new Intl.DateTimeFormat('en-NG', options).format(
    new Date(`${value}T12:00:00`),
  );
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

function UsersView({ users, orders, onSelectUser }) {
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('all');
  const visibleUsers = users.filter((user) => {
    const term = search.trim().toLowerCase();
    const matchesSearch =
      !term ||
      [user.name, user.email, user.phone, user.id].some((value) =>
        value.toLowerCase().includes(term),
      );
    return matchesSearch && (role === 'all' || user.roles.includes(role));
  });

  return (
    <section className="admin-panel">
      <div className="admin-toolbar">
        <label className="admin-search">
          <span className="sr-only">Search users</span>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email or phone" />
        </label>
        <label className="admin-filter">
          <span className="sr-only">Filter users by role</span>
          <select value={role} onChange={(event) => setRole(event.target.value)}>
            <option value="all">All roles</option>
            <option>Student</option>
            <option>Rider</option>
            <option>Print shop</option>
          </select>
        </label>
      </div>
      <div className="admin-user-list">
        {visibleUsers.map((user) => {
          const userOrders = orders.filter((order) => order.userId === user.id);
          const completedCount = userOrders.filter((order) => order.status === 'completed').length;
          return (
            <article className="admin-user-row" key={user.id}>
              <div className="admin-user-identity">
                <span className="av2">{user.name.split(' ').map((part) => part[0]).join('').slice(0, 2)}</span>
                <div><strong>{user.name}</strong><span>{user.email}</span></div>
              </div>
              <div className="admin-user-roles">
                {user.roles.map((item) => <span className="admin-role-chip" key={item}>{item}</span>)}
              </div>
              <div className="admin-user-orders">
                <strong>{completedCount}</strong><span>completed orders</span>
              </div>
              <button className="btn ghost admin-small-btn" onClick={() => onSelectUser(user.id)}>
                View details
              </button>
            </article>
          );
        })}
        {!visibleUsers.length && <div className="card empty">No users match that search.</div>}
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

function UserDetails({ user, orders, onBack }) {
  const userOrders = orders.filter((order) => order.userId === user.id);
  const completed = userOrders.filter((order) => order.status === 'completed');
  const orderValue = completed.reduce((sum, order) => sum + order.total, 0);
  return (
    <section className="admin-panel">
      <button className="btn ghost admin-back" onClick={onBack}>← All users</button>
      <div className="card admin-profile">
        <span className="av2">{user.name.split(' ').map((part) => part[0]).join('').slice(0, 2)}</span>
        <div className="admin-profile-main">
          <p className="admin-eyebrow">USER PROFILE · {user.id}</p>
          <h3>{user.name}</h3>
          <p>{user.email}</p>
          <p>{user.phone}</p>
          <div className="admin-role-list">{user.roles.map((role) => <span className="admin-role-chip" key={role}>{role}</span>)}</div>
        </div>
        <div className="admin-profile-stats">
          <div><span className="mute">Completed orders</span><strong>{completed.length}</strong></div>
          <div><span className="mute">Completed value</span><strong>{money(orderValue)}</strong></div>
          <div><span className="mute">Joined</span><strong>{dateLabel(user.joined, { year: 'numeric', month: 'short', day: 'numeric' })}</strong></div>
        </div>
      </div>
      <div className="admin-section-heading admin-history-heading">
        <div><p className="admin-eyebrow">ORDER HISTORY</p><h3>All orders</h3></div>
        <span className="mute">{completed.length} completed</span>
      </div>
      <div className="admin-order-list">
        {userOrders.length ? userOrders.map((order) => <OrderCard key={order.id} order={order} userName={user.name} />) : <div className="card empty">This user has no orders in the demo data.</div>}
      </div>
    </section>
  );
}

function ApplicationsView({ applications, setApplications, staff, onDecision }) {
  const decide = (item, status) => {
    setApplications((list) =>
      list.map((application) =>
        application.id === item.id
          ? { ...application, status, by: staff.name }
          : application,
      ),
    );
    onDecision(item.type, status);
  };

  return (
    <div className="admin-applications">
      {applications.map((application) => {
        const checks = application.checks || [false, false];
        const labels = application.type === 'shop'
          ? ['Shop photo and business details checked', 'Address verified']
          : ['Student ID matches the selfie', 'Phone number verified'];
        return (
          <article className="card" key={application.id}>
            <div className="jh">
              <b>{application.name}</b>
              <span className={`tag${application.type === 'shop' ? ' f' : ''}`}>
                {application.type === 'shop' ? 'Shop' : 'Rider'}
              </span>
            </div>
            <p className="mute">{application.where}, {application.description}</p>
            {application.status === 'pending' ? (
              <>
                <div className="chks">
                  {labels.map((label, index) => (
                    <label className="chk2" key={label}>
                      <input
                        type="checkbox"
                        checked={Boolean(checks[index])}
                        onChange={() => setApplications((list) =>
                          list.map((item) => item.id === application.id
                            ? { ...item, checks: checks.map((value, position) => position === index ? !value : value) }
                            : item,
                          ),
                        )}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
                <div className="row admin-decision-actions">
                  <button className="btn" disabled={!checks[0] || !checks[1]} onClick={() => decide(application, 'approved')}>Approve</button>
                  <button className="btn ghost" onClick={() => decide(application, 'rejected')}>Reject</button>
                </div>
              </>
            ) : (
              <span className="tag admin-app-status">
                {application.status === 'approved' ? 'Approved' : 'Rejected'}
                {application.by ? ` by ${application.by}` : ''}
              </span>
            )}
          </article>
        );
      })}
      {!applications.length && <div className="card empty">There are no applications to review.</div>}
    </div>
  );
}

export function Admin({
  staff,
  applications,
  setApplications,
  onDecision,
  onSignOut,
  users = DEMO_USERS,
  orders = DEMO_ORDERS,
}) {
  const [tab, setTab] = useState('overview');
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [signOutError, setSignOutError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const selectedUser = useMemo(
    () => users.find((user) => user.id === selectedUserId),
    [users, selectedUserId],
  );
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
              <strong>Prototype data</strong>
              <span>Users, orders and analytics below are sample records stored in the frontend. Connect the API to view live company data.</span>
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
                    setSelectedUserId(null);
                    setTab(value);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {selectedUser ? (
              <UserDetails
                user={selectedUser}
                orders={orders}
                onBack={() => setSelectedUserId(null)}
              />
            ) : tab === 'overview' ? (
              <Overview users={users} orders={orders} />
            ) : tab === 'users' ? (
              <UsersView users={users} orders={orders} onSelectUser={setSelectedUserId} />
            ) : tab === 'orders' ? (
              <OrdersView users={users} orders={orders} />
            ) : (
              <ApplicationsView
                applications={applications}
                setApplications={setApplications}
                staff={staff}
                onDecision={onDecision}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export default Admin;
