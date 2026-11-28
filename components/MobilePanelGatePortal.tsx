"use client";

import { useState, useEffect } from "react";
import {
  ShieldCheck,
  ShieldAlert,
  Lock,
  ArrowRight,
  Landmark,
  Clock,
  RefreshCw,
  KeyRound,
  Eye,
  EyeOff,
  Smartphone,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";

type SelectableUser = {
  username: string;
  fullName: string;
  role: "admin" | "staff";
  mustChangePassword?: boolean;
};

export default function MobilePanelGatePortal({
  panelUrl,
  appTitle = "Kömür Dağıtım ve Saha Takip Sistemi",
  postApprovePath = "/",
}: {
  panelUrl: string;
  appTitle?: string;
  postApprovePath?: string;
}) {
  const [detectedMobileOrApp, setDetectedMobileOrApp] = useState<boolean | null>(
    null
  );
  const [showMobileGate, setShowMobileGate] = useState(false);

  const [users, setUsers] = useState<SelectableUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  // 2FA state
  const [requires2FA, setRequires2FA] = useState(false);
  const [totpCode, setTotpCode] = useState("");

  // First-login password change state
  const [mustChangePw, setMustChangePw] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Admin approval waiting state
  const [pendingApproval, setPendingApproval] = useState<{
    requestId: string;
    username: string;
    fullName: string;
  } | null>(null);
  const [approvedSuccess, setApprovedSuccess] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const ua = window.navigator.userAgent || "";
    const isStandalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone ===
        true ||
      document.referrer.startsWith("android-app://");
    const isWebView = /; wv\)|Capacitor|VakifPanelMobile/i.test(ua);
    const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
    const isSmallViewport = window.innerWidth < 900;

    const mobileContext =
      isStandalone || isWebView || isMobileUa || isSmallViewport;
    setDetectedMobileOrApp(mobileContext);
    setShowMobileGate(mobileContext);
  }, []);

  useEffect(() => {
    if (!showMobileGate) return;
    let cancelled = false;
    setLoadingUsers(true);
    fetch("/api/sso/mobile-auth", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data?.users)
          ? (data.users as SelectableUser[])
          : [];
        setUsers(list);
        if (list.length > 0) {
          const staffFirst =
            list.find((u) => u.role === "staff") || list[0];
          setUsername((prev) => prev || staffFirst.username);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingUsers(false);
      });

    return () => {
      cancelled = true;
    };
  }, [showMobileGate]);

  // Poll approval status every 3s while waiting for Admin
  useEffect(() => {
    if (!pendingApproval) return;
    let active = true;

    const checkApproval = async () => {
      try {
        const res = await fetch("/api/sso/mobile-auth", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "poll",
            username: pendingApproval.username,
            requestId: pendingApproval.requestId,
          }),
        });
        if (!active || !res.ok) return;
        const data = await res.json();

        if (data.status === "approved") {
          active = false;
          setApprovedSuccess(true);
          setTimeout(() => {
            window.location.replace(data.redirectTo || postApprovePath);
          }, 600);
        } else if (data.status === "rejected") {
          active = false;
          setPendingApproval(null);
          setErrorMsg("Giriş izni talebiniz yönetici tarafından reddedildi.");
        } else if (data.status === "expired") {
          active = false;
          setPendingApproval(null);
          setErrorMsg("Onay isteği zaman aşımına uğradı, lütfen tekrar deneyin.");
        }
      } catch {
        // transient network blip in field
      }
    };

    const timer = setInterval(checkApproval, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [pendingApproval, postApprovePath]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");

    if (!username.trim() || !password) {
      setErrorMsg("Lütfen personel seçip panel şifrenizi giriniz.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/sso/mobile-auth", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "login",
          username: username.trim(),
          password,
          ...(requires2FA ? { totpCode: totpCode.trim() } : {}),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Giriş doğrulanamadı.");
        return;
      }

      if (data.status === "requires_2fa") {
        setRequires2FA(true);
        setInfoMsg("Authenticator uygulamanızdaki 6 haneli doğrulama kodunu giriniz.");
        return;
      }

      if (data.status === "must_change_password") {
        setMustChangePw(true);
        setInfoMsg("İlk girişiniz olduğu için lütfen yeni kişisel şifrenizi belirleyiniz.");
        return;
      }

      if (data.status === "pending_approval" && data.requestId) {
        setPendingApproval({
          requestId: data.requestId,
          username: data.username,
          fullName: data.fullName,
        });
        return;
      }

      if (data.status === "approved") {
        setApprovedSuccess(true);
        window.location.replace(data.redirectTo || postApprovePath);
      }
    } catch {
      setErrorMsg("Sunucu bağlantısı kurulamadı. Lütfen internetinizi kontrol edin.");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordChangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    if (newPassword.length < 6) {
      setErrorMsg("Yeni şifre en az 6 karakter olmalıdır.");
      return;
    }
    if (newPassword === "12345") {
      setErrorMsg("Yeni şifre varsayılan şifre (12345) olamaz.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg("Yeni şifre ve tekrarı eşleşmiyor.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/sso/mobile-auth", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "change_password",
          username: username.trim(),
          currentPassword: password,
          newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Şifre güncellenemedi.");
        return;
      }

      setMustChangePw(false);
      setPassword(newPassword);

      if (data.status === "pending_approval" && data.requestId) {
        setPendingApproval({
          requestId: data.requestId,
          username: data.username,
          fullName: data.fullName,
        });
      } else if (data.status === "approved") {
        setApprovedSuccess(true);
        window.location.replace(data.redirectTo || postApprovePath);
      }
    } catch {
      setErrorMsg("Sunucuya ulaşılamadı.");
    } finally {
      setSubmitting(false);
    }
  };

  // Prevent hydration flicker before client detection completes
  if (detectedMobileOrApp === null) {
    return (
      <div
        style={{
          minHeight: "100dvh",
          background: "linear-gradient(135deg, #020617 0%, #0f172a 60%, #172554 100%)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#f8fafc",
          fontFamily: "system-ui, -apple-system, sans-serif",
          fontSize: "13px",
          fontWeight: 700,
        }}
      >
        Güvenli oturum durumu kontrol ediliyor...
      </div>
    );
  }

  // DESKTOP VIEW: Classic Direct Access Blocked screen
  if (!showMobileGate) {
    return (
      <div
        style={{
          minHeight: "100vh",
          background: "linear-gradient(135deg, #020617 0%, #0f172a 55%, #172554 100%)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "16px",
          position: "relative",
          overflow: "hidden",
          fontFamily: "var(--font-sans, Inter, system-ui, -apple-system, sans-serif)",
        }}
      >
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            opacity: 0.1,
            pointerEvents: "none",
            backgroundImage:
              "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.25) 1px, transparent 0)",
            backgroundSize: "32px 32px",
          }}
        />

        <div style={{ width: "100%", maxWidth: "512px", position: "relative", zIndex: 10 }}>
          <div style={{ textAlign: "center", marginBottom: "24px" }}>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: "64px",
                height: "64px",
                borderRadius: "16px",
                background: "linear-gradient(135deg, #fbbf24 0%, #d97706 100%)",
                color: "#020617",
                boxShadow: "0 20px 25px -5px rgba(245, 158, 11, 0.22)",
                marginBottom: "16px",
                border: "1px solid rgba(252, 211, 77, 0.4)",
              }}
            >
              <Landmark style={{ width: 32, height: 32 }} />
            </div>
            <p
              style={{
                fontSize: "12px",
                fontWeight: 700,
                letterSpacing: "0.22em",
                color: "#fbbf24",
                textTransform: "uppercase",
                margin: "0 0 4px 0",
              }}
            >
              T.C. Edirne Valiliği
            </p>
            <h1
              style={{
                fontSize: "20px",
                fontWeight: 700,
                color: "#ffffff",
                letterSpacing: "-0.02em",
                margin: 0,
              }}
            >
              Sosyal Yardımlaşma ve Dayanışma Vakfı
            </h1>
          </div>

          <div
            style={{
              background: "rgba(255, 255, 255, 0.96)",
              backdropFilter: "blur(20px)",
              borderRadius: "24px",
              boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.45)",
              border: "1px solid rgba(255, 255, 255, 0.2)",
              padding: "34px 32px",
              textAlign: "center",
            }}
          >
            <div
              style={{
                margin: "0 auto 20px auto",
                width: "56px",
                height: "56px",
                borderRadius: "16px",
                background: "#fee2e2",
                color: "#dc2626",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <ShieldAlert style={{ width: 28, height: 28 }} />
            </div>

            <div style={{ marginBottom: "24px" }}>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "4px 12px",
                  borderRadius: "9999px",
                  fontSize: "12px",
                  fontWeight: 700,
                  background: "#fef2f2",
                  color: "#b91c1c",
                  border: "1px solid #fecaca",
                }}
              >
                <Lock style={{ width: 14, height: 14 }} />
                Doğrudan Erişim Engellendi
              </span>

              <h2
                style={{
                  fontSize: "20px",
                  fontWeight: 700,
                  color: "#0f172a",
                  margin: "12px 0 8px 0",
                }}
              >
                Yetkisiz veya Doğrudan Giriş Yapılamaz
              </h2>

              <p
                style={{
                  fontSize: "14px",
                  color: "#475569",
                  lineHeight: 1.65,
                  margin: 0,
                }}
              >
                Bu sisteme doğrudan bağlantı (URL) üzerinden erişim güvenlik politikası gereği
                kapatılmıştır. Sisteme yalnızca{" "}
                <strong style={{ color: "#0f172a" }}>Merkezi Erişim Paneli</strong> üzerinden
                güvenli SSO doğrulaması yapılarak giriş sağlanabilir.
              </p>
            </div>

            <div
              style={{
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
                borderRadius: "16px",
                padding: "16px",
                fontSize: "12px",
                color: "#475569",
                textAlign: "left",
                marginBottom: "20px",
                lineHeight: 1.6,
              }}
            >
              <p style={{ fontWeight: 700, color: "#1e293b", margin: "0 0 6px 0" }}>
                Nasıl Giriş Yapılır?
              </p>
              <p style={{ margin: "0 0 6px 0" }}>
                1. Merkezi panele gidin ve yetkili hesabınızla oturum açın.
              </p>
              <p style={{ margin: 0 }}>
                2. Panel üzerinden ilgili sistem kartındaki <strong>Güvenli Geçiş (SSO)</strong>{" "}
                butonuna tıklayın.
              </p>
            </div>

            <a
              href={panelUrl}
              style={{
                width: "100%",
                boxSizing: "border-box",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                padding: "14px 24px",
                borderRadius: "16px",
                background: "#0f172a",
                color: "#ffffff",
                fontSize: "14px",
                fontWeight: 700,
                textDecoration: "none",
                boxShadow: "0 10px 15px -3px rgba(15, 23, 42, 0.25)",
              }}
            >
              <span>Merkezi Panele Git</span>
              <ArrowRight style={{ width: 16, height: 16 }} />
            </a>
          </div>
        </div>
      </div>
    );
  }

  // MOBILE APP / PWA IN-APP CENTRAL PANEL LOGIN & ADMIN APPROVAL GATE
  const inputStyle: React.CSSProperties = {
    width: "100%",
    boxSizing: "border-box",
    padding: "12px 14px",
    borderRadius: "12px",
    border: "1px solid #cbd5e1",
    background: "#ffffff",
    color: "#0f172a",
    fontSize: "14px",
    fontWeight: 600,
    outline: "none",
  };

  return (
    <div
      style={{
        minHeight: "100dvh",
        background: "linear-gradient(145deg, #020617 0%, #0f172a 55%, #1e293b 100%)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        fontFamily: "var(--font-sans, Inter, system-ui, -apple-system, sans-serif)",
      }}
    >
      <div style={{ width: "100%", maxWidth: "440px" }}>
        {/* Top Mobile Security Header */}
        <div
          style={{
            background: "#020617",
            border: "1px solid #1e293b",
            borderBottom: "none",
            borderTopLeftRadius: "22px",
            borderTopRightRadius: "22px",
            padding: "20px 20px 18px 20px",
            color: "#ffffff",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <div
              style={{
                width: "46px",
                height: "46px",
                borderRadius: "13px",
                background: "#0f172a",
                border: "1.5px solid rgba(251, 191, 36, 0.6)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#fbbf24",
                flexShrink: 0,
              }}
            >
              <ShieldCheck style={{ width: 24, height: 24 }} />
            </div>
            <div style={{ minWidth: 0 }}>
              <span
                style={{
                  display: "block",
                  fontSize: "10px",
                  fontWeight: 800,
                  letterSpacing: "0.14em",
                  color: "#fbbf24",
                  textTransform: "uppercase",
                }}
              >
                Merkezi Yönetim Paneli • Mobil Kapı
              </span>
              <h1
                style={{
                  margin: "2px 0 0 0",
                  fontSize: "16px",
                  fontWeight: 800,
                  color: "#ffffff",
                  lineHeight: 1.25,
                }}
              >
                {appTitle}
              </h1>
            </div>
          </div>

          <div
            style={{
              marginTop: "12px",
              padding: "8px 11px",
              borderRadius: "10px",
              background: "rgba(30, 41, 59, 0.7)",
              border: "1px solid rgba(51, 65, 85, 0.8)",
              fontSize: "11.5px",
              color: "#cbd5e1",
              lineHeight: 1.45,
              display: "flex",
              alignItems: "center",
              gap: "8px",
            }}
          >
            <Smartphone style={{ width: 15, height: 15, color: "#38bdf8", flexShrink: 0 }} />
            <span>
              Uygulamaya devam etmek için <strong>Merkezi Panel</strong> hesabınızla oturum izni alınız.
            </span>
          </div>
        </div>

        {/* Main White Form Card */}
        <div
          style={{
            background: "#ffffff",
            borderBottomLeftRadius: "22px",
            borderBottomRightRadius: "22px",
            padding: "22px 20px 24px 20px",
            boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.5)",
          }}
        >
          {approvedSuccess ? (
            <div style={{ textAlign: "center", padding: "18px 8px" }}>
              <div
                style={{
                  width: "52px",
                  height: "52px",
                  borderRadius: "16px",
                  background: "#dcfce7",
                  color: "#15803d",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto 12px auto",
                }}
              >
                <CheckCircle2 style={{ width: 28, height: 28 }} />
              </div>
              <h2 style={{ margin: "0 0 6px 0", fontSize: "16px", fontWeight: 800, color: "#0f172a" }}>
                Panel Oturum İzni Onaylandı
              </h2>
              <p style={{ margin: 0, fontSize: "13px", color: "#475569" }}>
                Uygulama giriş ekranına yönlendiriliyorsunuz...
              </p>
            </div>
          ) : pendingApproval ? (
            <div style={{ textAlign: "center", padding: "6px 0" }}>
              <div
                style={{
                  width: "52px",
                  height: "52px",
                  borderRadius: "16px",
                  background: "#fef3c7",
                  border: "1px solid #fcd34d",
                  color: "#b45309",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto 14px auto",
                }}
              >
                <Clock style={{ width: 26, height: 26 }} />
              </div>

              <h2
                style={{
                  margin: "0 0 6px 0",
                  fontSize: "16px",
                  fontWeight: 800,
                  color: "#0f172a",
                }}
              >
                Yönetici Onayı Bekleniyor
              </h2>
              <p
                style={{
                  margin: "0 0 6px 0",
                  fontSize: "13px",
                  fontWeight: 700,
                  color: "#1e293b",
                }}
              >
                {pendingApproval.fullName} (@{pendingApproval.username})
              </p>
              <p
                style={{
                  margin: "0 0 16px 0",
                  fontSize: "12.5px",
                  color: "#475569",
                  lineHeight: 1.55,
                }}
              >
                Mobil giriş izni talebiniz <strong>Yönetici telefonuna anlık bildirim</strong> olarak iletildi. Yönetici onayladığında belirlenen oturum süresi boyunca uygulama otomatik olarak açılacaktır.
              </p>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  padding: "11px 14px",
                  borderRadius: "12px",
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  fontSize: "12px",
                  fontWeight: 700,
                  color: "#1d4ed8",
                  marginBottom: "14px",
                }}
              >
                <RefreshCw style={{ width: 15, height: 15 }} />
                <span>Onay durumu 3 saniyede bir otomatik kontrol ediliyor...</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setPendingApproval(null);
                  setErrorMsg("");
                }}
                style={{
                  width: "100%",
                  padding: "11px 14px",
                  borderRadius: "12px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#334155",
                  fontSize: "12px",
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                İsteği İptal Et / Hesap Değiştir
              </button>
            </div>
          ) : mustChangePw ? (
            <form onSubmit={handlePasswordChangeSubmit}>
              <h2 style={{ margin: "0 0 6px 0", fontSize: "15px", fontWeight: 800, color: "#0f172a" }}>
                İlk Giriş Şifre Yenileme
              </h2>
              <p style={{ margin: "0 0 14px 0", fontSize: "12px", color: "#64748b" }}>
                Devam etmeden önce en az 6 karakterli yeni panel şifrenizi belirleyiniz.
              </p>

              {errorMsg && (
                <div
                  style={{
                    marginBottom: "12px",
                    padding: "10px 12px",
                    borderRadius: "10px",
                    background: "#fef2f2",
                    border: "1px solid #fecaca",
                    color: "#b91c1c",
                    fontSize: "12px",
                    fontWeight: 700,
                  }}
                >
                  {errorMsg}
                </div>
              )}

              <div style={{ marginBottom: "12px" }}>
                <label style={{ display: "block", fontSize: "11px", fontWeight: 800, color: "#334155", marginBottom: "5px", textTransform: "uppercase" }}>
                  Yeni Panel Şifresi
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="En az 6 karakter"
                  style={inputStyle}
                />
              </div>

              <div style={{ marginBottom: "16px" }}>
                <label style={{ display: "block", fontSize: "11px", fontWeight: 800, color: "#334155", marginBottom: "5px", textTransform: "uppercase" }}>
                  Yeni Şifre Tekrar
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Yeni şifreyi tekrar girin"
                  style={inputStyle}
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                style={{
                  width: "100%",
                  padding: "13px 16px",
                  borderRadius: "12px",
                  border: "none",
                  background: "#1d4ed8",
                  color: "#ffffff",
                  fontSize: "13px",
                  fontWeight: 800,
                  cursor: "pointer",
                  opacity: submitting ? 0.65 : 1,
                }}
              >
                {submitting ? "Kaydediliyor..." : "Şifreyi Güncelle ve İzin İste"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit}>
              <div style={{ marginBottom: "14px" }}>
                <h2 style={{ margin: "0 0 3px 0", fontSize: "15px", fontWeight: 800, color: "#0f172a" }}>
                  Merkezi Panel Oturum Doğrulaması
                </h2>
                <p style={{ margin: 0, fontSize: "12px", color: "#64748b" }}>
                  Panel oturumunuz sona erdi veya henüz başlatılmadı. Buradan giriş yaparak uygulamaya devam edebilirsiniz.
                </p>
              </div>

              {errorMsg && (
                <div
                  style={{
                    marginBottom: "12px",
                    padding: "10px 12px",
                    borderRadius: "10px",
                    background: "#fef2f2",
                    border: "1px solid #fecaca",
                    color: "#b91c1c",
                    fontSize: "12px",
                    fontWeight: 700,
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "8px",
                  }}
                >
                  <AlertCircle style={{ width: 16, height: 16, flexShrink: 0, marginTop: 1 }} />
                  <span>{errorMsg}</span>
                </div>
              )}

              {infoMsg && (
                <div
                  style={{
                    marginBottom: "12px",
                    padding: "10px 12px",
                    borderRadius: "10px",
                    background: "#eff6ff",
                    border: "1px solid #bfdbfe",
                    color: "#1e40af",
                    fontSize: "12px",
                    fontWeight: 700,
                  }}
                >
                  {infoMsg}
                </div>
              )}

              <div style={{ marginBottom: "12px" }}>
                <label
                  htmlFor="mobile-panel-user"
                  style={{
                    display: "block",
                    fontSize: "11px",
                    fontWeight: 800,
                    color: "#334155",
                    marginBottom: "5px",
                    textTransform: "uppercase",
                  }}
                >
                  Personel / Kullanıcı Seçimi
                </label>
                {users.length > 0 ? (
                  <select
                    id="mobile-panel-user"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      setRequires2FA(false);
                      setErrorMsg("");
                    }}
                    style={inputStyle}
                  >
                    {users.map((u) => (
                      <option key={u.username} value={u.username}>
                        {u.fullName} (@{u.username}) — {u.role === "admin" ? "Yönetici" : "Personel"}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="mobile-panel-user"
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={loadingUsers ? "Kullanıcılar yükleniyor..." : "Kullanıcı adınız (ör. tezcan)"}
                    style={inputStyle}
                    required
                  />
                )}
              </div>

              <div style={{ marginBottom: requires2FA ? "12px" : "16px" }}>
                <label
                  htmlFor="mobile-panel-pw"
                  style={{
                    display: "block",
                    fontSize: "11px",
                    fontWeight: 800,
                    color: "#334155",
                    marginBottom: "5px",
                    textTransform: "uppercase",
                  }}
                >
                  Merkezi Panel Şifresi
                </label>
                <div style={{ position: "relative" }}>
                  <input
                    id="mobile-panel-pw"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Panel şifrenizi giriniz"
                    style={{ ...inputStyle, paddingRight: "42px" }}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"}
                    style={{
                      position: "absolute",
                      right: "8px",
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "transparent",
                      border: "none",
                      color: "#64748b",
                      padding: "6px",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                    }}
                  >
                    {showPassword ? (
                      <EyeOff style={{ width: 18, height: 18 }} />
                    ) : (
                      <Eye style={{ width: 18, height: 18 }} />
                    )}
                  </button>
                </div>
              </div>

              {requires2FA && (
                <div style={{ marginBottom: "16px" }}>
                  <label
                    htmlFor="mobile-panel-totp"
                    style={{
                      display: "block",
                      fontSize: "11px",
                      fontWeight: 800,
                      color: "#334155",
                      marginBottom: "5px",
                      textTransform: "uppercase",
                    }}
                  >
                    6 Haneli 2FA Authenticator Kodu
                  </label>
                  <input
                    id="mobile-panel-totp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                    style={{
                      ...inputStyle,
                      textAlign: "center",
                      letterSpacing: "0.3em",
                      fontSize: "18px",
                      fontFamily: "monospace",
                    }}
                    required
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  padding: "14px 18px",
                  borderRadius: "13px",
                  border: "none",
                  background: "#1d4ed8",
                  color: "#ffffff",
                  fontSize: "13px",
                  fontWeight: 800,
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                  cursor: "pointer",
                  boxShadow: "0 6px 16px rgba(29, 78, 216, 0.28)",
                  opacity: submitting ? 0.65 : 1,
                }}
              >
                <KeyRound style={{ width: 16, height: 16 }} />
                <span>
                  {submitting
                    ? "Doğrulanıyor..."
                    : requires2FA
                    ? "2FA Doğrula ve Uygulamayı Aç"
                    : "Panel Girişi Yap & Uygulamaya Geç"}
                </span>
              </button>
            </form>
          )}
        </div>

        <p
          style={{
            textAlign: "center",
            fontSize: "11px",
            color: "#64748b",
            marginTop: "16px",
          }}
        >
          HMAC-SHA256 Şifreli Merkezi Oturum Denetimi • Tüm giriş talepleri kayıt altındadır.
        </p>
      </div>
    </div>
  );
}
