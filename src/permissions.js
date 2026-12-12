// كل الصلاحيات في السيستم، متقسمة حسب القسم
export const PERMISSION_GROUPS = [
  { title: 'العملاء', items: [
    ['customers.view', 'يشوف العملاء'],
    ['customers.edit', 'يضيف ويعدّل عملاء'],
    ['customers.delete', 'يحذف عملاء'],
    ['customers.export', 'يصدّر العملاء Excel'],
  ] },
  { title: 'الخامات والمخزن', items: [
    ['materials.view', 'يشوف الخامات والمخزن'],
    ['materials.edit', 'يضيف خامات ويسجّل مشتريات وصرف'],
    ['materials.cost', 'يشوف أسعار الشراء والتكلفة وهامش الربح'],
  ] },
  { title: 'الأوردرات والفواتير', items: [
    ['orders.view', 'يشوف الأوردرات'],
    ['orders.edit', 'يضيف ويعدّل أوردرات'],
    ['orders.delete', 'يلغي ويحذف أوردرات'],
    ['payments.record', 'يسجّل عربون ودفعات'],
    ['invoices.print', 'يطبع ويبعت الفواتير'],
  ] },
  { title: 'الحسابات', items: [
    ['accounts.view', 'يشوف الحسابات والأرباح والتقارير'],
    ['expenses.edit', 'يسجّل مصروفات'],
  ] },
  { title: 'الإدارة', items: [
    ['users.manage', 'يضيف مستخدمين ويحدد صلاحياتهم'],
  ] },
]

export const ALL_PERMS = PERMISSION_GROUPS.flatMap(g => g.items.map(([k]) => k))

// مسميات جاهزة بصلاحيات مقترحة (تقدر تعدّل عليها لكل شخص)
export const PRESETS = [
  { title: 'أدمن', perms: ALL_PERMS },
  { title: 'محاسب', perms: ['customers.view', 'customers.export', 'materials.view', 'materials.cost', 'orders.view', 'payments.record', 'invoices.print', 'accounts.view', 'expenses.edit'] },
  { title: 'موظف', perms: ['customers.view', 'customers.edit', 'materials.view', 'orders.view', 'orders.edit'] },
]
