import { useEffect, useState } from 'react';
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
import {
  apiRequest,
  refreshAccessToken,
  setAccessToken,
} from './api.js';

const routeFromHash = () => {
  const [hashRoute, query = ''] = (location.hash || '#home')
    .slice(1)
    .split('?');
  const orderId = new URLSearchParams(query).get('orderId');
  return hashRoute === 'ticket' && orderId
    ? `ticket:${orderId}`
    : hashRoute || 'home';
};

function App() {
  const [route, setRoute] = useState(routeFromHash),
    [user, setUser] = useState(null),
    [authReady, setAuthReady] = useState(false),
    [authError, setAuthError] = useState(''),
    [next, setNext] = useState(''),
    [roles, setRoles] = useState({ rider: 'none', shop: 'none' }),
    [staff, setStaff] = useState(null),
    [applications, setApplications] = useState([
      {
        id: 1,
        type: 'shop',
        name: 'Kings Digital Press',
        where: 'Ile-Ife town side',
        description: 'Shop application',
        status: 'pending',
        checks: [false, false],
      },
      {
        id: 2,
        type: 'rider',
        name: 'Femi O.',
        where: 'Angola Hall',
        description: 'Rider application, on foot',
        status: 'pending',
        checks: [false, false],
      },
    ]);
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
        if (active) {
          setAuthError('Could not restore your session. Check your connection and sign in again.');
        }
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
      let v = hashRoute || 'home';
      if (!authReady) {
        setRoute(v === 'ticket' && orderId ? `ticket:${orderId}` : v);
        return;
      }
      const protectedRoutes = [
        'order',
        'ticket',
        'account',
        'rider',
        'vendor',
        'apply-rider',
        'apply-shop',
      ];
      if (protectedRoutes.includes(v) && !user) {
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
      setRoute(v);
      window.scrollTo(0, 0);
    };
    update();
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, [authReady, user, roles, staff]);
  const signIn = async () => {
    const result = await apiRequest('/me');
    setAuthError('');
    setUser(result.user);
    setRoles({
      rider: result.user.roles.includes('rider') ? 'approved' : 'none',
      shop: result.user.roles.includes('shop_owner') ? 'approved' : 'none',
    });
    const target = next || 'home';
    setNext('');
    setRoute(target.split('?')[0]);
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
  const currentRoute = route.startsWith('ticket:') ? 'ticket' : route;
  const ticketOrderId = route.startsWith('ticket:') ? route.slice(7) : '';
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
        {authError && <p className="er" role="alert">{authError}</p>}
        {route === 'home' && <Home />}
        {route === 'order' && <Order />}
        {currentRoute === 'ticket' && (
          <Ticket key={ticketOrderId} orderId={ticketOrderId} />
        )}
        {route === 'vendor' && <Vendor />}{' '}
        {route === 'rider' && <Rider userName={user?.fullName?.split(' ')[0]} />}{' '}
        {route === 'login' && <Login next={next} onSignIn={signIn} />}{' '}
        {route === 'forgot-password' && <ForgotPassword />}
        {route === 'reset-password' && <ResetPassword />}
        {route === 'account' && user && (
          <Account user={user} roles={roles} onSignOut={signOut} />
        )}{' '}
        {(route === 'apply-rider' || route === 'apply-shop') && (
          <Apply
            kind={route === 'apply-rider' ? 'rider' : 'shop'}
            user={user || { fullName: 'Student' }}
            roleStatus={roles[route === 'apply-rider' ? 'rider' : 'shop']}
          />
        )}{' '}
        {route === 'staff' && (
          <StaffLogin
            onSignedIn={(staffUser) => {
              setAccessToken(staffUser.accessToken);
              setStaff(staffUser);
              location.hash = 'admin';
            }}
          />
        )}{' '}
        {route === 'admin' && staff && (
          <Admin
            staff={staff}
            applications={applications}
            setApplications={setApplications}
            onDecision={(kind, status) =>
              setRoles((r) => ({
                ...r,
                [kind]: status === 'approved' ? 'approved' : 'rejected',
              }))
            }
            onSignOut={signOutStaff}
          />
        )}
      </main>
    </>
  );
}

export default App;
