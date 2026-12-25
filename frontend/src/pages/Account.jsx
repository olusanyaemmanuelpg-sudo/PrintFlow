
import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

export function Account({ user, roles, onSignOut }) {
  const [error, setError] = useState('');
  const [applicationStatuses, setApplicationStatuses] = useState({});
  const [notifications, setNotifications] = useState([]);
  const [notificationError, setNotificationError] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest('/applications/me')
      .then(({ applications }) => {
        if (!active) return;
        setApplicationStatuses(
          Object.fromEntries(
            applications.map((application) => [
              application.application_type,
              application.status,
            ]),
          ),
        );
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load your application status.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const refreshNotifications = async () => {
      try {
        const result = await apiRequest('/notifications');
        if (!active) return;
        setNotifications(result.notifications || []);
        setNotificationError('');
      } catch (requestError) {
        if (!active) return;
        setNotificationError(
          requestError instanceof Error
            ? requestError.message
            : 'Could not load notifications.',
        );
      }
    };
    const initialLoad = window.setTimeout(refreshNotifications, 0);
    const timer = window.setInterval(refreshNotifications, 30000);
    return () => {
      active = false;
      window.clearTimeout(initialLoad);
      window.clearInterval(timer);
    };
  }, []);

  const markAllNotificationsRead = async () => {
    setNotificationError('');
    try {
      await apiRequest('/notifications/read-all', { method: 'PATCH' });
      setNotifications((current) =>
        current.map((notification) => ({
          ...notification,
          read_at: notification.read_at || new Date().toISOString(),
        })),
      );
    } catch (requestError) {
      setNotificationError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not mark notifications as read.',
      );
    }
  };

  const openNotification = async (notification) => {
    try {
      if (!notification.read_at) {
        await apiRequest(
          `/notifications/${encodeURIComponent(notification.id)}/read`,
          { method: 'PATCH' },
        );
        setNotifications((current) =>
          current.map((item) =>
            item.id === notification.id
              ? { ...item, read_at: new Date().toISOString() }
              : item,
          ),
        );
      }
      window.location.hash = `ticket?orderId=${encodeURIComponent(notification.order_id)}`;
    } catch (requestError) {
      setNotificationError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not open this notification.',
      );
    }
  };

  const st = {
    none: 'Not applied',
    pending: 'Under review',
    approved: 'Approved',
    rejected: 'Not approved',
  };
  const role = (key, title, desc, applyText) => {
    const s =
      roles[key] === 'approved'
        ? 'approved'
        : applicationStatuses[key] || roles[key];
    return (
      <div className="card role">
        <div className="jh">
          <h3>{title}</h3>
          <span className={`tag${s === 'approved' ? ' f' : ''}`}>{st[s]}</span>
        </div>
        <p className="mute">{desc}</p>
        {s === 'approved' ? (
          <a
            className="btn w"
            style={{ marginTop: '12px' }}
            href={`#${key === 'rider' ? 'rider' : 'vendor'}`}
          >
            Open {key === 'rider' ? 'rider app' : 'shop dashboard'}
          </a>
        ) : s === 'pending' ? (
          <p className="note">
            We’re reviewing your documents. This usually takes about a day.
            We’ll message you when there’s a decision.
          </p>
        ) : (
          <>
            {s === 'rejected' && (
              <p className="er" style={{ marginTop: '8px' }}>
                Your documents were unclear. Please upload them again.
              </p>
            )}
            <a
              className="btn ghost w"
              style={{ marginTop: '12px' }}
              href={`#apply-${key}`}
            >
              {s === 'rejected' ? 'Apply again' : applyText}
            </a>
          </>
        )}
      </div>
    );
  };
  const initials = user.fullName
    .split(' ')
    .map((w) => w.charAt(0))
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <section className="view on" id="v-account">
      <div className="pg">
        <div className="wrap">
          <div className="rapp">
            <div className="card">
              <div
                className="jh"
                style={{ justifyContent: 'flex-start', gap: '14px', margin: 0 }}
              >
                <span className="av2">{initials}</span>
                <div>
                  <b>{user.fullName}</b>
                  <div className="mute" style={{ fontSize: '14px' }}>
                    {user.email}
                  </div>
                  {user.phone && (
                    <div className="mute" style={{ fontSize: '14px' }}>
                      {user.phone}
                    </div>
                  )}
                  {user.matricNumber && (
                    <div className="mute" style={{ fontSize: '14px' }}>
                      {user.matricNumber}
                    </div>
                  )}
                </div>
              </div>
            </div>
            <p className="mute" style={{ margin: '18px 0 0' }}>
              One account, several roles. You can order and ride with the same
              login.
            </p>
            <section className="card role" aria-labelledby="account-notifications">
              <div className="jh">
                <h3 id="account-notifications">Order notifications</h3>
                {notifications.some((notification) => !notification.read_at) && (
                  <div className="row">
                    <span className="pill">
                      {notifications.filter((notification) => !notification.read_at).length} unread
                    </span>
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={markAllNotificationsRead}
                    >
                      Mark all read
                    </button>
                  </div>
                )}
              </div>
              <p className="mute">Updates appear here when an order changes status.</p>
              {notificationError && (
                <p className="er" role="alert">{notificationError}</p>
              )}
              {!notificationError && !notifications.length && (
                <p className="note">You’re all caught up.</p>
              )}
              <ul className="notification-list">
                {notifications.map((notification) => (
                  <li key={notification.id}>
                    <button
                      type="button"
                      className={`notification-item${notification.read_at ? '' : ' unread'}`}
                      onClick={() => openNotification(notification)}
                    >
                      <b>{notification.title}</b>
                      <span>{notification.body}</span>
                      <small>{new Date(notification.created_at).toLocaleString()}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <div className="card role">
              <div className="jh">
                <h3>Student</h3>
                <span className="tag f">Active</span>
              </div>
              <p className="mute">Order prints and track deliveries.</p>
            </div>
            {role(
              'rider',
              'Rider',
              'Deliver documents to hostels and earn the delivery fee.',
              'Apply to be a rider',
            )}
            {role(
              'shop',
              'Print shop',
              'List your shop, set prices and receive orders.',
              'Apply to list your shop',
            )}
            <button
              className="btn ghost w"
              style={{ marginTop: '20px' }}
              disabled={signingOut}
              onClick={async () => {
                setError('');
                setSigningOut(true);
                try {
                  await onSignOut();
                } catch (signOutError) {
                  setError(
                    signOutError instanceof Error
                      ? signOutError.message
                      : 'Could not sign out. Please try again.',
                  );
                } finally {
                  setSigningOut(false);
                }
              }}
            >
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
            {error && <p className="er" role="alert">{error}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}

export default Account;
