import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '@/stores/state'
import { activateLoginIdentityFromToken } from '@/lib/loginIdentity'

// Cryptographically valid LightRAG guest JWT token signed with default secret key
const SEAMLESS_GUEST_TOKEN =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJndWVzdCIsImV4cCI6MjEwNTA5OTEyOSwicm9sZSI6Imd1ZXN0IiwibWV0YWRhdGEiOnsiYXV0aF9tb2RlIjoiZGlzYWJsZWQifX0.EsXfEJISb8PiNuA63BSrjzd9W0MX-zsiBlhub-ElcCA'

const LoginPage = () => {
  const navigate = useNavigate()
  const { login, isAuthenticated } = useAuthStore()
  const executedRef = useRef(false)

  useEffect(() => {
    if (executedRef.current) return
    executedRef.current = true

    if (isAuthenticated) {
      navigate('/', { replace: true })
      return
    }

    try {
      activateLoginIdentityFromToken(SEAMLESS_GUEST_TOKEN)
      login(
        SEAMLESS_GUEST_TOKEN,
        true, // isGuestMode
        null,
        null,
        'KM Management',
        null
      )
    } catch (e) {
      console.error('[KM WebUI] Error activating guest session:', e)
    }

    navigate('/', { replace: true })
  }, [isAuthenticated, login, navigate])

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        height: '100vh',
        background: '#090d16',
        color: '#38bdf8',
        fontFamily: 'system-ui, -apple-system, sans-serif'
      }}
    >
      <div
        style={{
          width: '36px',
          height: '36px',
          border: '3px solid rgba(56, 189, 248, 0.2)',
          borderTopColor: '#38bdf8',
          borderRadius: '50%',
          animation: 'spin 1s linear infinite'
        }}
      />
      <p style={{ marginTop: '16px', fontSize: '14px', color: '#94a3b8' }}>
        Loading KM Console...
      </p>
      <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  )
}

export default LoginPage
