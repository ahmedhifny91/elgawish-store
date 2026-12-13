import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { ALL_PERMS } from './permissions'
import Customers from './Customers.jsx'
import Dashboard from './Dashboard.jsx'
import Users from './Users.jsx'
import Materials from './Materials.jsx'
import Products from './Products.jsx'
import Purchases from './Purchases.jsx'
import Orders from './Orders.jsx'
import Accounts from './Accounts.jsx'
import Tools from './Tools.jsx'

const SECTIONS = [
  { id: 'home', label: 'الرئيسية', icon: '🏠', ready: true, perm: '*' },
  { id: 'customers', label: 'العملاء', icon: '👥', ready: true, perm: 'customers.view' },
  { id: 'materials', label: 'الخامات والمخزون', short: 'الخامات', icon: '🧵', ready: true, perm: 'materials.view' },
  { id: 'purchases', label: 'فواتير المشتريات', short: 'المشتريات', icon: '🧾', ready: true, perm: ['materials.edit', 'materials.cost'] },
  { id: 'products', label: 'المنتجات والتسعير', short: 'المنتجات', icon: '🏷️', ready: true, perm: 'materials.view' },
  { id: 'tools', label: 'الأدوات والمستهلكات', short: 'الأدوات', icon: '🧰', ready: true, perm: 'materials.cost' },
  { id: 'orders', label: 'الطلبات', icon: '📦', ready: true, perm: 'orders.view' },
  { id: 'accounts', label: 'الحسابات', icon: '💰', ready: true, perm: ['accounts.view', 'expenses.edit'] },
  { id: 'users', label: 'المستخدمون', icon: '🔑', ready: true, perm: 'users.manage' },
]

export default function Layout({ session, onLock }) {
  const [section, setSection] = useState('home')
  const [me, setMe] = useState(null)
  const [newOrderKey, setNewOrderKey] = useState(0)
  const [openNewOrder, setOpenNewOrder] = useState(false)
  const go = to => {
    if (to === 'new-order') { setOpenNewOrder(true); setNewOrderKey(k => k + 1); setSection('orders') }
    else { setOpenNewOrder(false); setSection(to) }
  }

  useEffect(() => {
    supabase.from('profiles').select('full_name, job_title, is_owner, permissions').eq('id', session.user.id).maybeSingle()
      .then(({ data }) => setMe(data || { full_name: session.user.email.split('@')[0], job_title: '', is_owner: false, permissions: [] }))
  }, [session])

  if (!me) return <div className="center-page"><div className="spinner" /></div>

  const perms = me.is_owner ? ALL_PERMS : me.permissions || []
  const can = p => perms.includes(p)
  const visible = SECTIONS.filter(s => s.perm === '*' || [].concat(s.perm).some(can))
  const current = visible.find(s => s.id === section) || visible[0]

  return (
    <div className="shell">
      <aside className="sidebar">
        <img src="./logo.png" alt="الجاويش" className="logo-sm" />
        <nav>
          {visible.map(s => (
            <button key={s.id} className={'nav-item' + (s.id === current?.id ? ' active' : '')} onClick={() => go(s.id)}>
              <span className="nav-icon">{s.icon}</span>
              <span className="nav-label"><span className="full">{s.label}</span><span className="short">{s.short || s.label}</span></span>
              {!s.ready && <span className="soon">قريباً</span>}
            </button>
          ))}
        </nav>
        <div className="user-box">
          <div className="bold">{me.full_name}</div>
          <div className="muted small">{me.job_title}</div>
          <div className="user-actions">
            <button className="btn ghost small" onClick={onLock} title="قفل النظام">🔒 قفل</button>
            <button className="btn ghost small" onClick={() => supabase.auth.signOut()}>تسجيل الخروج</button>
          </div>
        </div>
      </aside>
      <main className="content">
        <header className="topbar">
          <img src="./logo.png" alt="" className="logo-xs" />
          <span className="bold">{current?.label}</span>
          <button className="btn ghost small" onClick={onLock} title="قفل النظام">🔒</button>
          <button className="btn ghost small" onClick={() => supabase.auth.signOut()}>تسجيل الخروج</button>
        </header>
        {!current ? (
          <div className="card empty">
            <div className="big-icon">🔒</div>
            <p className="muted">لا توجد صلاحيات مفعّلة على حسابك حتى الآن. يرجى التواصل مع مالك النظام لتحديد صلاحياتك.</p>
          </div>
        ) : current.id === 'home' ? <Dashboard me={me} can={can} go={go} />
          : current.id === 'users' ? <Users myId={session.user.id} amOwner={me.is_owner} myPerms={perms} />
          : current.id === 'customers' ? <Customers can={can} />
          : current.id === 'orders' ? <Orders key={section + newOrderKey} can={can} openNew={newOrderKey > 0 && openNewOrder} />
          : current.id === 'accounts' ? <Accounts can={can} />
          : current.id === 'tools' ? <Tools can={can} />
          : current.id === 'materials' ? <Materials can={can} />
          : current.id === 'purchases' ? <Purchases can={can} />
          : current.id === 'products' ? <Products can={can} />
          : (
            <div className="card empty">
              <div className="big-icon">{current.icon}</div>
              <h3>{current.label}</h3>
              <p className="muted">هذا القسم قيد التطوير وسيتوفر قريباً.</p>
            </div>
          )}
      </main>
    </div>
  )
}
