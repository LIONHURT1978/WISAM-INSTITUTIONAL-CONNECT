import { FormEvent, useCallback, useEffect, useState } from "react";
import { MessageSquare, Plus, Send, Users, Paperclip, Download, RefreshCw, Search, X } from "lucide-react";

type Contact = { id: string; username: string; display_name: string; department_id: string | null; department_name: string | null };
type Participant = { id: string; displayName: string; username: string };
type Conversation = { id: string; kind: "direct" | "group" | "department"; title: string | null; last_message: string | null; last_message_at: string | null; member_count: number; unread_count: number; participants: Participant[] };
type Attachment = { id: string; name: string; size: number; mediaType: string };
type Message = { id: string; sender_id: string; sender_name: string; body: string | null; created_at: string; attachments: Attachment[] };

async function api<T>(path: string, token: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(path, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error || "تعذر تنفيذ العملية.");
  return data as T;
}
async function downloadAttachment(id: string, token: string, name: string) {
  const response = await fetch(`/files/${id}/download`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error("تعذر تنزيل الملف.");
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click();
  URL.revokeObjectURL(url);
}
const sizeLabel = (bytes: number) => bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export default function MessagingWorkspace({ token, currentUserId }: { token: string; currentUserId: string }) {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [contactSearch, setContactSearch] = useState("");
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupTitle, setGroupTitle] = useState("");
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const loadConversations = useCallback(async () => {
    try {
      const result = await api<{ conversations: Conversation[] }>("/messaging/conversations", token);
      setConversations(result.conversations);
      if (!selectedId && result.conversations.length) setSelectedId(result.conversations[0].id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر تحميل المحادثات."); }
  }, [token, selectedId]);

  useEffect(() => {
    api<{ contacts: Contact[] }>("/messaging/contacts", token).then(r => setContacts(r.contacts)).catch(c => setError(c instanceof Error ? c.message : "تعذر تحميل جهات الاتصال."));
    void loadConversations();
  }, [token]);

  const loadMessages = useCallback(async () => {
    if (!selectedId) { setMessages([]); return; }
    try {
      const result = await api<{ messages: Message[] }>(`/messaging/conversations/${selectedId}/messages?limit=80`, token);
      setMessages(result.messages);
      void api(`/messaging/conversations/${selectedId}/read`, token, "POST", {});
      void loadConversations();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر تحميل الرسائل."); }
  }, [selectedId, token, loadConversations]);

  useEffect(() => {
    void loadMessages();
    if (!selectedId) return;
    const timer = window.setInterval(() => void loadMessages(), 5000);
    return () => window.clearInterval(timer);
  }, [loadMessages, selectedId]);

  const startDirect = async (userId: string) => {
    setError("");
    try {
      const result = await api<{ conversationId: string }>("/messaging/conversations/direct", token, "POST", { userId });
      setSelectedId(result.conversationId);
      await loadConversations();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر بدء المحادثة."); }
  };

  const createGroup = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const result = await api<{ conversationId: string }>("/messaging/conversations/group", token, "POST", { title: groupTitle, memberIds: groupMembers });
      setGroupOpen(false); setGroupTitle(""); setGroupMembers([]); setSelectedId(result.conversationId); await loadConversations();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر إنشاء المجموعة."); }
    finally { setBusy(false); }
  };

  const sendMessage = async (event: FormEvent) => {
    event.preventDefault();
    if ((!draft.trim() && !file) || !selectedId || busy) return;
    setBusy(true); setError("");
    try {
      let attachmentIds: string[] = [];
      if (file) {
        const data = new FormData(); data.append("file", file);
        const uploaded = await fetch("/files/upload", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: data });
        const uploadResult = await uploaded.json();
        if (!uploaded.ok) throw new Error(uploadResult.error || "فشل رفع الملف.");
        attachmentIds = [uploadResult.file.id];
      }
      await api(`/messaging/conversations/${selectedId}/messages`, token, "POST", { id: crypto.randomUUID(), body: draft.trim() || undefined, attachmentIds });
      setDraft(""); setFile(null); await loadMessages(); await loadConversations();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر إرسال الرسالة."); }
    finally { setBusy(false); }
  };

  const selected = conversations.find(c => c.id === selectedId);
  const filteredContacts = contacts.filter(c => c.display_name.includes(contactSearch) || c.username.toLowerCase().includes(contactSearch.toLowerCase()) || (c.department_name || "").includes(contactSearch));
  const conversationTitle = (c: Conversation) => c.title || c.participants.map(p => p.displayName).join("، ") || "محادثة فردية";

  return <div className="messaging-workspace">
    <div className="messaging-header"><div><h2>مركز المراسلات</h2><p>محادثات فردية وجماعية بين موظفي المؤسسة.</p></div><button className="secondary-button" onClick={() => void loadConversations()}><RefreshCw size={15}/> تحديث</button></div>
    {error && <div className="admin-alert error">{error}</div>}
    <div className="messaging-layout">
      <aside className="messaging-sidebar">
        <button className="primary-button new-group-button" onClick={() => setGroupOpen(v=>!v)}><Plus size={15}/> إنشاء مجموعة</button>
        {groupOpen && <form className="group-create-form" onSubmit={createGroup}><label>اسم المجموعة<input required minLength={2} value={groupTitle} onChange={e=>setGroupTitle(e.target.value)}/></label><b>اختيار الأعضاء</b><div className="group-members">{contacts.map(c=><label key={c.id}><input type="checkbox" checked={groupMembers.includes(c.id)} onChange={e=>setGroupMembers(e.target.checked?[...groupMembers,c.id]:groupMembers.filter(id=>id!==c.id))}/>{c.display_name}</label>)}</div><div className="group-actions"><button type="button" className="table-action" onClick={()=>setGroupOpen(false)}>إلغاء</button><button className="primary-button" disabled={busy}>إنشاء</button></div></form>}
        <div className="messaging-subtitle">المحادثات ({conversations.length})</div>
        <div className="conversation-list">{conversations.map(c=><button key={c.id} className={selectedId===c.id?"conversation-item selected":"conversation-item"} onClick={()=>setSelectedId(c.id)}><span className="conversation-avatar">{c.kind==="group"?<Users size={17}/>:<MessageSquare size={17}/>}</span><span className="conversation-copy"><b>{conversationTitle(c)}</b><small>{c.last_message || (c.kind==="group"?"مجموعة جديدة":"ابدأ المحادثة")}</small></span>{c.unread_count>0&&<i className="unread-count">{c.unread_count}</i>}</button>)}{!conversations.length&&<div className="messaging-empty">لا توجد محادثات بعد. اختر موظفاً لبدء محادثة.</div>}</div>
        <div className="messaging-subtitle">جهات الاتصال</div>
        <div className="contact-search"><Search size={14}/><input value={contactSearch} onChange={e=>setContactSearch(e.target.value)} placeholder="ابحث عن موظف..."/></div>
        <div className="contact-list">{filteredContacts.map(c=><button key={c.id} className="contact-item" onClick={()=>void startDirect(c.id)}><span className="contact-avatar">{c.display_name.slice(0,1)}</span><span><b>{c.display_name}</b><small>{c.department_name || c.username}</small></span><Plus size={14}/></button>)}{!filteredContacts.length&&<small className="muted-empty">لا توجد نتائج.</small>}</div>
      </aside>
      <section className="chat-panel">
        {selected ? <>
          <div className="chat-heading"><span className="conversation-avatar"><MessageSquare size={18}/></span><div><b>{conversationTitle(selected)}</b><small>{selected.member_count} مشاركين · تحديث تلقائي كل 5 ثوانٍ</small></div></div>
          <div className="message-list">{messages.map(m=><div key={m.id} className={m.sender_id===currentUserId?"message-row own":"message-row"}><div className="message-bubble"><b>{m.sender_id===currentUserId?"أنت":m.sender_name}</b>{m.body&&<p>{m.body}</p>}{m.attachments?.map(a=><button className="attachment-download" key={a.id} onClick={()=>void downloadAttachment(a.id,token,a.name).catch(e=>setError(e.message))}><Download size={14}/><span>{a.name}<small>{sizeLabel(Number(a.size))}</small></span></button>)}<time>{new Date(m.created_at).toLocaleString("ar-IQ",{hour:"2-digit",minute:"2-digit",day:"2-digit",month:"short"})}</time></div></div>)}{!messages.length&&<div className="chat-empty"><MessageSquare size={30}/><b>ابدأ المحادثة</b><span>أرسل أول رسالة إلى هذه المحادثة.</span></div>}</div>
          <form className="message-composer" onSubmit={sendMessage}><label className="attach-button" title="إرفاق ملف"><Paperclip size={19}/><input type="file" onChange={e=>setFile(e.target.files?.[0]||null)} /></label><div className="composer-input-wrap">{file&&<span className="pending-file">{file.name}<button type="button" onClick={()=>setFile(null)}><X size={12}/></button></span>}<input value={draft} onChange={e=>setDraft(e.target.value)} placeholder="اكتب رسالتك هنا..." /></div><button className="send-button" disabled={busy||(!draft.trim()&&!file)}><Send size={17}/></button></form>
          <div className="composer-note">الحد الأقصى للملف الواحد 25 ميغابايت. تحفظ الملفات على خادم المؤسسة.</div>
        </> : <div className="chat-empty"><MessageSquare size={34}/><b>اختر محادثة أو موظفاً</b><span>ابدأ مراسلة فردية أو أنشئ مجموعة عمل.</span></div>}
      </section>
    </div>
  </div>;
}
