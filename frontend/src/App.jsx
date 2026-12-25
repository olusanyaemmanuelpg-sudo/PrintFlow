import { Component, useEffect, useState } from 'react';
import { Brand } from './pages/components.jsx';
import Home from './pages/Home.jsx';
import Order from './pages/Order.jsx';
import Ticket from './pages/Ticket.jsx';
import Vendor from './pages/Vendor.jsx';
import Rider from './pages/Rider.jsx';
import Login from './pages/Login.jsx';
import Account from './pages/Account.jsx';
import Apply from './pages/Apply.jsx';
import StaffLogin from './pages/StaffLogin.jsx';
import Admin from './pages/Admin.jsx';
import { ForgotPassword, ResetPassword } from './pages/PasswordRecovery.jsx';
import Shop from './pages/Shop.jsx';
import {
  apiRequest,
  refreshAccessToken,
  setAccessToken,
} from './api.js';

const PROTECTED_ROUTES = [
  'order',
  'ticket',
  'account',
  'rider',
  'vendor',
  'apply-rider',
  'apply-shop',
];

class PageErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <section className="view on">
          <div className="pg">
            <div className="wrap">
              <div className="card">
                <h3>Something went wrong</h3>
                <p className="mute" style={{ marginTop: 6, marginBottom: 14 }}>
                  This page hit an unexpected display error. Reload or go back home.
                </p>
                <div className="row">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => window.location.reload()}
                  >
                    Reload page
                  </button>
                  <a
                    className="btn ghost"
                    href="#home"
                    onClick={() => this.setState({ hasError: false })}
                  >
                    Go home
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}

const routeFromHash = () => {
  const [hashRoute, query = ''] = (location.hash || '#home')
    .slice(1)
    .split('?');
  const params = new URLSearchParams(query);
  const orderId = params.get('orderId');
  const shopId = params.get('id');
  return hashRoute === 'ticket' && orderId
    ? `ticket:${orderId}`
    : hashRoute === 'shop' && shopId
      ? `shop:${shopId}`
    : hashRoute || 'home';
};

