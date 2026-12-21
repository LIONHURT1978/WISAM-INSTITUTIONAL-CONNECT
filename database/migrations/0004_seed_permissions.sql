-- Seed the permission catalog used by the administrator role editor.
INSERT INTO permissions (code, description) VALUES
  ('users.read', 'عرض حسابات الموظفين'),
  ('users.create', 'إنشاء حسابات الموظفين'),
  ('users.update', 'تعديل بيانات الموظفين'),
  ('users.disable', 'تعطيل وتفعيل حسابات الموظفين'),
  ('departments.read', 'عرض الأقسام'),
  ('departments.manage', 'إنشاء وتعديل الأقسام'),
  ('messages.send', 'إرسال المراسلات'),
  ('messages.group', 'إنشاء المجموعات والمراسلات الجماعية'),
  ('files.upload', 'رفع الملفات'),
  ('files.download', 'تنزيل الملفات'),
  ('audit.read', 'عرض سجل النشاط')
ON CONFLICT (code) DO NOTHING;