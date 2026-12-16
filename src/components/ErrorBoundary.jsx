import { Component } from 'react'

// The app had no error boundary anywhere -- any uncaught render exception
// unmounts the whole tree, leaving a blank/black screen with zero signal
// about what happened. This catches that at the root and shows the actual
// error instead, so a future bug is visible and reportable rather than a
// silent crash.
export default class ErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('Uncaught render error:', error, info)
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ minHeight: '100svh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: '#0A0B0E', color: '#E8EAF0', fontFamily: 'Inter, system-ui, sans-serif' }}>
          <div style={{ maxWidth: 480 }}>
            <h1 style={{ fontSize: 22, fontWeight: 600, marginBottom: 8 }}>Something went wrong</h1>
            <p style={{ fontSize: 14, color: '#9BA1AE', marginBottom: 12 }}>
              A page crashed instead of loading. Reloading might help; if not, this is worth reporting.
            </p>
            <pre style={{ fontSize: 12, color: '#FF7A7A', whiteSpace: 'pre-wrap', wordBreak: 'break-word', background: '#111318', border: '1px solid #1E2129', padding: 12, borderRadius: 10 }}>
              {String(this.state.error?.message ?? this.state.error)}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{ marginTop: 16, minHeight: 40, padding: '0 16px', borderRadius: 10, background: '#8EA2FF', color: '#0A0B0E', fontSize: 14, fontWeight: 600, border: 'none', cursor: 'pointer' }}
            >
              Reload
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