function App() {
  const [route, setRoute] = useState(routeFromHash),
    [user, setUser] = useState(null),
    [authReady, setAuthReady] = useState(false),
    [next, setNext] = useState(''),
    [roles, setRoles] = useState({ rider: 'none', shop: 'none' }),
    [staff, setStaff] = useState(null);
  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      try {
        if (await refreshAccessToken()) {
          const result = await apiRequest('/me');
          if (active) {
            if (result.user.roles.includes('staff')) {
              setStaff({
                name: result.user.fullName,
                email: result.user.email,
                role: 'Staff',
              });
            } else {
              setUser(result.user);
              setRoles({
                rider: result.user.roles.includes('rider') ? 'approved' : 'none',
                shop: result.user.roles.includes('shop_owner')
                  ? 'approved'
                  : 'none',
              });
            }
          }
        }
      } catch {
        setAccessToken(null);
      } finally {
        if (active) setAuthReady(true);
      }
    };
    restoreSession();
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const update = () => {
      const [hashRoute, query = ''] = (location.hash || '#home')
        .slice(1)
        .split('?');
      const orderId = new URLSearchParams(query).get('orderId');
      const shopId = new URLSearchParams(query).get('id');
      let v = hashRoute || 'home';
      if (!authReady) {
        setRoute(
          v === 'ticket' && orderId
            ? `ticket:${orderId}`
            : v === 'shop' && shopId
              ? `shop:${shopId}`
              : v,
        );
        return;
      }
      if (PROTECTED_ROUTES.includes(v) && !user) {
        setNext(
          v === 'ticket' && orderId
            ? `ticket?orderId=${encodeURIComponent(orderId)}`
            : v,
        );
        v = 'login';
      }
      if (v === 'rider' && roles.rider !== 'approved')
        v = roles.rider === 'none' ? 'apply-rider' : 'account';
      if (v === 'vendor' && roles.shop !== 'approved')
        v = roles.shop === 'none' ? 'apply-shop' : 'account';
      if (v === 'admin' && !staff) v = 'staff';
      if (v === 'staff' && staff) v = 'admin';
      if (
        ![
          'home',
          'order',
          'ticket',
          'shop',
          'vendor',
          'rider',
          'login',
          'forgot-password',
          'reset-password',
          'account',
          'apply-rider',
          'apply-shop',
          'staff',
          'admin',
        ].includes(v)
      )
        v = 'home';
      if (v === 'ticket' && orderId) {
        v = `ticket:${orderId}`;
      }
      if (v === 'shop' && shopId) v = `shop:${shopId}`;
      setRoute(v);
      window.scrollTo(0, 0);
    };
    update();
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, [authReady, user, roles, staff]);
  const signIn = async () => {
    const result = await apiRequest('/me');
    setUser(result.user);
    setRoles({
      rider: result.user.roles.includes('rider') ? 'approved' : 'none',
      shop: result.user.roles.includes('shop_owner') ? 'approved' : 'none',
    });
    const defaultTarget = result.user.roles.includes('shop_owner')
      ? 'vendor'
      : result.user.roles.includes('rider')
        ? 'rider'
        : 'home';
    const target = next || defaultTarget;
    setNext('');
    if (target.startsWith('ticket?')) {
      const q = new URLSearchParams(target.split('?')[1] || '');
      const nextOrderId = q.get('orderId');
      setRoute(nextOrderId ? `ticket:${nextOrderId}` : 'ticket');
    } else {
      setRoute(target);
    }
    location.hash = target;
  };
  const signOutStaff = async () => {
    await apiRequest('/auth/logout', { method: 'POST' });
    setAccessToken(null);
    setStaff(null);
    location.hash = 'staff';
  };
  useEffect(() => {
    const id = setInterval(() => {}, 30000);
    return () => clearInterval(id);
  }, []);
  const signOut = async () => {
    await apiRequest('/auth/logout', { method: 'POST' });
    setAccessToken(null);
    setUser(null);
    setRoles({ rider: 'none', shop: 'none' });
    location.hash = 'home';
  };
  const nav = [
    ['home', '🏠', 'Home'],
    ['order', '🖨️', 'Order'],
    ['ticket', '🎫', 'Ticket'],
  ];
  const currentRoute = route.startsWith('ticket:')
    ? 'ticket'
    : route.startsWith('shop:')
      ? 'shop'
      : route;
  const ticketOrderId = route.startsWith('ticket:') ? route.slice(7) : '';
  const shopId = route.startsWith('shop:') ? route.slice(5) : '';
  const waitingForSession =
    !authReady && (PROTECTED_ROUTES.includes(currentRoute) || currentRoute === 'admin');
  return (
    <>
      <header className="top">
        <div className="wrap">
          <Brand />
          <nav aria-label="Main">
            {nav.map(([v, i, label]) => (
              <a
                key={v}
                href={`#${v}`}
                data-v={v}
                className={currentRoute === v ? 'on' : ''}
              >
                <i>{i}</i>
                {label}
              </a>
            ))}
            {roles.shop === 'approved' && (
              <a
                href="#vendor"
                data-v="vendor"
                className={route === 'vendor' ? 'on' : ''}
              >
                <i>🏪</i>Shop
              </a>
            )}
            {roles.rider === 'approved' && (
              <a
                href="#rider"
                data-v="rider"
                className={route === 'rider' ? 'on' : ''}
              >
                <i>🛵</i>Rider
              </a>
            )}
            <a
              href="#account"
              data-v="account"
              className={route === 'account' ? 'on' : ''}
            >
              <i>👤</i>
              <span>{user ? 'Account' : 'Sign in'}</span>
            </a>
          </nav>
        </div>
      </header>
      <main>
        <PageErrorBoundary key={route}>
          {waitingForSession ? (
            <section className="view on">
              <div className="pg">
                <div className="wrap">
                  <div className="card empty">Restoring your session…</div>
                </div>
              </div>
            </section>
          ) : (
            <>
              {route === 'home' && <Home />}
              {route === 'order' && user && <Order />}
              {currentRoute === 'ticket' && user && (
                <Ticket key={ticketOrderId} orderId={ticketOrderId} />
              )}
              {currentRoute === 'shop' && <Shop key={shopId} shopId={shopId} />}
              {route === 'vendor' && user && <Vendor />}
              {route === 'rider' && user && (
                <Rider userName={user?.fullName?.split(' ')[0]} />
              )}
              {route === 'login' && <Login next={next} onSignIn={signIn} />}
              {route === 'forgot-password' && <ForgotPassword />}
              {route === 'reset-password' && <ResetPassword />}
              {route === 'account' && user && (
                <Account user={user} roles={roles} onSignOut={signOut} />
              )}
              {(route === 'apply-rider' || route === 'apply-shop') && user && (
                <Apply
                  kind={route === 'apply-rider' ? 'rider' : 'shop'}
                  roleStatus={roles[route === 'apply-rider' ? 'rider' : 'shop']}
                />
              )}
              {route === 'staff' && (
                <StaffLogin
                  onSignedIn={(staffUser) => {
                    setAccessToken(staffUser.accessToken);
                    setStaff(staffUser);
                    location.hash = 'admin';
                  }}
                />
              )}
              {route === 'admin' && staff && (
                <Admin
                  staff={staff}
                  onSignOut={signOutStaff}
                />
              )}
            </>
          )}
        </PageErrorBoundary>
      </main>
    </>
  );
}

export default App;
