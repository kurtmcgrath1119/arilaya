import { useCallback, useEffect, useId, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { api, peso, offerLabel } from '../api'
import { useAuth } from '../useAuth'
import LotCard from '../LotCard'
import VerifiedBadge from '../VerifiedBadge'
import Header from '../Header'
import './seller.css'

function ProfileSummary({ profile, onEdit }) {
  if (!profile) {
    return (
      <section className="sd-side-profile" aria-label="Your profile">
        <h2>Your profile</h2>
        <p className="mu">Loading your profile…</p>
      </section>
    )
  }
  const address = [profile.street, profile.barangay, profile.city, profile.province].filter(Boolean).join(', ')
  const initial = (profile.name || profile.email || '?').trim().charAt(0).toUpperCase()
  return (
    <section className="sd-side-profile" aria-labelledby="buyer-side-profile">
      <div className="sd-side-head">
        {profile.picture
          ? <img className="sd-avatar-img" src={profile.picture} alt="" referrerPolicy="no-referrer" />
          : <span className="sd-avatar" aria-hidden="true">{initial}</span>}
        <div>
          <h2 id="buyer-side-profile">{profile.name || 'Your profile'}</h2>
          <span>{profile.email}</span>
        </div>
      </div>
      <dl>
        <div><dt>Contact number</dt><dd>{profile.phone || 'Not set'}</dd></div>
        <div><dt>Address</dt><dd>{address || 'Not set'}</dd></div>
        <div><dt>Member since</dt><dd>{(profile.created_at || '').slice(0, 10) || '-'}</dd></div>
      </dl>
      <button type="button" className="sd-side-edit" onClick={onEdit}>Edit profile</button>
    </section>
  )
}

function ProfileTab({ profile, setProfile, flash, onSaved }) {
  const id = useId()
  const [v, setV] = useState({
    phone: profile.phone || '', street: profile.street || '', barangay: profile.barangay || '',
    city: profile.city || '', province: profile.province || ''
  })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = key => event => setV({ ...v, [key]: event.target.value })

  async function save(event) {
    event.preventDefault()
    setErr('')
    setBusy(true)
    try {
      await api('/api/buyer/profile', { method: 'PATCH', body: v })
      setProfile({ ...profile, ...v })
      flash('Profile saved.')
      onSaved?.()
    } catch (error) {
      setErr(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="sd-card sd-profile" onSubmit={save}>
      <h2>Edit your profile</h2>
      <table><tbody>
        <tr><td>Name</td><td>{profile.name}</td></tr>
        <tr><td>Email</td><td>{profile.email}</td></tr>
        <tr><td>Member since</td><td>{(profile.created_at || '').slice(0, 10)}</td></tr>
      </tbody></table>
      <label htmlFor={`${id}-phone`}>Contact number</label>
      <input id={`${id}-phone`} value={v.phone} onChange={set('phone')} placeholder="09171234567" inputMode="tel" autoComplete="tel" />
      <label htmlFor={`${id}-street`}>House No. / Street / Purok</label>
      <input id={`${id}-street`} value={v.street} onChange={set('street')} autoComplete="address-line1" />
      <div className="two">
        <div><label htmlFor={`${id}-barangay`}>Barangay</label><input id={`${id}-barangay`} value={v.barangay} onChange={set('barangay')} /></div>
        <div><label htmlFor={`${id}-city`}>City / Municipality</label><input id={`${id}-city`} value={v.city} onChange={set('city')} autoComplete="address-level2" /></div>
      </div>
      <label htmlFor={`${id}-province`}>Province</label>
      <input id={`${id}-province`} value={v.province} onChange={set('province')} autoComplete="address-level1" />
      {err && <div className="err" role="alert">{err}</div>}
      <div className="row"><button className="pri" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></div>
    </form>
  )
}

function ProfileDialog({ profile, setProfile, flash, onClose }) {
  useEffect(() => {
    const onKeyDown = event => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])
  return (
    <div className="sd-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className="sd-modal" role="dialog" aria-modal="true" aria-label="Edit your profile">
        <button type="button" className="sd-modal-close" onClick={onClose} aria-label="Close profile editor">×</button>
        <ProfileTab profile={profile} setProfile={setProfile} flash={flash} onSaved={onClose} />
      </div>
    </div>
  )
}

export default function Buyer() {
  const { user, loading } = useAuth()
  const [tab, setTab] = useState('overview')
  const [saved, setSaved] = useState([])
  const [lots, setLots] = useState([])
  const [profile, setProfile] = useState(null)
  const [toast, setToast] = useState('')
  const [error, setError] = useState('')
  const [dataLoading, setDataLoading] = useState(true)
  const [compareIds, setCompareIds] = useState([])
  const [profileOpen, setProfileOpen] = useState(false)

  const fetchData = useCallback(() => Promise.all([
    api('/api/buyer/favorites'), api('/api/lots'), api('/api/buyer/profile')
  ]), [])

  useEffect(() => {
    if (user?.role !== 'buyer') return
    let active = true
    fetchData()
      .then(([savedData, lotData, profileData]) => { if (active) { setSaved(savedData); setLots(lotData); setProfile(profileData) } })
      .catch(err => { if (active) setError(err.message) })
      .finally(() => { if (active) setDataLoading(false) })
    return () => { active = false }
  }, [user, fetchData])

  const load = () => {
    setDataLoading(true)
    setError('')
    fetchData()
      .then(([savedData, lotData, profileData]) => { setSaved(savedData); setLots(lotData); setProfile(profileData) })
      .catch(err => setError(err.message))
      .finally(() => setDataLoading(false))
  }

  const flash = text => setToast(text)

  if (loading) return <div className="sd-page-status" role="status">Loading your dashboard…</div>
  if (!user || user.role !== 'buyer') return <Navigate to="/login?role=buyer" replace />

  const available = lots.filter(lot => lot.status === 'available')
  const latest = available.slice(0, 3)
  const barangays = new Set(available.map(lot => lot.barangay)).size
  const savedAvailable = saved.filter(lot => lot.status === 'available').length
  const compared = compareIds.map(id => saved.find(lot => lot.id === id)).filter(Boolean)

  async function remove(lot) {
    try {
      await api('/api/buyer/favorites/' + lot.id, { method: 'DELETE' })
      setSaved(current => current.filter(item => item.id !== lot.id))
      setCompareIds(current => current.filter(id => id !== lot.id))
      flash('Removed from saved lots.')
    } catch (err) {
      flash(err.message)
    }
  }

  function toggleCompare(lot) {
    setCompareIds(current => {
      if (current.includes(lot.id)) return current.filter(id => id !== lot.id)
      if (current.length >= 3) {
        flash('You can compare up to three lots at a time.')
        return current
      }
      return [...current, lot.id]
    })
  }

  const buyerSteps = [
    { title: 'Browse and filter', text: 'Open the map and narrow lots by barangay, price, size, land type, and nearby landmark.' },
    { title: 'Open a lot', text: 'Select a marker or card to review the boundary, photos, price, seller, and availability.' },
    { title: 'Save and compare', text: 'Save up to three lots, then compare their price, area, location, and seller side by side.' },
    { title: 'Contact and verify', text: 'Use the listed contact number, visit the property, and confirm ownership and condition before deciding.' }
  ]

  return (
    <>
      <Header subtitle="Buyer" />
      <div className="sd-green-shell">
        <main className="sd sd-dash-page" id="main-content" tabIndex={-1}>
          <section className="sd-hero sd-hero-plain">
            <div>
              <span className="sd-eyebrow">Mamburao, Occidental Mindoro</span>
              <h1>{tab === 'saved' ? 'Your saved lots' : 'Buyer dashboard'}</h1>
              <p>Browse available lots in Mamburao, save the ones you like, and contact sellers when you’re ready.</p>
            </div>
            <Link className="sd-cta" to="/map">Browse the map</Link>
          </section>

          <div className="sd-dash">
            <aside className="sd-side" aria-label="Your profile">
              <ProfileSummary profile={profile} onEdit={() => setProfileOpen(true)} />
            </aside>

            <div className="sd-dash-main sd-panel">
              <div className="sd-stats">
                <div className="sd-stat"><b>{saved.length}</b><span>Saved lots</span></div>
                <div className="sd-stat"><b>{savedAvailable}</b><span>Saved and still available</span></div>
                <div className="sd-stat"><b>{available.length}</b><span>Lots available now</span></div>
                <div className="sd-stat"><b>{barangays}</b><span>Barangays with lots</span></div>
              </div>

              <div className="sd-tabs" role="group" aria-label="Buyer dashboard sections">
                <button className={tab === 'overview' ? 'on' : ''} aria-pressed={tab === 'overview'} onClick={() => setTab('overview')}>Overview</button>
                <button className={tab === 'saved' ? 'on' : ''} aria-pressed={tab === 'saved'} onClick={() => setTab('saved')}>Saved lots ({saved.length})</button>
              </div>

              {toast && <div className="sd-toast" role="status">{toast}<button type="button" onClick={() => setToast('')} aria-label="Dismiss notification">×</button></div>}
              {error && <div className="sd-error" role="alert">{error}<button type="button" onClick={load}>Try again</button></div>}
              {dataLoading && <div className="sd-page-status" role="status">Loading your lots…</div>}

            {!dataLoading && tab === 'overview' && (
              <>
                <div className="sd-card sd-buyer-guide">
                  <div className="sd-section-head">
                    <div><span className="sd-eyebrow">Buyer guide</span><h2>Find your lot in four steps</h2><p className="mu">Use this flow to move from browsing to a verified site visit.</p></div>
                    <Link className="bd-link lime" to="/map">Browse lots</Link>
                  </div>
                  <ol className="sd-guide-steps">
                    {buyerSteps.map((step, index) => (
                      <li key={step.title}>
                        <span aria-hidden="true">{index + 1}</span>
                        <div><h3>{step.title}</h3><p>{step.text}</p></div>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="sd-card sd-full">
                  <h2>Latest available lots</h2>
                  {latest.length === 0 && <div className="sd-empty">No available lots yet. Check back soon.</div>}
                  <div className="bd-latest">
                    {latest.map(lot => <LotCard key={lot.id} lot={lot} mapUrl={'/map?lot=' + lot.id} />)}
                  </div>
                </div>
              </>
            )}

            {!dataLoading && tab === 'saved' && (
              <div className="sd-card">
                <div className="sd-section-head"><div><h2>Saved lots</h2><p className="mu">Select up to three lots to compare.</p></div>{compareIds.length > 0 && <button type="button" onClick={() => setCompareIds([])}>Clear comparison</button>}</div>
                {saved.length === 0 && (
                  <div className="sd-empty">You haven’t saved any lots yet. Open a lot on the map and tap Save.<div className="row"><Link className="bd-link lime" to="/map">Browse the map</Link></div></div>
                )}
                {saved.map(lot => (
                  <LotCard
                    key={lot.id}
                    lot={lot}
                    variant="compact"
                    mapUrl={'/map?lot=' + lot.id}
                    meta={<span className="mu">Seller: {lot.seller_name || 'seller'} {lot.seller_verified && <VerifiedBadge compact />}{lot.seller_phone ? <> · <a href={'tel:' + lot.seller_phone}>{lot.seller_phone}</a></> : <span className="sd-lot-note">No contact number listed</span>}{lot.status !== 'available' && <span className="sd-lot-note">This lot is {lot.status} and may no longer be open to buyers.</span>}</span>}
                    actions={<>
                      <button type="button" className={compareIds.includes(lot.id) ? 'compare-on' : ''} aria-pressed={compareIds.includes(lot.id)} onClick={() => toggleCompare(lot)}>{compareIds.includes(lot.id) ? '✓ Comparing' : 'Compare'}</button>
                      <button type="button" className="del" onClick={() => remove(lot)}>Remove</button>
                    </>}
                  />
                ))}

                {compared.length > 0 && (
                  <section className="sd-compare" aria-labelledby="compare-title">
                    <div className="sd-section-head"><div><span className="sd-eyebrow">Shortlist</span><h2 id="compare-title">Compare saved lots</h2></div><span className="mu">{compared.length} of 3 selected</span></div>
                    <div className="sd-table-scroll"><table className="sd-compare-table"><tbody>
                      <tr><th scope="row">Lot</th>{compared.map(lot => <td key={lot.id}><strong>{lot.title}</strong><button type="button" onClick={() => toggleCompare(lot)} aria-label={`Remove ${lot.title} from comparison`}>×</button></td>)}</tr>
                      <tr><th scope="row">Price</th>{compared.map(lot => <td key={lot.id}>{peso(lot.price)}</td>)}</tr>
                      <tr><th scope="row">Offer type</th>{compared.map(lot => <td key={lot.id}>{offerLabel(lot.offer_type)}</td>)}</tr>
                      <tr><th scope="row">Area</th>{compared.map(lot => <td key={lot.id}>{Math.round(lot.area_sqm).toLocaleString()} m²</td>)}</tr>
                      <tr><th scope="row">Price per m²</th>{compared.map(lot => <td key={lot.id}>{lot.area_sqm ? peso(Math.round(lot.price / lot.area_sqm)) : '-'}</td>)}</tr>
                      <tr><th scope="row">Barangay</th>{compared.map(lot => <td key={lot.id}>{lot.barangay}</td>)}</tr>
                      <tr><th scope="row">Seller</th>{compared.map(lot => <td key={lot.id}>{lot.seller_name || '-'}{lot.seller_verified && <><br /><VerifiedBadge compact /></>}</td>)}</tr>
                      <tr><th scope="row">Land type</th>{compared.map(lot => <td key={lot.id}>{lot.land_type}</td>)}</tr>
                      <tr><th scope="row">Status</th>{compared.map(lot => <td key={lot.id}><span className={'badge ' + lot.status}>{lot.status}</span></td>)}</tr>
                      <tr><th scope="row">Nearest road</th>{compared.map(lot => <td key={lot.id}>{lot.nearest_road || '-'}</td>)}</tr>
                      <tr><th scope="row">Contact</th>{compared.map(lot => <td key={lot.id}>{lot.seller_phone ? <a href={'tel:' + lot.seller_phone}>{lot.seller_phone}</a> : '-'}</td>)}</tr>
                      <tr><th scope="row">Map</th>{compared.map(lot => <td key={lot.id}><Link className="bd-link" to={'/map?lot=' + lot.id}>Open lot</Link></td>)}</tr>
                    </tbody></table></div>
                  </section>
                )}
              </div>
            )}
          </div>
        </div>
        </main>
      </div>

      {profileOpen && profile && (
        <ProfileDialog profile={profile} setProfile={setProfile} flash={flash} onClose={() => setProfileOpen(false)} />
      )}
    </>
  )
}
