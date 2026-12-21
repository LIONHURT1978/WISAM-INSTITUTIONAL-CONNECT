import { apiUrl } from "./apiUrl";
import { FormEvent, useEffect, useState } from "react";
import { Plus, RefreshCw, ShieldCheck, Users, Building2, KeyRound, ClipboardList } from "lucide-react";

type Section = "departments" | "employees" | "audit" | "settings";
type Department = { id: string; name: string; code: string | null; created_at: string };
type Employee = { id: string; username: string; display_name: string; department_id: string | null; is_active: boolean; is_super_admin: boolean; created_at: string; roles?: { id: string; name: string }[] };
type Permission = { id: string; code: string; description: string };
type Role = { id: string; name: string; description: string | null; permissions: Permission[] };
type AuditEvent = { id: string; action: string; target_type: string | null; target_id: string | null; created_at: string; actor_username: string | null; actor_display_name: string | null };

async function request<T>(path: string, token: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(apiUrl(path), {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || result.error || "تعذر تنفيذ العملية.");
  return result as T;
}

export default function AdminWorkspace({ section, token }: { section: Section; token: string }) {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [employeeForm, setEmployeeForm] = useState({ username: "", displayName: "", password: "", departmentId: "", roleIds: [] as string[] });
  const [departmentForm, setDepartmentForm] = useState({ name: "", code: "" });
  const [roleForm, setRoleForm] = useState({ name: "", description: "", permissionIds: [] as string[] });

  const load = async () => {
    setLoading(true); setError("");
    try {
      if (section === "employees") {
        const [u, d, r] = await Promise.all([
          request<{ users: Employee[] }>("/admin/users", token),
          request<{ departments: Department[] }>("/admin/departments", token),
          request<{ roles: Role[] }>("/admin/roles", token)
        ]);
        setEmployees(u.users); setDepartments(d.departments); setRoles(r.roles);
      } else if (section === "departments") {
        const [d, u] = await Promise.all([
          request<{ departments: Department[] }>("/admin/departments", token),
          request<{ users: Employee[] }>("/admin/users", token)
        ]);
        setDepartments(d.departments); setEmployees(u.users);
      } else if (section === "settings") {
        const [r, p] = await Promise.all([
          request<{ roles: Role[] }>("/admin/roles", token),
          request<{ permissions: Permission[] }>("/admin/permissions", token)
        ]);
        setRoles(r.roles); setPermissions(p.permissions);
      } else if (section === "audit") {
        const a = await request<{ events: AuditEvent[] }>("/admin/audit", token);
        setEvents(a.events);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر تحميل البيانات.");
    } finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, [section, token]);

  const createEmployee = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      await request("/admin/users", token, "POST", {
        username: employeeForm.username,
        displayName: employeeForm.displayName,
        password: employeeForm.password,
        departmentId: employeeForm.departmentId || null,
        roleIds: employeeForm.roleIds
      });
      setEmployeeForm({ username: "", displayName: "", password: "", departmentId: "", roleIds: [] });
      setNotice("تم إنشاء حساب الموظف بنجاح.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر إنشاء الحساب."); }
    finally { setBusy(false); }
  };

  const toggleEmployee = async (employee: Employee) => {
    setBusy(true); setError(""); setNotice("");
    try {
      await request(`/admin/users/${employee.id}/status`, token, "PATCH", { isActive: !employee.is_active });
      setNotice(employee.is_active ? "تم تعطيل الحساب." : "تم تفعيل الحساب.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر تحديث الحساب."); }
    finally { setBusy(false); }
  };

  const createDepartment = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      await request("/admin/departments", token, "POST", departmentForm);
      setDepartmentForm({ name: "", code: "" }); setNotice("تمت إضافة القسم.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر إضافة القسم."); }
    finally { setBusy(false); }
  };

  const createRole = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      await request("/admin/roles", token, "POST", roleForm);
      setRoleForm({ name: "", description: "", permissionIds: [] }); setNotice("تم إنشاء الدور والصلاحيات المحددة.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر إنشاء الدور."); }
    finally { setBusy(false); }
  };

  const titles = {
    employees: ["إدارة الموظفين", "إنشاء حسابات الموظفين وتحديد أقسامهم وحالة حساباتهم."],
    departments: ["إدارة الأقسام", "إضافة الأقسام ومراجعة عدد الموظفين المرتبطين بها."],
    settings: ["الأدوار والصلاحيات", "أنشئ أدواراً وظيفية وحدد الصلاحيات المسموح بها لكل دور."],
    audit: ["سجل النشاط", "مراجعة العمليات الإدارية وأحداث تسجيل الدخول."]
  } as const;
  const [title, subtitle] = titles[section];

  return <div className="admin-workspace">
    <div className="admin-heading"><div><h2>{title}</h2><p>{subtitle}</p></div><button className="secondary-button" onClick={() => void load()} disabled={loading}><RefreshCw size={15} /> تحديث</button></div>
    {error && <div className="admin-alert error" role="alert">{error}</div>}
    {notice && <div className="admin-alert success" role="status">{notice}</div>}
    {loading ? <div className="admin-loading">جارٍ تحميل البيانات...</div> : <>
      {section === "employees" && <>
        <div className="admin-panel">
          <div className="admin-panel-title"><Users size={18}/><div><b>إضافة موظف جديد</b><span>الحسابات ينشئها مدير النظام فقط</span></div></div>
          <form className="admin-form employee-form" onSubmit={createEmployee}>
            <label>اسم المستخدم<input required minLength={3} value={employeeForm.username} onChange={e => setEmployeeForm({...employeeForm,username:e.target.value})}/></label>
            <label>اسم الموظف<input required minLength={2} value={employeeForm.displayName} onChange={e => setEmployeeForm({...employeeForm,displayName:e.target.value})}/></label>
            <label>كلمة المرور المؤقتة<input required minLength={12} type="password" value={employeeForm.password} onChange={e => setEmployeeForm({...employeeForm,password:e.target.value})}/></label>
            <label>القسم<select value={employeeForm.departmentId} onChange={e => setEmployeeForm({...employeeForm,departmentId:e.target.value})}><option value="">دون قسم حالياً</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
            <div className="employee-role-picker"><b>الأدوار الوظيفية</b><div>{roles.map(role=><label key={role.id}><input type="checkbox" checked={employeeForm.roleIds.includes(role.id)} onChange={e=>setEmployeeForm({...employeeForm,roleIds:e.target.checked?[...employeeForm.roleIds,role.id]:employeeForm.roleIds.filter(id=>id!==role.id)})}/>{role.name}</label>)}{!roles.length&&<small>أنشئ الأدوار أولاً من صفحة الأدوار والصلاحيات.</small>}</div></div>
            <button className="primary-button admin-submit" disabled={busy}><Plus size={16}/> إنشاء الحساب</button>
          </form>
        </div>
        <div className="admin-panel"><div className="admin-panel-title"><Users size={18}/><div><b>حسابات الموظفين</b><span>{employees.length} حساباً</span></div></div>
          <div className="table-wrap"><table className="admin-table"><thead><tr><th>الموظف</th><th>اسم المستخدم</th><th>القسم</th><th>الأدوار</th><th>الحالة</th><th>الإجراء</th></tr></thead><tbody>
            {employees.map(u=><tr key={u.id}><td>{u.display_name}{u.is_super_admin && <small className="role-tag">مدير رئيسي</small>}</td><td dir="ltr">{u.username}</td><td>{departments.find(d=>d.id===u.department_id)?.name || "—"}</td><td>{u.roles?.map(r=>r.name).join("، ") || "—"}</td><td><span className={u.is_active?"status-pill active":"status-pill inactive"}>{u.is_active?"فعال":"معطل"}</span></td><td>{!u.is_super_admin && <button className="table-action" disabled={busy} onClick={()=>void toggleEmployee(u)}>{u.is_active?"تعطيل":"تفعيل"}</button>}</td></tr>)}
            {!employees.length && <tr><td colSpan={6} className="empty-cell">لا توجد حسابات موظفين بعد.</td></tr>}
          </tbody></table></div>
        </div>
        <div className="admin-panel"><div className="admin-panel-title"><KeyRound size={18}/><div><b>الأدوار المتاحة</b><span>الأدوار المعرفة في النظام</span></div></div><div className="role-chips">{roles.map(r=><span key={r.id}>{r.name} · {r.permissions.length} صلاحيات</span>)}{!roles.length&&<small>لم تتم إضافة أدوار بعد.</small>}</div></div>
      </>}
      {section === "departments" && <>
        <div className="admin-panel"><div className="admin-panel-title"><Building2 size={18}/><div><b>إضافة قسم جديد</b><span>أدخل اسم القسم ورمزه الاختياري</span></div></div>
          <form className="admin-form department-form" onSubmit={createDepartment}><label>اسم القسم<input required minLength={2} value={departmentForm.name} onChange={e=>setDepartmentForm({...departmentForm,name:e.target.value})}/></label><label>رمز القسم (اختياري)<input value={departmentForm.code} onChange={e=>setDepartmentForm({...departmentForm,code:e.target.value})}/></label><button className="primary-button admin-submit" disabled={busy}><Plus size={16}/> إضافة القسم</button></form>
        </div>
        <div className="admin-panel"><div className="admin-panel-title"><Building2 size={18}/><div><b>الأقسام المسجلة</b><span>{departments.length} قسماً</span></div></div>
          <div className="department-grid">{departments.map(d=><article className="department-card" key={d.id}><div className="department-icon"><Building2 size={19}/></div><b>{d.name}</b><small>{d.code || "دون رمز"}</small><span>{employees.filter(u=>u.department_id===d.id).length} موظف</span></article>)}{!departments.length&&<div className="empty-cell">لم تتم إضافة أقسام بعد.</div>}</div>
        </div>
      </>}
      {section === "settings" && <>
        <div className="admin-panel"><div className="admin-panel-title"><ShieldCheck size={18}/><div><b>إنشاء دور وظيفي</b><span>حدد الصلاحيات التي يمنحها هذا الدور</span></div></div>
          <form className="admin-form" onSubmit={createRole}><label>اسم الدور<input required minLength={2} value={roleForm.name} onChange={e=>setRoleForm({...roleForm,name:e.target.value})}/></label><label>الوصف<input value={roleForm.description} onChange={e=>setRoleForm({...roleForm,description:e.target.value})}/></label>
            <div className="permission-grid">{permissions.map(p=><label className="permission-option" key={p.id}><input type="checkbox" checked={roleForm.permissionIds.includes(p.id)} onChange={e=>setRoleForm({...roleForm,permissionIds:e.target.checked?[...roleForm.permissionIds,p.id]:roleForm.permissionIds.filter(id=>id!==p.id)})}/><span><b>{p.code}</b><small>{p.description}</small></span></label>)}</div>
            <button className="primary-button admin-submit" disabled={busy}><Plus size={16}/> إنشاء الدور</button>
          </form>
        </div>
        <div className="admin-panel"><div className="admin-panel-title"><KeyRound size={18}/><div><b>الأدوار المنشأة</b><span>{roles.length} دوراً</span></div></div>
          <div className="role-list">{roles.map(r=><div className="role-entry" key={r.id}><b>{r.name}</b><span>{r.description || "دون وصف"}</span><small>{r.permissions.map(p=>p.code).join("، ") || "لا توجد صلاحيات محددة"}</small></div>)}{!roles.length&&<div className="empty-cell">لا توجد أدوار بعد.</div>}</div>
        </div>
      </>}
      {section === "audit" && <div className="admin-panel"><div className="admin-panel-title"><ClipboardList size={18}/><div><b>آخر العمليات</b><span>آخر 100 حدث مسجل</span></div></div>
        <div className="table-wrap"><table className="admin-table"><thead><tr><th>العملية</th><th>المنفذ</th><th>النوع</th><th>التاريخ</th></tr></thead><tbody>
          {events.map(e=><tr key={e.id}><td dir="ltr">{e.action}</td><td>{e.actor_display_name || e.actor_username || "النظام"}</td><td>{e.target_type || "—"}</td><td>{new Date(e.created_at).toLocaleString("ar-IQ")}</td></tr>)}
          {!events.length&&<tr><td colSpan={4} className="empty-cell">لا توجد أحداث مسجلة بعد.</td></tr>}
        </tbody></table></div>
      </div>}
    </>}
  </div>;
}