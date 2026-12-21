import { useState } from "react";
import {
  Activity, Archive, Bell, Building2, ChevronDown, FileText,
  LayoutDashboard, Menu, MessageSquare, Search, Settings, ShieldCheck,
  Users, WifiOff
} from "lucide-react";

type Section = "overview" | "messages" | "departments" | "employees" | "files" | "audit" | "settings";

const navigation: { id: Section; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "overview", label: "لوحة المعلومات", icon: LayoutDashboard },
  { id: "messages", label: "المراسلات", icon: MessageSquare },
  { id: "departments", label: "الأقسام", icon: Building2 },
  { id: "employees", label: "الموظفون", icon: Users },
  { id: "files", label: "الملفات", icon: FileText },
  { id: "audit", label: "سجل النشاط", icon: Activity },
  { id: "settings", label: "الإعدادات", icon: Settings }
];

export default function App() {
  const [active, setActive] = useState<Section>("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [query, setQuery] = useState("");

  const activeLabel = navigation.find((item) => item.id === active)?.label ?? "لوحة المعلومات";

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark"><Building2 size={23} /></div>
          <div><strong>WISAM CONNECT</strong><span>التواصل المؤسسي</span></div>
        </div>
        <div className="org-switch"><span className="org-icon"><Building2 size={17} /></span><span><b>المؤسسة</b><small>بيئة العمل الرئيسية</small></span><ChevronDown size={16} /></div>
        <div className="nav-caption">القائمة الرئيسية</div>
        <nav>
          {navigation.map(({ id, label, icon: Icon }) => (
            <button key={id} className={active === id ? "nav-item active" : "nav-item"} onClick={() => { setActive(id); setSidebarOpen(false); }}>
              <Icon size={19} /><span>{label}</span>{id === "messages" && <i className="nav-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom"><ShieldCheck size={17} /><span>بيئة مؤسسية محمية</span></div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="فتح القائمة" onClick={() => setSidebarOpen(!sidebarOpen)}><Menu size={20} /></button>
          <div className="breadcrumb">مساحة العمل <span>/</span> <b>{activeLabel}</b></div>
          <div className="top-actions">
            <div className="connection"><WifiOff size={15} /><span>وضع التطوير</span></div>
            <button className="icon-button" aria-label="الإشعارات"><Bell size={19} /><i /></button>
            <div className="profile"><div className="avatar">م</div><span><b>مدير النظام</b><small>المسؤول الرئيسي</small></span><ChevronDown size={15} /></div>
          </div>
        </header>

        <section className="content">
          <div className="welcome-row">
            <div><div className="eyebrow">مساحة الإدارة المركزية</div><h1>{activeLabel}</h1><p>مرحباً بك في منصة التواصل وتبادل المعلومات المؤسسية.</p></div>
            <div className="date-chip">WISAM INSTITUTIONAL CONNECT <span>•</span> الإصدار التأسيسي</div>
          </div>

          <div className="notice"><ShieldCheck size={19} /><div><b>المنصة قيد التأسيس</b><span>هذه واجهة أولية. لم يتم تفعيل تسجيل الدخول أو إدارة الحسابات بعد، ولن تظهر بيانات تشغيلية قبل ربط الخدمات وقاعدة البيانات.</span></div></div>

          <div className="section-heading"><div><h2>نظرة عامة</h2><p>ملخص وحدات النظام الأساسية</p></div><div className="search-box"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="بحث في وحدات النظام..." /></div></div>

          <div className="stats-grid">
            <article className="stat-card"><div className="stat-icon blue"><Users size={20} /></div><span>إدارة الموظفين</span><strong>—</strong><small>بانتظار ربط قاعدة البيانات</small></article>
            <article className="stat-card"><div className="stat-icon violet"><Building2 size={20} /></div><span>الأقسام الإدارية</span><strong>—</strong><small>بانتظار إعداد المؤسسة</small></article>
            <article className="stat-card"><div className="stat-icon green"><MessageSquare size={20} /></div><span>المراسلات</span><strong>—</strong><small>خدمة المراسلات قيد التطوير</small></article>
            <article className="stat-card"><div className="stat-icon amber"><Archive size={20} /></div><span>الملفات المتبادلة</span><strong>—</strong><small>خدمة الملفات قيد التطوير</small></article>
          </div>

          <div className="lower-grid">
            <article className="panel"><div className="panel-title"><div><h3>وحدات المنصة</h3><p>الوحدات المخطط تفعيلها</p></div><span className="muted-tag">خارطة التطوير</span></div>
              <div className="module-list">
                {[
                  ["إدارة الهوية والصلاحيات", "إنشاء حسابات الموظفين والتحكم بالصلاحيات", ShieldCheck],
                  ["المراسلات الفورية", "محادثات فردية وجماعية وبين الأقسام", MessageSquare],
                  ["تبادل الملفات", "إرسال واستلام الملفات مع سجل للعمليات", FileText],
                  ["المزامنة والعمل دون اتصال", "حفظ العمليات محلياً ومزامنتها عند الاتصال", Activity]
                ].filter(([name]) => String(name).includes(query) || !query).map(([name, desc, Icon]) => {
                  const ModuleIcon = Icon as typeof ShieldCheck;
                  return <div className="module-row" key={String(name)}><div className="module-icon"><ModuleIcon size={18} /></div><div><b>{String(name)}</b><span>{String(desc)}</span></div><span className="planned">مخطط</span></div>;
                })}
              </div>
            </article>
            <article className="panel security-panel"><div className="panel-title"><div><h3>الأمان والاتصال</h3><p>حالة مكونات البيئة</p></div><ShieldCheck size={20} /></div>
              <div className="security-state"><span className="state-indicator" /><div><b>الخدمات غير مربوطة بعد</b><small>لم يتم الاتصال بخادم المؤسسة</small></div></div>
              <div className="security-item"><span>قاعدة البيانات المركزية</span><b>غير مهيأة</b></div>
              <div className="security-item"><span>المزامنة المحلية</span><b>قيد التطوير</b></div>
              <div className="security-item"><span>تشفير الاتصال</span><b>يتطلب إعداد TLS</b></div>
            </article>
          </div>
          <footer>WISAM INSTITUTIONAL CONNECT <span>•</span> نظام مؤسسي للتراسل وتبادل الملفات</footer>
        </section>
      </main>
      {sidebarOpen && <button className="scrim" aria-label="إغلاق القائمة" onClick={() => setSidebarOpen(false)} />}
    </div>
  );
}