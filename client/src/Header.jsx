import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from './useAuth'
import Brand from './Brand'

export default function Header({ subtitle }) {
  const { user, logout } = useAuth()
  const { pathname, hash } = useLocation()
  const nav = useNavigate()
  const menuId = useId()
  const menuRef = useRef(null)
  const menuButtonRef = useRef(null)
  const [menuOpen, setMenuOpen] = useState(false)

  const closeMenu = () => setMenuOpen(false)

  const toggleMenu = () => setMenuOpen(current => !current)

  useEffect(() => {
    if (!menuOpen) return
    const onKeyDown = event => {
      if (event.key !== 'Escape') return
      setMenuOpen(false)
      menuButtonRef.current?.focus()
    }
    const onPointerDown = event => {
      if (menuRef.current?.contains(event.target) || menuButtonRef.current?.contains(event.target)) return
      setMenuOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [menuOpen])

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 901px)')
    const closeOnDesktop = () => {
      if (desktop.matches) setMenuOpen(false)
    }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [])

  const signOut = async () => {
    closeMenu()
    await logout()
    nav('/')
  }

  const pickSection = () => {
    closeMenu()
    // Replay the boot splash for a moment when jumping to a header section.
    window.arilayaSplash?.(800)
  }

  const links = [
    { to: '/', label: 'Home', current: pathname === '/' && !hash },
    { to: '/map', label: 'Find lots', current: pathname === '/map' },
    { to: '/#about', label: 'About' },
    { to: '/#how-it-works', label: 'How it works' }
  ]

  return (
    <header className="hd">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Brand />
      {subtitle && <span className="hd-sub">{subtitle}</span>}

      <nav className="hd-nav" aria-label="Primary navigation">
        <button
          ref={menuButtonRef}
          type="button"
          className="hd-menu-toggle"
          aria-controls={menuId}
          aria-expanded={menuOpen}
          onClick={toggleMenu}
        >
          <span className="menu-icon" aria-hidden="true"><i /><i /><i /></span>
          <span>Menu</span>
        </button>
        <div
          ref={menuRef}
          id={menuId}
          className="hd-links"
          data-open={menuOpen}
        >
          {links.map(link => (
            <Link
              key={link.to}
              to={link.to}
              aria-current={link.current ? 'page' : undefined}
              onClick={pickSection}
            >
              {link.label}
            </Link>
          ))}
          {user && (
            <button type="button" className="hd-mobile-signout" onClick={signOut}>Sign out</button>
          )}
        </div>
      </nav>

      <div className="hd-user">
        {user ? (
          <>
            <span className="hd-user-name">
              {user.picture && <img className="avatar" src={user.picture} alt="" referrerPolicy="no-referrer" />}
              {user.name}<span className="role-tag">{user.role}</span>
            </span>
            {user.role === 'admin'
              ? <a className="hd-dashboard" href="/admin.html">Admin</a>
              : <Link className="hd-dashboard" to={user.role === 'seller' ? '/seller' : '/buyer'}>Dashboard</Link>}
            <button className="hd-btn hd-signout" onClick={signOut}>Sign out</button>
          </>
        ) : (
          <Link className="hd-btn" to="/login?role=buyer">Sign in</Link>
        )}
      </div>
    </header>
  )
}
