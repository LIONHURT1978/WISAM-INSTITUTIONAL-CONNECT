import { apiUrl, saveApiBaseUrl } from "./apiUrl";
import { useEffect, useState } from "react";
import AdminWorkspace from "./AdminWorkspace";
import MessagingWorkspace from "./MessagingWorkspace";
import FilesWorkspace from "./FilesWorkspace";
import {
  Activity, Bell, Building2, ChevronDown, FileText,
  LayoutDashboard, LogOut, Menu, MessageSquare, Search, Settings,
  ShieldCheck, Users, Wifi
} from "lucide-react";

type Section = "overview" | "messages" | "departments" | "employees" | "files" | "audit" | "settings";
type User = { id: string; username: string; displayName: string; isSuperAdmin: boolean };
const navigation: { id: Section; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "overview", label: "لوحة المعلومات", icon: LayoutDashboard },
  { id: "messages", label: "المراسلات", icon: MessageSquare },
  { id: "departments", label: "الأقسام", icon: Building2 },
  { id: "employees", label: "الموظفون", icon: Users },
  { id: "files", label: "الملفات", icon: FileText },
  { id: "audit", label: "سجل النشاط", icon: Activity },
  { id: "settings", label: "الإعدادات", icon: Settings }
];

async function api<T>(path: string, body?: unknown, token?: string): Promise<T> {
  const response = await fetch(apiUrl(path), {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error || "تعذر الاتصال بالخادم.");
  return data as T;
}

export default function App() {
  const [active, setActive] = useState<Section>("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [bootstrapRequired, setBootstrapRequired] = useState<boolean | null>(null);
  const [mode, setMode] = useState<"login" | "setup">("login");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [apiBaseUrl, setApiBaseUrl] = useState(localStorage.getItem("wisam.apiBaseUrl") || import.meta.env.VITE_API_BASE_URL || "");
  const [form, setForm] = useState({ setupSecret: "", organizationName: "", username: "", displayName: "", password: "" });

  useEffect(() => {
    api<{ bootstrapRequired: boolean }>("/auth/bootstrap/status")
      .then((result) => {
        setBootstrapRequired(result.bootstrapRequired);
        if (result.bootstrapRequired) setMode("setup");
      })
      .catch(() => setError("تعذر الوصول إلى الخادم. تأكد من تشغيل خدمة API وتطبيق ترحيلات قاعدة البيانات."));
  }, []);

  const saveServerAddress = () => {
    try {
      saveApiBaseUrl(apiBaseUrl);
      setError("");
      window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "عنوان الخادم غير صالح.");
    }
  };
  const submitAuth = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "setup") {
        const result = await api<{ token: string; user: User }>("/auth/bootstrap", form);
        setToken(result.token);
        setUser(result.user);
        setBootstrapRequired(false);
      } else {
        const result = await api<{ token: string; user: User }>("/auth/login", {
          username: form.username,
          password: form.password
        });
        setToken(result.token);
        setUser(result.user);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "حدث خطأ غير متوقع.");
    } finally {
      setBusy(false);
    }
  };

  if (!user || !token) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <div className="auth-brand"><div className="brand-mark"><Building2 size={24} /></div><div><strong>WISAM CONNECT</strong><span>منصة التواصل المؤسسي</span></div></div>
          <div className="auth-heading"><span className="eyebrow">{mode === "setup" ? "التهيئة الأولى للمؤسسة" : "بوابة الدخول الآمن"}</span><h1>{mode === "setup" ? "إنشاء مدير النظام الرئيسي" : "تسجيل الدخول"}</h1><p>{mode === "setup" ? "أنشئ حساب المسؤول الوحيد. بعد إتمام هذه الخطوة لن تتاح التهيئة مرة أخرى." : "أدخل بيانات حسابك للوصول إلى مساحة العمل المؤسسية."}</p></div>
          <form onSubmit={submitAuth} className="auth-form">
            {mode === "setup" && <>
              <label>رمز التهيئة لمرة واحدة<input required type="password" value={form.setupSecret} onChange={(e) => setForm({ ...form, setupSecret: e.target.value })} autoComplete="off" /></label>
              <label>اسم المؤسسة<input required minLength={2} value={form.organizationName} onChange={(e) => setForm({ ...form, organizationName: e.target.value })} /></label>
              <label>الاسم الكامل للمدير<input required minLength={2} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></label>
            </>}
            <label>اسم المستخدم<input required minLength={3} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoComplete="username" /></label>
            <label>كلمة المرور<input required minLength={mode === "setup" ? 12 : 1} type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete={mode === "setup" ? "new-password" : "current-password"} /></label>
            {error && <div className="auth-error" role="alert">{error}</div>}
            <button className="primary-button" disabled={busy || bootstrapRequired === null}>{busy ? "يرجى الانتظار..." : mode === "setup" ? "إنشاء المدير وبدء النظام" : "تسجيل الدخول"}</button>
          </form>
          {bootstrapRequired === false && <p className="auth-footnote"><ShieldCheck size={15} /> إنشاء حسابات الموظفين يتم حصراً بواسطة مدير النظام.</p>}
          {bootstrapRequired === true && <p className="auth-footnote"><ShieldCheck size={15} /> التهيئة متاحة مرة واحدة فقط، ولا يوجد تسجيل ذاتي للموظفين.</p>}
          <details className="server-config">
            <summary>إعداد عنوان خادم المؤسسة المحلي</summary>
            <label>عنوان API المحلي<input dir="ltr" value={apiBaseUrl} onChange={(event) => setApiBaseUrl(event.target.value)} placeholder="http://192.168.1.10:4000" /></label>
            <button type="button" className="secondary-button" onClick={saveServerAddress}>حفظ عنوان الخادم</button>
            <small>أدخل عنوان IP للحاسوب الرئيسي، مثال http://192.168.1.10:4000. استخدم HTTP داخل شبكة المؤسسة الخاصة فقط.</small>
          </details>
          {bootstrapRequired === false && <div className="auth-switch">WISAM INSTITUTIONAL CONNECT · نظام مؤسسي</div>}
        </div>
      </div>
    );
  }

  const activeLabel = navigation.find((item) => item.id === active)?.label ?? "لوحة المعلومات";
  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="brand"><div className="brand-mark"><Building2 size={23} /></div><div><strong>WISAM CONNECT</strong><span>التواصل المؤسسي</span></div></div>
        <div className="org-switch"><span className="org-icon"><Building2 size={17} /></span><span><b>المؤسسة</b><small>بيئة العمل الرئيسية</small></span><ChevronDown size={16} /></div>
        <div className="nav-caption">القائمة الرئيسية</div>
        <nav>{navigation.map(({ id, label, icon: Icon }) => <button key={id} className={active === id ? "nav-item active" : "nav-item"} onClick={() => { setActive(id); setSidebarOpen(false); }}><Icon size={19} /><span>{label}</span>{id === "messages" && <i className="nav-dot" />}</button>)}</nav>
        <div className="sidebar-bottom"><ShieldCheck size={17} /><span>بيئة مؤسسية محمية</span></div>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="فتح القائمة" onClick={() => setSidebarOpen(!sidebarOpen)}><Menu size={20} /></button>
          <div className="breadcrumb">مساحة العمل <span>/</span> <b>{activeLabel}</b></div>
          <div className="top-actions">
            <div className="connection"><Wifi size={15} /><span>متصل بالخادم</span></div>
            <button className="icon-button" aria-label="الإشعارات"><Bell size={19} /></button>
            <div className="profile"><div className="avatar">{user.displayName.slice(0, 1)}</div><span><b>{user.displayName}</b><small>{user.isSuperAdmin ? "مدير النظام الرئيسي" : "موظف"}</small></span></div>
            <button className="icon-button" aria-label="تسجيل الخروج" title="تسجيل الخروج" onClick={() => { setToken(null); setUser(null); setForm({ setupSecret: "", organizationName: "", username: "", displayName: "", password: "" }); }}><LogOut size={17} /></button>
          </div>
        </header>
        <section className="content">
          <div className="welcome-row"><div><div className="eyebrow">مساحة الإدارة المركزية</div><h1>{activeLabel}</h1><p>مرحباً {user.displayName}، أهلاً بك في منصة التواصل وتبادل المعلومات المؤسسية.</p></div><div className="date-chip">WISAM INSTITUTIONAL CONNECT <span>•</span> الإصدار التأسيسي</div></div>
          <div className="notice"><ShieldCheck size={19} /><div><b>تم تسجيل الدخول بنجاح</b><span>تم التحقق من حسابك من الخادم. يمكنك الآن إدارة الحسابات والأقسام والأدوار وسجل النشاط.</span></div></div>
          {active === "employees" || active === "departments" || active === "settings" || active === "audit" ? (
            <AdminWorkspace section={active} token={token} />
          ) : active === "overview" ? (
            <>
              <div className="section-heading"><div><h2>نظرة عامة</h2><p>ملخص وحدات النظام الأساسية</p></div><div className="search-box"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="بحث في وحدات النظام..." /></div></div>
              <div className="stats-grid">
                <article className="stat-card"><div className="stat-icon blue"><Users size={20} /></div><span>إدارة الموظفين</span><strong>متاحة</strong><small>إنشاء وتفعيل وتعطيل الحسابات</small></article>
                <article className="stat-card"><div className="stat-icon violet"><Building2 size={20} /></div><span>الأقسام الإدارية</span><strong>متاحة</strong><small>إنشاء الأقسام ومتابعة الموظفين</small></article>
                <article className="stat-card"><div className="stat-icon green"><ShieldCheck size={20} /></div><span>الأدوار والصلاحيات</span><strong>متاحة</strong><small>تعريف الأدوار وصلاحياتها</small></article>
                <article className="stat-card"><div className="stat-icon amber"><Activity size={20} /></div><span>سجل النشاط</span><strong>متاح</strong><small>مراجعة العمليات الإدارية</small></article>
              </div>
              <div className="lower-grid">
                <article className="panel"><div className="panel-title"><div><h3>وحدات المنصة</h3><p>الوحدات الجاري تطويرها</p></div><span className="muted-tag">خارطة التطوير</span></div><div className="module-list">
                  {[[ "إدارة الهوية والصلاحيات", "إنشاء حسابات الموظفين والتحكم بالصلاحيات", ShieldCheck ],[ "المراسلات الفورية", "محادثات فردية وجماعية وبين الأقسام", MessageSquare ],[ "تبادل الملفات", "إرسال واستلام الملفات مع سجل للعمليات", FileText ],[ "المزامنة والعمل دون اتصال", "حفظ العمليات محلياً ومزامنتها عند الاتصال", Activity ]].filter(([name]) => String(name).includes(query) || !query).map(([name, desc, Icon]) => { const ModuleIcon = Icon as typeof ShieldCheck; return <div className="module-row" key={String(name)}><div className="module-icon"><ModuleIcon size={18} /></div><div><b>{String(name)}</b><span>{String(desc)}</span></div><span className="planned">قيد التطوير</span></div>; })}
                </div></article>
                <article className="panel security-panel"><div className="panel-title"><div><h3>الأمان والاتصال</h3><p>حالة مكونات البيئة</p></div><ShieldCheck size={20} /></div><div className="security-state"><span className="state-indicator" /><div><b>الخدمات الأساسية متصلة</b><small>تم التحقق من الجلسة مع الخادم</small></div></div><div className="security-item"><span>المصادقة</span><b>مفعلة</b></div><div className="security-item"><span>التحكم الإداري</span><b>مدير رئيسي فقط</b></div><div className="security-item"><span>المراسلات والمزامنة</span><b>قيد التطوير</b></div></article>
              </div>
            </>
          ) : active === "messages" ? (
            <MessagingWorkspace token={token} currentUserId={user.id} />
          ) : active === "files" ? (
            <FilesWorkspace token={token} />
          ) : (
            <div className="admin-panel feature-placeholder"><div className="admin-panel-title"><MessageSquare size={20}/><div><b>الوحدة غير متاحة</b><span>هذه الوحدة قيد التطوير.</span></div></div></div>
          )}
          <footer>WISAM INSTITUTIONAL CONNECT <span>•</span> نظام مؤسسي للتراسل وتبادل الملفات</footer>
        </section>
      </main>
      {sidebarOpen && <button className="scrim" aria-label="إغلاق القائمة" onClick={() => setSidebarOpen(false)} />}
    </div>
  );
}