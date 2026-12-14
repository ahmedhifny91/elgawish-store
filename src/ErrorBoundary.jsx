import { Component } from 'react'

// لو حصل خطأ غير متوقع: بدل شاشة بيضا، رسالة واضحة وزرار إعادة تحميل
export default class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null } }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error, info) { console.error(error, info) }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="auth-screen">
        <div className="auth-head">
          <img src="./logo.png" alt="El Gawish Store" className="auth-logo" />
          <h1 className="auth-title">حدث خطأ غير متوقع</h1>
        </div>
        <div className="auth-body">
          <button className="btn primary block" onClick={() => location.reload()}>إعادة التحميل</button>
          <div className="muted small" dir="ltr" style={{ textAlign: 'center', wordBreak: 'break-word' }}>{String(this.state.error?.message || this.state.error)}</div>
        </div>
      </div>
    )
  }
}
