import { apiUrl } from "./apiUrl";
import { useEffect, useState } from "react";
import { FileText, Upload, Download, RefreshCw, Search } from "lucide-react";

type StoredFile = { id: string; original_name: string; media_type: string; size_bytes: number; sha256: string; created_at: string; uploaded_by_name: string };
const formatSize = (bytes: number) => bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export default function FilesWorkspace({ token }: { token: string }) {
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");

  const load = async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch(apiUrl("/files"), { headers: { Authorization: `Bearer ${token}` } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "تعذر تحميل الملفات.");
      setFiles(data.files);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر تحميل الملفات."); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [token]);

  const upload = async (file?: File) => {
    if (!file) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const body = new FormData(); body.append("file", file);
      const response = await fetch(apiUrl("/files/upload"), { method: "POST", headers: { Authorization: `Bearer ${token}` }, body });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "فشل رفع الملف.");
      setNotice("تم رفع الملف وحفظه في خادم المؤسسة.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر رفع الملف."); }
    finally { setBusy(false); }
  };

  const download = async (file: StoredFile) => {
    setError("");
    try {
      const response = await fetch(apiUrl(`/files/${file.id}/download`), { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error("لا تملك صلاحية تنزيل هذا الملف أو أنه غير متاح.");
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = file.original_name; anchor.click();
      URL.revokeObjectURL(url);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر تنزيل الملف."); }
  };

  const filtered = files.filter(f => f.original_name.toLowerCase().includes(search.toLowerCase()) || f.uploaded_by_name.includes(search));
  return <div className="files-workspace">
    <div className="messaging-header"><div><h2>مركز الملفات</h2><p>الملفات التي رفعتها أو تمت مشاركتها معك في المحادثات.</p></div><button className="secondary-button" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/> تحديث</button></div>
    {error&&<div className="admin-alert error">{error}</div>}{notice&&<div className="admin-alert success">{notice}</div>}
    <div className="files-toolbar"><label className="file-upload-button"><Upload size={17}/>{busy?"جارٍ الرفع...":"رفع ملف جديد"}<input type="file" disabled={busy} onChange={e=>{void upload(e.target.files?.[0]);e.currentTarget.value="";}}/></label><div className="file-search"><Search size={15}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="ابحث باسم الملف أو الرافع..."/></div><span className="file-count">{files.length} ملف</span></div>
    <div className="admin-panel files-panel"><div className="table-wrap"><table className="admin-table"><thead><tr><th>اسم الملف</th><th>الحجم</th><th>رفع بواسطة</th><th>تاريخ الرفع</th><th>تنزيل</th></tr></thead><tbody>
      {loading?<tr><td colSpan={5} className="empty-cell">جارٍ تحميل الملفات...</td></tr>:filtered.map(file=><tr key={file.id}><td><span className="file-name-cell"><FileText size={17}/>{file.original_name}</span></td><td>{formatSize(Number(file.size_bytes))}</td><td>{file.uploaded_by_name}</td><td>{new Date(file.created_at).toLocaleDateString("ar-IQ")}</td><td><button className="table-action" onClick={()=>void download(file)}><Download size={14}/> تنزيل</button></td></tr>)}
      {!loading&&!filtered.length&&<tr><td colSpan={5} className="empty-cell">لا توجد ملفات مطابقة.</td></tr>}
    </tbody></table></div></div>
    <div className="file-security-note"><FileText size={16}/><span>تُنقل الملفات عبر اتصال HTTPS، ولا يمكن تنزيلها إلا من صاحب الملف أو أعضاء المحادثة التي شارك فيها. الحد الأقصى للرفع 25 ميغابايت.</span></div>
  </div>;
}
