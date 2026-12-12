import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { ALL_PERMS } from './permissions'
import Customers from './Customers.jsx'
import Users from './Users.jsx'

const SECTIONS = [
  { id: 'customers', label: 'العملاء', icon: '👥', ready: true, perm: 'customers.view' },
  { id: 'materials', label: 'الخامات والمخزن', icon: '🧵', ready: false, perm: 'materials.view' },
  { id: 'orders', label: 'الأوردرات', icon: '📦', ready: false, perm: 'orders.view' },
  { id: 'accounts', label: 'الحسابات', icon: '💰', ready: false, perm: 'accounts.view' },
  { id: 'users', label: 'المستخدمين', icon: '🔑', ready: true, perm: 'users.manage' },
]

export default function Layout({ session }) {
  const [section, setSection] = useState('customers')
  const [me, setMe] = useState(null)

  useEffect(() => {
    supabase.from('profiles').select('full_name, job_title, is_owner, permissions').eq('id', session.user.id).maybeSingle()
      .then(({ data }) => setMe(data || { full_name: session.user.email.split('@')[0], job_title: '', is_owner: false, permissions: [] }))
  }, [session])

  if (!me) return <div className="center-page"><div className="spinner" /></div>

  const perms = me.is_owner ? ALL_PERMS : me.permissions || []
  const can = p => perms.includes(p)
  const visible = SECTIONS.filter(s => can(s.perm))
  const current = visible.find(s => s.id === section) || visible[0]

  return (
    <div className="shell">
      <aside className="sidebar">
        <img src="./logo.png" alt="الجاويش" className="logo-sm" />
        <nav>
          {visible.map(s => (
            <button key={s.id} className={'nav-item' + (s.id === current?.id ? ' active' : '')} onClick={() => setSection(s.id)}>
              <span className="nav-icon">{s.icon}</span>
              <span className="nav-label">{s.label}</span>
              {!s.ready && <span className="soon">قريباً</span>}
            </button>
          ))}
        </nav>
        <div className="user-box">
          <div className="bold">{me.full_name}</div>
          <div className="muted small">{me.job_title}</div>
          <button className="btn ghost small" onClick={() => supabase.auth.signOut()}>خروج</button>
        </div>
      </aside>
      <main className="content">
        <header className="topbar">
          <img src="./logo.png" alt="" className="logo-xs" />
          <span className="bold">{current?.label}</span>
          <button className="btn ghost small" onClick={() => supabase.auth.signOut()}>خروج</button>
        </header>
        {!current ? (
          <div className="card empty">
            <div className="big-icon">🔒</div>
            <p className="muted">لسه مفيش صلاحيات على حسابك. كلّم المالك يحددلك صلاحياتك.</p>
          </div>
        ) : current.id === 'users' ? <Users myId={session.user.id} amOwner={me.is_owner} myPerms={perms} />
          : current.id === 'customers' ? <Customers can={can} />
          : (
            <div className="card empty">
              <div className="big-icon">{current.icon}</div>
              <h3>{current.label}</h3>
              <p className="muted">القسم ده جاي في الخطوة الجاية إن شاء الله.</p>
            </div>
          )}
      </main>
    </div>
  )
}
