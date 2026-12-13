// كل الصلاحيات في السيستم، متقسمة حسب القسم
export const PERMISSION_GROUPS = [
  { title: 'العملاء', items: [
    ['customers.view', 'عرض العملاء'],
    ['customers.edit', 'إضافة العملاء وتعديلهم'],
    ['customers.delete', 'حذف العملاء'],
    ['customers.export', 'تصدير العملاء إلى Excel'],
  ] },
  { title: 'الخامات والمخزون', items: [
    ['materials.view', 'عرض الخامات والمخزون'],
    ['materials.edit', 'إضافة الخامات وتسجيل المشتريات والصرف'],
    ['materials.cost', 'عرض أسعار الشراء والتكلفة وهامش الربح'],
  ] },
  { title: 'الطلبات والفواتير', items: [
    ['orders.view', 'عرض الطلبات'],
    ['orders.edit', 'إضافة الطلبات وتعديلها'],
    ['orders.delete', 'إلغاء الطلبات وحذفها'],
    ['payments.record', 'تسجيل العربون والدفعات'],
    ['invoices.print', 'طباعة الفواتير وتنزيلها'],
  ] },
  { title: 'الحسابات', items: [
    ['accounts.view', 'عرض الحسابات والأرباح والتقارير'],
    ['expenses.edit', 'تسجيل المصروفات'],
  ] },
  { title: 'الإدارة', items: [
    ['users.manage', 'إضافة المستخدمين وتحديد صلاحياتهم'],
  ] },
]

export const ALL_PERMS = PERMISSION_GROUPS.flatMap(g => g.items.map(([k]) => k))

// مسميات جاهزة بصلاحيات مقترحة (تقدر تعدّل عليها لكل شخص)
export const PRESETS = [
  { title: 'مدير', perms: ALL_PERMS },
  { title: 'محاسب', perms: ['customers.view', 'customers.export', 'materials.view', 'materials.cost', 'orders.view', 'payments.record', 'invoices.print', 'accounts.view', 'expenses.edit'] },
  { title: 'موظف', perms: ['customers.view', 'customers.edit', 'materials.view', 'orders.view', 'orders.edit'] },
]
