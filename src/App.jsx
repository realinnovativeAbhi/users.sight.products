import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL.replace(/\/+$/, "");
const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY || "";

function decodeVapidPublicKey(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  return Uint8Array.from(window.atob(padded), (character) => character.charCodeAt(0));
}

async function api(path, options = {}) {
  const url = new URL(path.replace(/^\/+/, ""), `${API_BASE_URL}/`);
  const response = await fetch(url, {
    ...options,
    credentials: "include",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function scopedPath(path, accountId) {
  const url = new URL(path, `${API_BASE_URL}/`);
  if (accountId) url.searchParams.set("account_user_id", accountId);
  return `${url.pathname}${url.search}`;
}

function mediaUrl(value) {
  try {
    const url = new URL(String(value || ""), `${API_BASE_URL}/`);
    return url.origin === API_BASE_URL && url.pathname.startsWith("/api/media/")
      ? url.href
      : "";
  } catch {
    return "";
  }
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function AuthScreen({ onAuthenticated, initialError }) {
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({
    name: "",
    phone: "",
    company_name: "",
    email: "",
    password: "",
  });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await api(mode === "signup" ? "/api/auth/signup" : "/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: form.email.trim(),
          password: form.password,
          name: form.name.trim(),
          phone: form.phone.trim(),
          company_name: form.company_name.trim(),
          device_type: "web",
        }),
      });
      await onAuthenticated();
    } catch (submitError) {
      setError(submitError.message || "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <div className="brand-mark" aria-hidden="true">V</div>
        <p className="eyebrow">VIGORVISION · CUSTOMER PORTAL</p>
        <h1>Security at a glance.</h1>
        <p className="muted">
          Review verified events, devices, alerts, and your subscription.
        </p>
        <div className="auth-tabs" role="tablist" aria-label="Account access">
          <button
            className={mode === "login" ? "auth-tab active" : "auth-tab"}
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            onClick={() => { setMode("login"); setError(""); }}
          >
            Sign in
          </button>
          <button
            className={mode === "signup" ? "auth-tab active" : "auth-tab"}
            type="button"
            role="tab"
            aria-selected={mode === "signup"}
            onClick={() => { setMode("signup"); setError(""); }}
          >
            Create account
          </button>
        </div>
        <form className="form-stack" onSubmit={submit}>
          {mode === "signup" && (
            <>
              <label>
                Full name
                <input
                  name="name"
                  value={form.name}
                  onChange={updateField}
                  autoComplete="name"
                  placeholder="Your name"
                />
              </label>
              <div className="form-row">
                <label>
                  Contact phone
                  <input
                    name="phone"
                    type="tel"
                    value={form.phone}
                    onChange={updateField}
                    autoComplete="tel"
                  />
                </label>
                <label>
                  Company / site
                  <input
                    name="company_name"
                    value={form.company_name}
                    onChange={updateField}
                    autoComplete="organization"
                  />
                </label>
              </div>
            </>
          )}
          <label>
            Email address
            <input
              name="email"
              type="email"
              required
              value={form.email}
              onChange={updateField}
              autoComplete="username"
              placeholder="you@company.com"
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              required
              minLength={10}
              value={form.password}
              onChange={updateField}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              placeholder="At least 10 characters"
            />
          </label>
          {(error || initialError) && (
            <p className="alert error" role="alert">{error || initialError}</p>
          )}
          <button className="button primary full" type="submit" disabled={submitting}>
            {submitting ? "Please wait…" : mode === "signup" ? "Create account" : "Sign in"}
          </button>
          <p className="auth-footnote">Secure session on this device for up to one year.</p>
        </form>
      </section>
    </main>
  );
}

function Metric({ label, value, detail, tone = "blue" }) {
  return (
    <article className={`metric-card ${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}

function StatusBadge({ value }) {
  const normalized = String(value || "unknown").toLowerCase();
  const tone =
    ["active", "paid", "online"].includes(normalized)
      ? "good"
      : ["expired", "unpaid", "offline", "past_due", "cancelled"].includes(normalized)
        ? "bad"
        : "neutral";
  return <span className={`status-badge ${tone}`}>{value || "Unknown"}</span>;
}

function EmptyState({ children }) {
  return <div className="empty">{children}</div>;
}

function App() {
  const [user, setUser] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [activeSection, setActiveSection] = useState("overview");
  const [checkingSession, setCheckingSession] = useState(true);
  const [authError, setAuthError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [events, setEvents] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [devices, setDevices] = useState([]);
  const [intrusionMac, setIntrusionMac] = useState("");
  const [intrusionCameras, setIntrusionCameras] = useState([]);
  const [intrusionCameraId, setIntrusionCameraId] = useState("");
  const [intrusionRules, setIntrusionRules] = useState(null);
  const [intrusionZone, setIntrusionZone] = useState([0.05, 0.05, 0.95, 0.95]);
  const [intrusionZoneDirty, setIntrusionZoneDirty] = useState(false);
  const [intrusionStatus, setIntrusionStatus] = useState("");
  const [intrusionBusy, setIntrusionBusy] = useState(false);
  const [accountSubscription, setAccountSubscription] = useState(null);
  const [beneficiaries, setBeneficiaries] = useState([]);
  const [beneficiaryEmail, setBeneficiaryEmail] = useState("");
  const [beneficiaryStatus, setBeneficiaryStatus] = useState("");
  const [macFilter, setMacFilter] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [macFilterInput, setMacFilterInput] = useState("");
  const [classFilterInput, setClassFilterInput] = useState("");
  const [pricing, setPricing] = useState({});
  const [serviceCatalog, setServiceCatalog] = useState([]);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentMac, setPaymentMac] = useState("");
  const [paymentClasses, setPaymentClasses] = useState([]);
  const [paymentMessage, setPaymentMessage] = useState("");
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [reviewPlan, setReviewPlan] = useState(null);
  const [media, setMedia] = useState(null);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaError, setMediaError] = useState("");
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushStatus, setPushStatus] = useState("");
  const [liveAlerts, setLiveAlerts] = useState([]);
  const [realtimeStatus, setRealtimeStatus] = useState("connecting");
  const seenNotificationIds = useRef(new Set());
  const notificationSnapshotReady = useRef(false);
  const notificationScope = useRef("");
  const refreshLock = useRef(false);
  const audioContext = useRef(null);
  const activeAccountId = useRef(selectedAccountId);
  activeAccountId.current = selectedAccountId;
  const refreshDashboardRef = useRef(null);

  const selectedAccount = accounts.find((account) => account.id === selectedAccountId);
  const isOwner =
    Boolean(user && selectedAccountId === user.id) ||
    Boolean(selectedAccount?.is_owner);
  const sectionTitles = {
    overview: "Overview",
    detection: "Detection settings",
    events: "Event history",
    account: "Account access",
  };
  const sectionDescriptions = {
    overview: "Review your devices, alerts, and subscription.",
    detection: "Configure intrusion zones and detection schedules.",
    events: "Review verified events from the last 30 days.",
    account: "Manage who can view this account’s devices and activity.",
  };
  const activeSectionTitle = sectionTitles[activeSection] || sectionTitles.overview;

  useEffect(() => {
    if (!isOwner && ["detection", "account"].includes(activeSection)) {
      setActiveSection("overview");
    }
  }, [activeSection, isOwner]);

  const devicesForPayment = useMemo(
    () => devices.find((item) => item.mac_address === paymentMac),
    [devices, paymentMac]
  );

  const monthlyTotal = useMemo(
    () =>
      paymentClasses.reduce((total, name) => total + Number(pricing[name] || 0), 0) *
      Number(devicesForPayment?.max_cameras || 1),
    [paymentClasses, pricing, devicesForPayment]
  );

  const unreadCount = notifications.filter((item) => !item.is_read).length;
  const inactiveSubscription =
    isOwner && accountSubscription && !accountSubscription.paid;

  function playRing() {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      if (!audioContext.current) audioContext.current = new AudioContextClass();
      const context = audioContext.current;
      if (context.state === "suspended") context.resume();
      const now = context.currentTime;
      [880, 1174.66, 880, 1396.91].forEach((frequency, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = "triangle";
        oscillator.frequency.setValueAtTime(frequency, now + index * 0.14);
        gain.gain.setValueAtTime(0.001, now + index * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.25, now + index * 0.14 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + index * 0.14 + 0.13);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(now + index * 0.14);
        oscillator.stop(now + index * 0.14 + 0.14);
      });
    } catch {
      setLoadError("Sound alerts are unavailable in this browser.");
    }
  }

  const resetNotificationScope = useCallback((accountId) => {
    if (notificationScope.current === accountId) return;
    notificationScope.current = accountId;
    seenNotificationIds.current.clear();
    notificationSnapshotReady.current = false;
    setLiveAlerts([]);
  }, []);

  const announceNotification = useCallback((notification) => {
    if (!notification) return;
    resetNotificationScope(activeAccountId.current);
    const id = String(notification.id || notification.notification_id || "");
    if (!id || seenNotificationIds.current.has(id)) return;
    seenNotificationIds.current.add(id);
    if (seenNotificationIds.current.size > 500) {
      seenNotificationIds.current = new Set([id]);
    }
    setLiveAlerts((current) => [notification, ...current]);

    if (soundEnabled) playRing();
    if ("Notification" in window && Notification.permission === "granted") {
      try {
        const desktopAlert = new Notification(
          notification.title || "VigorVision alert",
          {
            body: notification.message || "",
            tag: `vigorvision-${id}`,
            requireInteraction: notification.kind === "threat",
          }
        );
        desktopAlert.onclick = () => {
          window.focus();
          desktopAlert.close();
        };
      } catch {
        setLoadError("A desktop alert could not be displayed. Check browser notification permissions.");
      }
    }
  }, [resetNotificationScope, soundEnabled]);

  const announceNotificationRef = useRef(announceNotification);
  announceNotificationRef.current = announceNotification;

  const refreshDashboard = useCallback(async () => {
    if (!user || !selectedAccountId || refreshLock.current) return;
    refreshLock.current = true;
    setRefreshing(true);
    setLoadError("");
    try {
      const params = new URLSearchParams({ days: "30" });
      params.set("account_user_id", selectedAccountId);
      if (macFilter) params.set("mac_address", macFilter);
      if (classFilter.trim()) {
        params.set("threat_class", classFilter.trim().toLowerCase());
      }

      const [
        deviceData,
        subscriptionData,
        eventData,
        notificationData,
        beneficiaryData,
      ] = await Promise.all([
        api(scopedPath("/api/devices", selectedAccountId)),
        api(scopedPath("/api/subscription/status", selectedAccountId)),
        api(`/api/events?${params.toString()}`),
        api(scopedPath("/api/notifications", selectedAccountId)),
        isOwner ? api("/api/account/beneficiaries") : Promise.resolve({ beneficiaries: [] }),
      ]);

      const registeredDevices = deviceData.devices || [];
      const plans = await Promise.all(
        registeredDevices.map(async (device) => ({
          ...device,
          subscription: await api(
            scopedPath(
              `/api/subscription/status?mac_address=${encodeURIComponent(device.mac_address)}`,
              selectedAccountId
            )
          ),
        }))
      );
      const freshNotifications = notificationData.notifications || [];
      resetNotificationScope(selectedAccountId);
      if (notificationSnapshotReady.current) {
        freshNotifications.forEach(announceNotification);
      } else {
        freshNotifications.forEach((item) => {
          const id = String(item.id || "");
          if (id) seenNotificationIds.current.add(id);
        });
        notificationSnapshotReady.current = true;
      }
      setDevices(plans);
      setAccountSubscription(subscriptionData);
      setEvents(eventData.events || []);
      setNotifications(freshNotifications);
      setBeneficiaries(beneficiaryData.beneficiaries || []);
      setPaymentMac((current) =>
        plans.some((item) => item.mac_address === current)
          ? current
          : plans[0]?.mac_address || ""
      );
    } catch (error) {
      setLoadError(error.message || "Unable to load account data.");
    } finally {
      setRefreshing(false);
      refreshLock.current = false;
    }
  }, [
    user,
    selectedAccountId,
    macFilter,
    classFilter,
    isOwner,
    announceNotification,
    resetNotificationScope,
  ]);

  refreshDashboardRef.current = refreshDashboard;

  useEffect(() => {
    if (!isOwner || !devices.length) {
      setIntrusionMac("");
      return;
    }
    setIntrusionMac((current) =>
      devices.some((device) => device.mac_address === current)
        ? current
        : devices[0].mac_address
    );
  }, [devices, isOwner]);

  useEffect(() => {
    if (!user || !selectedAccountId || !isOwner || !intrusionMac) {
      setIntrusionCameras([]);
      setIntrusionCameraId("");
      setIntrusionRules(null);
      return undefined;
    }
    let active = true;
    Promise.all([
      api(scopedPath(`/api/cameras?mac_address=${encodeURIComponent(intrusionMac)}`, selectedAccountId)),
      api(scopedPath(`/api/rules?mac_address=${encodeURIComponent(intrusionMac)}`, selectedAccountId)),
    ])
      .then(([cameraData, rulesData]) => {
        if (!active) return;
        const cameras = cameraData.cameras || [];
        const saved = rulesData.rules?.intrusion || {};
        setIntrusionCameras(cameras);
        setIntrusionCameraId((current) =>
          cameras.some((camera) => camera.camera_id === current)
            ? current
            : cameras[0]?.camera_id || ""
        );
        setIntrusionRules({
          default_restricted_zone: saved.default_restricted_zone || [0.05, 0.05, 0.95, 0.95],
          schedule: {
            enabled: saved.schedule?.enabled !== false,
            always_active: saved.schedule?.always_active === true,
            start_time: saved.schedule?.start_time || "22:00",
            end_time: saved.schedule?.end_time || "06:00",
            days: saved.schedule?.days || [0, 1, 2, 3, 4, 5, 6],
            timezone: saved.schedule?.timezone || "Asia/Kolkata",
          },
          cameras: saved.cameras || {},
        });
        setIntrusionZoneDirty(false);
        setIntrusionStatus("");
      })
      .catch((error) => {
        if (active) setIntrusionStatus(error.message || "Could not load intrusion settings.");
      });
    return () => { active = false; };
  }, [user, selectedAccountId, isOwner, intrusionMac]);

  useEffect(() => {
    if (!intrusionRules || intrusionZoneDirty) return;
    const cameraZone = intrusionRules.cameras?.[intrusionCameraId]?.restricted_zone;
    setIntrusionZone(cameraZone || intrusionRules.default_restricted_zone || [0.05, 0.05, 0.95, 0.95]);
  }, [intrusionRules, intrusionCameraId, intrusionZoneDirty]);

  async function saveIntrusionSettings(event) {
    event.preventDefault();
    if (!intrusionRules || !intrusionMac) return;
    if (
      intrusionZone.length !== 4 ||
      intrusionZone.some((value) => !Number.isFinite(value) || value < 0 || value > 1) ||
      intrusionZone[0] >= intrusionZone[2] ||
      intrusionZone[1] >= intrusionZone[3]
    ) {
      setIntrusionStatus("The rectangle must have valid bounds: left < right and top < bottom.");
      return;
    }
    setIntrusionBusy(true);
    setIntrusionStatus("");
    const cameras = { ...intrusionRules.cameras };
    if (intrusionCameraId) {
      cameras[intrusionCameraId] = {
        ...(cameras[intrusionCameraId] || {}),
        restricted_zone: intrusionZone,
      };
    }
    const updated = {
      ...intrusionRules,
      default_restricted_zone: intrusionCameraId
        ? intrusionRules.default_restricted_zone
        : intrusionZone,
      schedule: {
        ...intrusionRules.schedule,
        enabled: true,
        days: [0, 1, 2, 3, 4, 5, 6],
      },
      cameras,
    };
    try {
      await api(scopedPath(`/api/rules?mac_address=${encodeURIComponent(intrusionMac)}`, selectedAccountId), {
        method: "PUT",
        body: JSON.stringify({ mac_address: intrusionMac, rules: { intrusion: updated } }),
      });
      setIntrusionRules(updated);
      setIntrusionZoneDirty(false);
      setIntrusionStatus("Intrusion settings saved. The edge app will deliver the updated rules to cloud inference when it refreshes its assignment.");
    } catch (error) {
      setIntrusionStatus(error.message || "Unable to save intrusion settings.");
    } finally {
      setIntrusionBusy(false);
    }
  }

  function updateIntrusionZoneCoordinate(index, percentValue) {
    const parsed = Number(percentValue);
    if (!Number.isFinite(parsed)) return;
    setIntrusionZone((current) => current.map((value, coordinate) =>
      coordinate === index ? Math.max(0, Math.min(100, parsed)) / 100 : value
    ));
    setIntrusionZoneDirty(true);
  }

  const loadSession = useCallback(async () => {
    setAuthError("");
    const session = await api("/api/auth/me");
    if (session.user?.role === "admin") {
      await api("/api/auth/logout", { method: "POST" }).catch(() => {});
      setUser(null);
      setAccounts([]);
      setSelectedAccountId("");
      throw new Error(
        "This is a company administrator account. Use the separate company admin dashboard."
      );
    }
    const accountList = session.accounts || [];
    setUser(session.user);
    setAccounts(accountList);
    setSelectedAccountId(session.user.id);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([api("/api/payments/pricing"), api("/api/auth/me")])
      .then(async ([pricingData, session]) => {
        if (!active) return;
        setPricing(pricingData.class_pricing_inr || {});
        setServiceCatalog(
          (pricingData.services || []).filter((service) =>
            !["truck_entry", "truck_exit"].includes(service.service_id)
          )
        );
        if (session.user?.role === "admin") {
          await api("/api/auth/logout", { method: "POST" }).catch(() => {});
          throw new Error(
            "This is a company administrator account. Use the separate company admin dashboard."
          );
        }
        setUser(session.user);
        setAccounts(session.accounts || []);
        setSelectedAccountId(session.user.id);
      })
      .catch((error) => {
        if (active && error.status !== 401) setAuthError(error.message);
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    async function restorePushSubscription() {
      if (
        !VAPID_PUBLIC_KEY ||
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        return;
      }
      try {
        const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        const subscription = await registration.pushManager.getSubscription();
        if (!subscription || Notification.permission !== "granted") return;
        await api("/api/push/subscriptions", {
          method: "POST",
          body: JSON.stringify(subscription.toJSON()),
        });
        if (active) {
          setPushEnabled(true);
          setPushStatus("Push alerts are enabled for this browser.");
        }
      } catch (error) {
        if (active) setPushStatus(error.message || "Unable to restore push alerts.");
      }
    }
    restorePushSubscription();
    return () => { active = false; };
  }, [user]);

  useEffect(() => {
    if (!user || !selectedAccountId) return undefined;
    refreshDashboard();
    const interval = window.setInterval(refreshDashboard, 300);
    return () => window.clearInterval(interval);
  }, [user, selectedAccountId, refreshDashboard]);

  useEffect(() => {
    if (!user) return undefined;
    let stopped = false;
    let reconnectTimer = null;
    let pingTimer = null;
    let reconnectDelay = 1000;
    let socket = null;
    const socketUrl = new URL("/ws/dashboard", API_BASE_URL);
    socketUrl.protocol = socketUrl.protocol === "https:" ? "wss:" : "ws:";

    function scheduleReconnect() {
      if (stopped || reconnectTimer) return;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 2, 3000);
    }

    function connect() {
      if (stopped) return;
      setRealtimeStatus("connecting");
      try {
        socket = new WebSocket(socketUrl);
      } catch {
        scheduleReconnect();
        return;
      }

      socket.onopen = () => {
        if (stopped) return;
        reconnectDelay = 1000;
        setRealtimeStatus("live");
        pingTimer = window.setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN) socket.send("ping");
        }, 25000);
      };
      socket.onmessage = (event) => {
        if (event.data === "pong") return;
        if (activeAccountId.current !== user.id) return;
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          setLoadError("Received an invalid real-time notification from the server.");
          return;
        }
        if (!message || typeof message !== "object") {
          setLoadError("Received an invalid real-time notification from the server.");
          return;
        }

        const payload = message.payload || {};
        const timestamp = Number(message.timestamp);
        const createdAt = Number.isFinite(timestamp)
          ? new Date(timestamp < 1e12 ? timestamp * 1000 : timestamp).toISOString()
          : new Date().toISOString();
        if (message.type === "admin_message" || message.type === "subscription_unpaid") {
          announceNotificationRef.current(payload);
        } else if (message.type === "threat_alert") {
          announceNotificationRef.current({
            ...payload,
            id: payload.notification_id || payload.alert_id,
            kind: "threat",
            title: `${String(payload.threat_class || "Verified threat").replaceAll("_", " ")} · ${payload.camera_id || "Camera"}`,
            message: payload.overview || "A threat was verified.",
            created_at: createdAt,
          });
        } else if (message.type === "subscription_active") {
          if (payload.id) {
            announceNotificationRef.current(payload);
          } else {
            announceNotificationRef.current({
              id: `subscription_active:${payload.mac_address || ""}:${payload.expires_at || message.timestamp}`,
              kind: "subscription_active",
              title: "Subscription activated",
              message: `Payment was verified for device ${payload.mac_address || ""}.`,
              created_at: createdAt,
            });
          }
        } else if (payload.id && payload.title && payload.message) {
          announceNotificationRef.current(payload);
        }
        refreshDashboardRef.current?.();
      };
      socket.onerror = () => socket?.close();
      socket.onclose = () => {
        if (pingTimer) window.clearInterval(pingTimer);
        pingTimer = null;
        if (!stopped) {
          setRealtimeStatus("reconnecting");
          scheduleReconnect();
        }
      };
    }

    connect();
    return () => {
      stopped = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      socket?.close();
      setRealtimeStatus("offline");
    };
  }, [user]);

  useEffect(() => {
    if (!media?.src?.startsWith("blob:")) return undefined;
    return () => URL.revokeObjectURL(media.src);
  }, [media?.src]);

  async function authenticate() {
    try {
      await loadSession();
    } catch (error) {
      setAuthError(error.message);
      throw error;
    }
  }

  async function signOut() {
    try {
      await removePushSubscription();
      await api("/api/auth/logout", { method: "POST" });
    } catch (error) {
      setLoadError(error.message || "Unable to disable alerts or sign out.");
      return;
    }
    setUser(null);
    setAccounts([]);
    setSelectedAccountId("");
    setDevices([]);
    setEvents([]);
    setNotifications([]);
    setBeneficiaries([]);
    seenNotificationIds.current.clear();
    notificationSnapshotReady.current = false;
    notificationScope.current = "";
    setLiveAlerts([]);
    setPushEnabled(false);
    setPushStatus("");
  }

  async function grantBeneficiary(event) {
    event.preventDefault();
    setBeneficiaryStatus("");
    try {
      const result = await api("/api/account/beneficiaries", {
        method: "POST",
        body: JSON.stringify({ email: beneficiaryEmail.trim() }),
      });
      setBeneficiaryEmail("");
      setBeneficiaryStatus(`Dashboard access granted to ${result.beneficiary.email}.`);
      await refreshDashboard();
    } catch (error) {
      setBeneficiaryStatus(error.message);
    }
  }

  async function revokeBeneficiary(beneficiary) {
    if (!window.confirm(`Revoke dashboard access for ${beneficiary.email}?`)) return;
    try {
      await api(`/api/account/beneficiaries/${encodeURIComponent(beneficiary.id)}`, {
        method: "DELETE",
      });
      setBeneficiaryStatus("Dashboard access revoked.");
      await refreshDashboard();
    } catch (error) {
      setBeneficiaryStatus(error.message);
    }
  }

  function togglePaymentClass(className) {
    setPaymentClasses((current) =>
      current.includes(className)
        ? current.filter((value) => value !== className)
        : [...current, className]
    );
  }

  function openPayment() {
    if (!devices.length || !isOwner) return;
    const plan = devices.find((item) => item.mac_address === paymentMac) || devices[0];
    setPaymentMac(plan.mac_address);
    setPaymentClasses(plan.requested_classes || []);
    setPaymentMessage("");
    setPaymentOpen(true);
  }

  function selectPaymentDevice(macAddress) {
    const plan = devices.find((item) => item.mac_address === macAddress);
    setPaymentMac(macAddress);
    setPaymentClasses(plan?.requested_classes || []);
    setPaymentMessage("");
  }

  function beginCheckoutReview() {
    if (!devicesForPayment || paymentClasses.length === 0) {
      setPaymentMessage("Choose a registered device and at least one threat class.");
      return;
    }
    setReviewPlan({
      macAddress: paymentMac,
      selected: paymentClasses,
      cameraCount: Number(devicesForPayment.max_cameras || 1),
    });
  }

  async function confirmCheckout() {
    if (!reviewPlan) return;
    let checkoutWindow = null;
    setPaymentBusy(true);
    setPaymentMessage("Preparing the current-period charge and renewal mandate…");
    try {
      checkoutWindow = window.open("about:blank", "_blank");
      if (!checkoutWindow) {
        setPaymentMessage("Allow pop-ups for this dashboard to continue to secure checkout.");
        return;
      }
      await api("/api/devices/plan", {
        method: "POST",
        body: JSON.stringify({
          mac_address: reviewPlan.macAddress,
          requested_classes: reviewPlan.selected,
          camera_count: reviewPlan.cameraCount,
        }),
      });
      const checkout = await api("/api/payments/create-subscription-checkout", {
        method: "POST",
        body: JSON.stringify({
          mac_address: reviewPlan.macAddress,
          selected_classes: reviewPlan.selected,
          camera_count: reviewPlan.cameraCount,
        }),
      });
      if (checkout.already_configured) {
        checkoutWindow.close();
        setPaymentMessage("Autopay is already configured for these classes.");
        setReviewPlan(null);
        await refreshDashboard();
        return;
      }
      if (!checkout.checkout_url) {
        throw new Error("The backend did not return a hosted checkout URL.");
      }
      checkoutWindow.opener = null;
      checkoutWindow.location = checkout.checkout_url;
      const dueNow = Number(checkout.amount_paise || 0) / 100;
      setPaymentMessage(
        `Hosted checkout opened. Due now: INR ${dueNow.toFixed(2)}; monthly renewal: INR ${monthlyTotal.toFixed(2)}. ` +
        "Access changes only after the backend verifies payment."
      );
      setReviewPlan(null);
      await refreshDashboard();
    } catch (error) {
      if (checkoutWindow && !checkoutWindow.closed) checkoutWindow.close();
      setPaymentMessage(error.message || "Unable to start secure checkout.");
    } finally {
      setPaymentBusy(false);
    }
  }

  async function markNotificationsRead() {
    try {
      await api(scopedPath("/api/notifications/read", selectedAccountId), {
        method: "POST",
      });
      await refreshDashboard();
    } catch (error) {
      setLoadError(error.message);
    }
  }

  function applyEventFilters() {
    setMacFilter(macFilterInput);
    setClassFilter(classFilterInput);
  }

  async function openMedia(rawUrl, type, title, caption) {
    const url = mediaUrl(rawUrl);
    if (!url) {
      setMediaError("This evidence link is not available.");
      return;
    }
    setMedia(null);
    setMediaError("");
    setMediaBusy(true);
    try {
      const response = await fetch(url, { credentials: "include" });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || `Unable to load evidence (${response.status})`);
      }
      const blob = await response.blob();
      setMedia({ src: URL.createObjectURL(blob), type, title, caption });
    } catch (error) {
      setMediaError(error.message || "Unable to load evidence.");
    } finally {
      setMediaBusy(false);
    }
  }

  function closeMedia() {
    setMedia(null);
    setMediaError("");
  }

  async function enableSound() {
    let permission = "unsupported";
    if ("Notification" in window && Notification.permission === "default") {
      permission = await Notification.requestPermission();
    } else if ("Notification" in window) {
      permission = Notification.permission;
    }
    setSoundEnabled(true);
    playRing();
    if (permission === "denied") {
      setLoadError("Sound is enabled, but desktop alerts are blocked. Allow notifications for this site in your browser settings.");
    }
  }

  async function enablePushAlerts() {
    setPushBusy(true);
    setPushStatus("");
    try {
      if (
        !VAPID_PUBLIC_KEY ||
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        throw new Error("Push alerts are unavailable in this browser or build.");
      }
      const permission = Notification.permission === "granted"
        ? "granted"
        : await Notification.requestPermission();
      if (permission !== "granted") {
        throw new Error("Allow notifications in your browser to enable push alerts.");
      }

      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeVapidPublicKey(VAPID_PUBLIC_KEY),
        });
      }
      await api("/api/push/subscriptions", {
        method: "POST",
        body: JSON.stringify(subscription.toJSON()),
      });
      setPushEnabled(true);
      setPushStatus("Push alerts are enabled for this browser.");
    } catch (error) {
      setPushStatus(error.message || "Unable to enable push alerts.");
    } finally {
      setPushBusy(false);
    }
  }

  async function removePushSubscription() {
    if (!("serviceWorker" in navigator)) {
      setPushEnabled(false);
      return;
    }
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager?.getSubscription();
    if (subscription) {
      await api("/api/push/subscriptions", {
        method: "DELETE",
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      });
      await subscription.unsubscribe();
    }
    setPushEnabled(false);
  }

  async function disablePushAlerts() {
    setPushBusy(true);
    setPushStatus("");
    try {
      await removePushSubscription();
      setPushStatus("Push alerts are disabled for this browser.");
    } catch (error) {
      setPushStatus(error.message || "Unable to disable push alerts.");
    } finally {
      setPushBusy(false);
    }
  }

  const paidClasses = accountSubscription?.allowed_to_start
    ? accountSubscription.selected_classes || []
    : [];
  const pendingClasses = devicesForPayment?.subscription?.pending_classes || [];
  const activeClassesForPayment = devicesForPayment?.subscription?.allowed_to_start
    ? devicesForPayment.subscription.selected_classes || []
    : [];
  const selectedAdditions = paymentClasses.filter(
    (name) => !activeClassesForPayment.includes(name)
  );
  const selectedRemovals = activeClassesForPayment.filter(
    (name) => !paymentClasses.includes(name)
  );

  if (checkingSession) {
    return (
      <main className="loading-screen">
        <span className="spinner" />
        Checking your secure session…
      </main>
    );
  }

  if (!user) {
    return <AuthScreen onAuthenticated={authenticate} initialError={authError} />;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="VigorVision customer dashboard">
          <span className="brand-mark small">V</span>
          <span>VigorVision<small>SECURITY PORTAL</small></span>
        </a>
        <div className="sidebar-label">YOUR WORKSPACE</div>
        <nav className="sidebar-nav" aria-label="Dashboard sections">
          <button
            className={`nav-item ${activeSection === "overview" ? "active" : ""}`}
            type="button"
            aria-current={activeSection === "overview" ? "page" : undefined}
            onClick={() => setActiveSection("overview")}
          >
            <span>◈</span> Overview
          </button>
          {isOwner && (
            <button
              className={`nav-item ${activeSection === "detection" ? "active" : ""}`}
              type="button"
              aria-current={activeSection === "detection" ? "page" : undefined}
              onClick={() => setActiveSection("detection")}
            >
              <span>⌖</span> Detection settings
            </button>
          )}
          <button
            className={`nav-item ${activeSection === "events" ? "active" : ""}`}
            type="button"
            aria-current={activeSection === "events" ? "page" : undefined}
            onClick={() => setActiveSection("events")}
          >
            <span>▤</span> Event history
          </button>
          {isOwner && (
            <button
              className={`nav-item ${activeSection === "account" ? "active" : ""}`}
              type="button"
              aria-current={activeSection === "account" ? "page" : undefined}
              onClick={() => setActiveSection("account")}
            >
              <span>◎</span> Account access
            </button>
          )}
        </nav>
        <div className="sidebar-footer">
          <div className="user-avatar">
            {(user.name || user.email || "U").slice(0, 1).toUpperCase()}
          </div>
          <div className="user-details">
            <strong>{user.name || "Account user"}</strong>
            <span>{user.email}</span>
          </div>
          <button className="icon-button" onClick={signOut} type="button" title="Sign out">
            ↗
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="page-header">
          <div>
            <p className="eyebrow">CUSTOMER DASHBOARD</p>
            <h1>{activeSectionTitle}</h1>
            <p className="muted">
              Signed in as {user.name || user.email}.{" "}
              {sectionDescriptions[activeSection] || sectionDescriptions.overview}
            </p>
          </div>
          <div className="header-actions">
            {accounts.length > 1 && (
              <label className="account-picker">
                <span>Viewing account</span>
                <select
                  value={selectedAccountId}
                  onChange={(event) => {
                    resetNotificationScope(event.target.value);
                    setSelectedAccountId(event.target.value);
                    setPaymentOpen(false);
                  }}
                >
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name} ({account.email}){account.is_owner ? " — owner" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <span className={`live-indicator ${realtimeStatus !== "live" ? "offline" : ""}`}>
              <i /> {refreshing ? "Refreshing…" : realtimeStatus === "live" ? "Live alerts connected" : "Reconnecting · sync every 3s"}
            </span>
            <button className="button secondary" onClick={refreshDashboard} type="button" disabled={refreshing}>
              Refresh
            </button>
            {isOwner && (
              <button className="button primary" onClick={openPayment} type="button">
                Pay subscription
              </button>
            )}
            <button className="button secondary mobile-signout" onClick={signOut} type="button">
              Sign out
            </button>
          </div>
        </header>

        {loadError && <p className="alert error page-alert" role="alert">{loadError}</p>}

        {liveAlerts.length > 0 && (
          <section className="alert-stack" aria-live="polite" aria-label="New alerts">
            <div className="alert-stack-heading">
              <strong>New alerts</strong>
              <button className="text-button" type="button" onClick={() => setLiveAlerts([])}>Dismiss all</button>
            </div>
            {liveAlerts.map((alert) => (
              <section
                className={`notice-banner ${alert.kind === "threat" ? "threat" : "warning"}`}
                key={String(alert.id)}
                role="alert"
              >
                <div>
                  <strong>{alert.title || (alert.kind === "threat" ? "Verified threat" : "Account update")}</strong>
                  <p>{alert.message}</p>
                  <time>{formatDate(alert.created_at)}</time>
                </div>
                <button
                  className="icon-button"
                  type="button"
                  onClick={() => setLiveAlerts((current) => current.filter((item) => String(item.id) !== String(alert.id)))}
                  aria-label="Dismiss alert"
                >
                  ×
                </button>
              </section>
            ))}
          </section>
        )}

        {inactiveSubscription && (
          <section className="notice-banner warning">
            <div>
              <strong>Subscription inactive</strong>
              <p>{accountSubscription.status || "Payment is required to continue detection."}</p>
            </div>
            <button className="button primary compact" type="button" onClick={openPayment}>
              Pay now
            </button>
          </section>
        )}

        {activeSection === "overview" && (
          <section className="metrics-grid" id="overview">
            <Metric label="Events · last 30 days" value={events.length} detail="Verified detections" />
            <Metric label="Registered devices" value={devices.length} detail="Edge devices on this account" tone="green" />
            <Metric label="Unread notifications" value={unreadCount} detail="Account alerts" tone="violet" />
            <Metric
              label="Subscription"
              value={isOwner ? String(accountSubscription?.status || "checking").toUpperCase() : "VIEW ONLY"}
              detail={isOwner && accountSubscription?.expires_at ? `Through ${new Date(accountSubscription.expires_at).toLocaleDateString()}` : "Persistent session · up to one year"}
              tone={inactiveSubscription ? "amber" : "blue"}
            />
          </section>
        )}

        {isOwner && activeSection === "detection" && (
          <section className="panel" id="intrusion-settings">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">DETECTION CONFIGURATION</p>
                <h2>Intrusion zone and schedule</h2>
                <p className="panel-description">
                  Settings are saved per edge device and applied by cloud inference. For visual zone drawing, use the live preview in the C# edge app; these fields edit the same normalized rectangle.
                </p>
              </div>
            </div>
            <form className="form-stack" onSubmit={saveIntrusionSettings}>
              <div className="form-row">
                <label>
                  Edge device
                  <select
                    value={intrusionMac}
                    onChange={(event) => setIntrusionMac(event.target.value)}
                    required
                  >
                    {devices.map((device) => (
                      <option key={device.mac_address} value={device.mac_address}>
                        {device.device_name || device.mac_address} · {device.mac_address}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Camera
                  <select
                    value={intrusionCameraId}
                    onChange={(event) => {
                      setIntrusionZoneDirty(false);
                      setIntrusionCameraId(event.target.value);
                    }}
                  >
                    {!intrusionCameras.length && <option value="">Default zone (all cameras)</option>}
                    {intrusionCameras.map((camera) => (
                      <option key={camera.camera_id} value={camera.camera_id}>
                        {camera.name || camera.camera_id}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {intrusionRules ? (
                <>
                  <label className="inline-check">
                    <input
                      type="checkbox"
                      checked={intrusionRules.schedule.always_active}
                      onChange={(event) => setIntrusionRules((current) => ({
                        ...current,
                        schedule: { ...current.schedule, always_active: event.target.checked },
                      }))}
                    />
                    Always detect (24 hours)
                  </label>
                  <div className="form-row">
                    <label>
                      Detect from
                      <input
                        type="time"
                        value={intrusionRules.schedule.start_time}
                        disabled={intrusionRules.schedule.always_active}
                        onChange={(event) => setIntrusionRules((current) => ({
                          ...current,
                          schedule: { ...current.schedule, start_time: event.target.value },
                        }))}
                      />
                    </label>
                    <label>
                      Detect until
                      <input
                        type="time"
                        value={intrusionRules.schedule.end_time}
                        disabled={intrusionRules.schedule.always_active}
                        onChange={(event) => setIntrusionRules((current) => ({
                          ...current,
                          schedule: { ...current.schedule, end_time: event.target.value },
                        }))}
                      />
                    </label>
                  </div>
                  <p className="muted">
                    Scheduled every day · timezone: {intrusionRules.schedule.timezone} (managed by the C# edge app)
                  </p>
                  <div className="form-row">
                    {["Left (X1)", "Top (Y1)", "Right (X2)", "Bottom (Y2)"].map((label, index) => (
                      <label key={label}>
                        Zone {label} (%)
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          value={(intrusionZone[index] * 100).toFixed(1)}
                          onChange={(event) => updateIntrusionZoneCoordinate(index, event.target.value)}
                        />
                      </label>
                    ))}
                  </div>
                </>
              ) : (
                <p className="muted">Loading device intrusion settings…</p>
              )}
              {intrusionStatus && <p className="form-message" role="status">{intrusionStatus}</p>}
              <div>
                <button className="button primary" type="submit" disabled={!intrusionRules || intrusionBusy || !intrusionMac}>
                  {intrusionBusy ? "Saving…" : "Save intrusion settings"}
                </button>
              </div>
            </form>
          </section>
        )}

        {isOwner && activeSection === "account" && (
          <section className="panel beneficiary-panel" id="beneficiaries">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">ACCOUNT ACCESS</p>
                <h2>Beneficiaries</h2>
                <p className="panel-description">
                  Grant existing VigorVision users view access to this account’s devices, events, and alerts.
                  Access can be revoked at any time.
                </p>
              </div>
              <span className="counter">{beneficiaries.length} people</span>
            </div>
            <form className="beneficiary-form" onSubmit={grantBeneficiary}>
              <label>
                Beneficiary email
                <input
                  type="email"
                  required
                  maxLength={255}
                  value={beneficiaryEmail}
                  onChange={(event) => setBeneficiaryEmail(event.target.value)}
                  placeholder="person@example.com"
                />
              </label>
              <button className="button primary" type="submit">Grant dashboard access</button>
            </form>
            {beneficiaryStatus && <p className="form-message" role="status">{beneficiaryStatus}</p>}
            <div className="beneficiary-list">
              {beneficiaries.length ? beneficiaries.map((beneficiary) => (
                <div className="beneficiary-item" key={beneficiary.id}>
                  <div className="user-avatar">{(beneficiary.name || beneficiary.email).slice(0, 1).toUpperCase()}</div>
                  <div><strong>{beneficiary.name}</strong><span>{beneficiary.email}</span></div>
                  <button className="button secondary compact" type="button" onClick={() => revokeBeneficiary(beneficiary)}>
                    Revoke access
                  </button>
                </div>
              )) : <EmptyState>No beneficiaries have access yet.</EmptyState>}
            </div>
          </section>
        )}

        {activeSection === "overview" && (
        <section className="content-grid">
          <article className="panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">LIVE ACCOUNT ACTIVITY</p>
                <h2>Notifications and verified evidence</h2>
              </div>
              <button className="button secondary compact" type="button" onClick={markNotificationsRead}>
                Mark all read
              </button>
            </div>
            <div className="feed-list">
              {events.slice(0, 10).map((event) => (
                <article className="feed-card threat" key={event.id || event.alert_id}>
                  <div className="feed-title">
                    <strong>{String(event.threat_class || "Threat").replaceAll("_", " ").toUpperCase()}</strong>
                    <StatusBadge value={`${Number(event.confidence || 0).toFixed(0)}%`} />
                  </div>
                  <p>{event.camera_id} · {event.mac_address}</p>
                  {event.overview && <p className="muted">{event.overview}</p>}
                  <time>{formatDate(event.created_at)}</time>
                  <MediaButtons event={event} openMedia={openMedia} />
                </article>
              ))}
              {notifications
                .filter((item) => ["subscription_active", "subscription_unpaid", "admin_message"].includes(item.kind))
                .slice(0, 8)
                .map((item) => (
                  <article className="feed-card notice" key={item.id}>
                    <div className="feed-title"><strong>{item.title}</strong><StatusBadge value={item.is_read ? "read" : "new"} /></div>
                    <p>{item.message}</p>
                    <time>{formatDate(item.created_at)}</time>
                  </article>
                ))}
              {!events.length && !notifications.length && (
                <EmptyState>Waiting for account-specific threat alerts or subscription updates.</EmptyState>
              )}
            </div>
            <button
              className="sound-button"
              type="button"
              onClick={enableSound}
            >
              {soundEnabled ? "Sound alerts enabled · test ring" : "Enable desktop and sound alerts"}
            </button>
            <button
              className="sound-button"
              type="button"
              onClick={pushEnabled ? disablePushAlerts : enablePushAlerts}
              disabled={pushBusy}
            >
              {pushBusy
                ? "Updating push alerts…"
                : pushEnabled
                  ? "Disable alerts on this browser"
                  : "Enable alerts when the page is closed"}
            </button>
            {pushStatus && <p className="form-message" role="status">{pushStatus}</p>}
            <p className="alert-help">
              Push alerts require browser permission and HTTPS. Browser or operating-system settings can still affect delivery.
            </p>
          </article>

          <article className="panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">EDGE SYSTEMS</p>
                <h2>Registered devices</h2>
              </div>
              {isOwner && <button className="button secondary compact" type="button" onClick={openPayment}>Manage plan</button>}
            </div>
            <div className="feed-list">
              {devices.length ? devices.map((device) => {
                const subscription = device.subscription || {};
                const activeClasses = subscription.allowed_to_start
                  ? subscription.selected_classes || []
                  : [];
                return (
                  <article className={`device-card ${subscription.paid ? "" : "inactive"}`} key={device.mac_address}>
                    <div className="feed-title">
                      <strong>{device.device_name || "Edge device"}</strong>
                      <StatusBadge value={subscription.status || "unpaid"} />
                    </div>
                    <p className="device-mac">{device.mac_address}</p>
                    <p>
                      {device.use_case || "Security monitoring"} · {Number(device.max_cameras || 0)} cameras
                      {device.nvr_ip ? ` · NVR ${device.nvr_ip}` : ""}
                    </p>
                    <p className="muted">
                      Configured: {(device.requested_classes || []).join(", ") || "None"}
                    </p>
                    <p className="muted">
                      Paid active classes: {activeClasses.join(", ") || "None"}
                    </p>
                    <p className="muted">
                      Autopay: {String(subscription.mandate_status || "not configured").replaceAll("_", " ")}
                      {subscription.expires_at ? ` · Expires ${new Date(subscription.expires_at).toLocaleDateString()}` : ""}
                    </p>
                    {subscription.pending_classes?.length > 0 && (
                      <p className="muted">Next cycle: {subscription.pending_classes.join(", ")}</p>
                    )}
                  </article>
                );
              }) : <EmptyState>No Edge devices linked to this account yet.</EmptyState>}
            </div>
          </article>
        </section>
        )}

        {activeSection === "events" && (
          <section className="panel event-panel" id="events">
            <div className="panel-heading event-heading">
              <div>
                <p className="eyebrow">AUDIT HISTORY</p>
                <h2>Event history · last 30 days</h2>
                <p className="panel-description">Events are scoped to the selected account.</p>
              </div>
              <div className="filters">
                <select value={macFilterInput} onChange={(event) => setMacFilterInput(event.target.value)} aria-label="Filter by device">
                  <option value="">All devices</option>
                  {devices.map((device) => (
                    <option value={device.mac_address} key={device.mac_address}>
                      {device.device_name} ({device.mac_address})
                    </option>
                  ))}
                </select>
                <input
                  value={classFilterInput}
                  onChange={(event) => setClassFilterInput(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter") applyEventFilters(); }}
                  placeholder="Filter threat class"
                  aria-label="Filter by threat class"
                />
                <button className="button primary compact" type="button" onClick={applyEventFilters}>
                  Apply
                </button>
              </div>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Date / time</th><th>Device</th><th>Camera</th><th>Threat class</th>
                    <th>Confidence</th><th>Evidence</th><th>Overview</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((event) => (
                    <tr key={event.id || event.alert_id}>
                      <td>{formatDate(event.created_at)}</td>
                      <td>{event.mac_address || "—"}</td>
                      <td>{event.camera_id || "—"}</td>
                      <td><span className="threat-label">{event.threat_class || "—"}</span></td>
                      <td>{Number(event.confidence || 0).toFixed(0)}%</td>
                      <td className="evidence-actions">
                        {(event.crop_url || event.snapshot_url) && (
                          <button className="text-button" type="button" onClick={() => openMedia(event.crop_url || event.snapshot_url, "image", `${event.threat_class} · ${event.camera_id}`, event.overview)}>
                            View frame
                          </button>
                        )}
                        {event.video_url && (
                          <button className="text-button" type="button" onClick={() => openMedia(event.video_url, "video", `Video buffer · ${event.camera_id}`, event.overview)}>
                            Play clip
                          </button>
                        )}
                        {!event.crop_url && !event.snapshot_url && !event.video_url && "—"}
                      </td>
                      <td className="overview-cell">{event.overview || "—"}</td>
                    </tr>
                  ))}
                  {!events.length && (
                    <tr><td className="empty-cell" colSpan="7">No events match these filters in the last 30 days.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
        <footer className="page-footer">VigorVision · Account activity and subscription status are verified by the backend.</footer>
      </main>

      {paymentOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPaymentOpen(false); }}>
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="payment-title">
            <div className="modal-heading">
              <div><p className="eyebrow">SECURE BILLING</p><h2 id="payment-title">Subscription plan</h2></div>
              <button className="icon-button" type="button" onClick={() => setPaymentOpen(false)} aria-label="Close">×</button>
            </div>
            <label>
              Device
              <select value={paymentMac} onChange={(event) => selectPaymentDevice(event.target.value)}>
                {devices.map((device) => (
                  <option value={device.mac_address} key={device.mac_address}>
                    {device.device_name} ({device.mac_address})
                  </option>
                ))}
              </select>
            </label>
            {devicesForPayment && (
              <>
                <p className="muted">
                  {Number(devicesForPayment.max_cameras || 1)} configured camera(s) ·
                  {" "}paid now: {activeClassesForPayment.join(", ") || "none"}
                </p>
                {pendingClasses.length > 0 && (
                  <p className="muted">Already scheduled next cycle: {pendingClasses.join(", ")}</p>
                )}
                <div className="classes-grid">
                  {serviceCatalog.map((service) => {
                    const grandfathered = activeClassesForPayment.includes(service.service_id);
                    return (
                    <label className="class-option" key={service.service_id}>
                      <input
                        type="checkbox"
                        checked={paymentClasses.includes(service.service_id)}
                        disabled={!service.available_for_new && !grandfathered}
                        onChange={() => togglePaymentClass(service.service_id)}
                      />
                      <span>{service.display_name}</span>
                      <small>
                        INR {Number(service.monthly_price_inr)} / camera / month
                        {!service.available_for_new && grandfathered ? " · existing plan" : ""}
                        {!service.enabled_for_new && !grandfathered ? " · retired" : ""}
                        {service.enabled_for_new && !service.inference_available ? " · not deployed" : ""}
                      </small>
                    </label>
                    );
                  })}
                </div>
                <div className="price-summary">
                  <span>Estimated monthly renewal</span>
                  <strong>INR {monthlyTotal.toFixed(2)}</strong>
                </div>
                <p className="muted">
                  Editing an active plan keeps the current paid classes until the period ends.
                  The existing autopay is cancelled and a new mandate must be authorized; the next charge is scheduled from the new period start.
                </p>
                {paymentMessage && <p className="form-message" role="status">{paymentMessage}</p>}
                <button className="button primary full" type="button" onClick={beginCheckoutReview}>
                  Review changes and checkout
                </button>
              </>
            )}
            {!devices.length && <EmptyState>No registered devices are available for payment.</EmptyState>}
          </section>
        </div>
      )}

      {reviewPlan && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="review-title">
            <div className="modal-heading">
              <div><p className="eyebrow">CONFIRM PLAN</p><h2 id="review-title">Review class changes</h2></div>
            </div>
            <p><strong>Paid active classes:</strong> {activeClassesForPayment.join(", ") || "None"}</p>
            <p><strong>Selected plan:</strong> {reviewPlan.selected.join(", ")}</p>
            {selectedAdditions.length > 0 && <p><strong>New classes:</strong> {selectedAdditions.join(", ")}. They are scheduled for the next paid period.</p>}
            {selectedRemovals.length > 0 && <p><strong>Removed classes:</strong> {selectedRemovals.join(", ")}. They remain active through the paid expiry.</p>}
            <p><strong>Monthly renewal:</strong> INR {monthlyTotal.toFixed(2)}</p>
            <p className="muted">Editing cancels the existing autopay. Authorize the new Razorpay mandate; payment is scheduled for the next period, not charged immediately for an active-month edit.</p>
            {paymentMessage && <p className="form-message" role="status">{paymentMessage}</p>}
            <div className="modal-actions">
              <button className="button secondary" type="button" disabled={paymentBusy} onClick={() => setReviewPlan(null)}>Go back</button>
              <button className="button primary" type="button" disabled={paymentBusy} onClick={confirmCheckout}>
                {paymentBusy ? "Preparing checkout…" : "Continue to secure checkout"}
              </button>
            </div>
          </section>
        </div>
      )}

      {(media || mediaBusy || mediaError) && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeMedia(); }}>
          <section className="modal-card media-modal" role="dialog" aria-modal="true" aria-labelledby="media-title">
            <div className="modal-heading">
              <div><p className="eyebrow">VERIFIED EVIDENCE</p><h2 id="media-title">{media?.title || "Captured evidence"}</h2></div>
              <button className="icon-button" type="button" onClick={closeMedia} aria-label="Close">×</button>
            </div>
            {mediaBusy && <p className="muted">Loading protected evidence…</p>}
            {mediaError && <p className="alert error" role="alert">{mediaError}</p>}
            {media?.type === "image" && <img className="media-content" src={media.src} alt={media.title} />}
            {media?.type === "video" && <video className="media-content" src={media.src} controls autoPlay />}
            {media?.caption && <p className="muted">{media.caption}</p>}
          </section>
        </div>
      )}
    </div>
  );
}

function MediaButtons({ event, openMedia }) {
  return (
    <div className="media-actions">
      {event.snapshot_url && (
        <button className="text-button" type="button" onClick={() => openMedia(event.snapshot_url, "image", `Snapshot · ${event.camera_id}`, event.overview)}>
          Snapshot
        </button>
      )}
      {event.crop_url && (
        <button className="text-button" type="button" onClick={() => openMedia(event.crop_url, "image", `Detected crop · ${event.camera_id}`, event.overview)}>
          Crop
        </button>
      )}
      {event.video_url && (
        <button className="text-button" type="button" onClick={() => openMedia(event.video_url, "video", `Video buffer · ${event.camera_id}`, event.overview)}>
          Play clip
        </button>
      )}
    </div>
  );
}

export default App;
