import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import Customers from './Customers.jsx'
import Users from './Users.jsx'

const SECTIONS = [
  { id: 'customers', label: 'العملاء', icon: '👥', ready: true },
  { id: 'materials', label: 'الخامات والمخزن', icon: '🧵', ready: false },
  { id: 'orders', label: 'الأوردرات', icon: '📦', ready: false },
  { id: 'accounts', label: 'الحسابات', icon: '💰', ready: false },
  { id: 'users', label: 'المستخدمين', icon: '🔑', ready: true, adminOnly: true },
]

export default function Layout({ session }) {
  const [section, setSection] = useState('customers')
  const [name, setName] = useState('')
  const [isAdmin, setIsAdmin] = useState(false)

  useEffect(() => {
    supabase.from('profiles').select('full_name, role').eq('id', session.user.id).maybeSingle()
      .then(({ data }) => {
        setName(data?.full_name || session.user.email.split('@')[0])
        setIsAdmin(data?.role === 'admin')
      })
  }, [session])

  const visible = SECTIONS.filter(s => !s.adminOnly || isAdmin)
  const current = visible.find(s => s.id === section) || visible[0]

  return (
    <div className="shell">
      <aside className="sidebar">
        <img src="./logo.png" alt="الجاويش" className="logo-sm" />
        <nav>
          {visible.map(s => (
            <button key={s.id} className={'nav-item' + (s.id === section ? ' active' : '')} onClick={() => setSection(s.id)}>
              <span className="nav-icon">{s.icon}</span>
              <span className="nav-label">{s.label}</span>
              {!s.ready && <span className="soon">قريباً</span>}
            </button>
          ))}
        </nav>
        <div className="user-box">
          <div className="muted small">أهلاً</div>
          <div className="bold">{name}</div>
          <button className="btn ghost small" onClick={() => supabase.auth.signOut()}>خروج</button>
        </div>
      </aside>
      <main className="content">
        <header className="topbar">
          <img src="./logo.png" alt="" className="logo-xs" />
          <span className="bold">{current.label}</span>
          <button className="btn ghost small" onClick={() => supabase.auth.signOut()}>خروج</button>
        </header>
        {current.id === 'users' ? <Users myId={session.user.id} /> : current.ready ? <Customers /> : (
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
