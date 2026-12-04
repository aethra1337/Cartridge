import { Component, useEffect, type ReactNode } from 'react'
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom'
import Callback from './pages/Callback'
import Landing from './pages/Landing'
import NotFound from './pages/NotFound'
import Studio from './pages/Studio'
import './modern.css'
import './studio.css'

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

class StudioErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error) {
    console.error('[studio] render failed:', error)
  }
  render() {
    if (this.state.error) {
      return (
        <main className="app-frame">
          <div className="empty">
            <strong>Something broke while rendering the studio</strong>
            <span style={{ maxWidth: 560 }}>{String(this.state.error?.message || this.state.error)}</span>
            <span>Copy this message and send it over — it pinpoints the bug.</span>
            <button
              className="button button-accent"
              onClick={() => this.setState({ error: null })}
            >
              Try again
            </button>
          </div>
        </main>
      )
    }
    return this.props.children
  }
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route
          path="/app"
          element={
            <StudioErrorBoundary>
              <Studio />
            </StudioErrorBoundary>
          }
        />
        <Route path="/callback" element={<Callback />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  )
}
