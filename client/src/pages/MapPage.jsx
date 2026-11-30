import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { MapContainer, Polygon, CircleMarker, Tooltip, useMap, ZoomControl } from 'react-leaflet'
import { api, peso, toLL, distM, sideLengths, BARANGAYS, LAND_TYPES, OFFER_TYPES, offerLabel, MAMBURAO } from '../api'
import PriceInput from '../PriceInput'
import { MAP_INITIAL_ZOOM, MAP_MAX_ZOOM, MAP_MIN_ZOOM } from '../mapConfig'
import { useAuth } from '../useAuth'
import LotPhotos from '../LotPhotos'
import LotCard from '../LotCard'
import VerifiedBadge from '../VerifiedBadge'
import MapBaseLayers from '../MapBaseLayers'
import StreetViewDialog from '../StreetViewDialog'
import { hasStreetView } from '../streetViewConfig'
import Header from '../Header'
import './map.css'

const COLORS = { available: '#6fb11f', reserved: '#d69a3c', sold: '#b9beb8' }
const FILTER_KEYS = ['q', 'brgy', 'lm', 'pmin', 'pmax', 'smin', 'smax', 'type', 'offer', 'status']
const RATINGS = ['functionality', 'usability', 'reliability', 'satisfaction']
const START = { role: 'buyer', functionality: '', usability: '', reliability: '', satisfaction: '', comment: '' }

function FlyTo({ target }) {
  const map = useMap()
  useEffect(() => {
    if (!target) return
    if (target.bounds) map.fitBounds(target.bounds, { maxZoom: MAP_MAX_ZOOM, padding: [40, 40] })
    else if (target.center) map.setView(target.center, 16)
  }, [target, map])
  return null
}

function FeedbackDialog({ open, onClose }) {
  const [v, setV] = useState(START)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const dialogRef = useRef(null)
  const id = useId()
  const set = key => event => setV(current => ({ ...current, [key]: event.target.value }))

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return
    let pressedOutside = false
    const outside = event => {
      const rect = dialog.getBoundingClientRect()
      return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom
    }
    const pointerDown = event => { pressedOutside = outside(event) }
    const pointerUp = event => { if (pressedOutside && outside(event)) dialog.close() }
    dialog.addEventListener('pointerdown', pointerDown)
    dialog.addEventListener('pointerup', pointerUp)
    return () => {
      dialog.removeEventListener('pointerdown', pointerDown)
      dialog.removeEventListener('pointerup', pointerUp)
    }
  }, [])

  const handleClose = () => {
    setMsg(null)
    onClose()
  }
  const close = () => {
    handleClose()
    dialogRef.current?.close()
  }

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      const body = { role: v.role, comment: v.comment, ...Object.fromEntries(RATINGS.map(key => [key, Number(v[key])])) }
      await api('/api/feedback', { method: 'POST', body })
      setMsg({ ok: true, text: 'Thank you for your feedback' })
      setV(START)
    } catch (err) {
      setMsg({ ok: false, text: err.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="map-feedback-dialog" aria-labelledby={`${id}-title`} closedby="any" onClose={handleClose}>
      <div className="map-feedback-shell">
        <header className="map-feedback-header">
          <div><span>Share your experience</span><h1 id={`${id}-title`}>Rate this system</h1></div>
          <button type="button" className="map-feedback-close" onClick={close} aria-label="Close feedback form" autoFocus>×</button>
        </header>
        <form className="map-feedback-form" onSubmit={submit}>
          <div className="map-feedback-field">
            <label htmlFor={`${id}-role`}>I am a</label>
            <select id={`${id}-role`} value={v.role} onChange={set('role')}>
              <option value="buyer">Buyer</option><option value="seller">Seller</option><option value="stakeholder">Stakeholder</option>
            </select>
          </div>
          {RATINGS.map(key => (
            <div className="map-feedback-field" key={key}>
              <label htmlFor={`${id}-${key}`} className="capitalize">{key} (1–5)</label>
              <input id={`${id}-${key}`} type="number" min="1" max="5" required value={v[key]} onChange={set(key)} />
            </div>
          ))}
          <div className="map-feedback-field">
            <label htmlFor={`${id}-comment`}>Comments</label>
            <textarea id={`${id}-comment`} rows="3" value={v.comment} onChange={set('comment')} />
          </div>
          {msg && <div className={msg.ok ? 'ok' : 'err'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</div>}
          <div className="map-feedback-actions">
            {msg?.ok ? (
              <button type="button" className="pri" onClick={close}>Close</button>
            ) : (
              <>
                <button type="button" onClick={close}>Cancel</button>
                <button type="submit" className="pri" disabled={busy}>{busy ? 'Submitting…' : 'Submit feedback'}</button>
              </>
            )}
          </div>
        </form>
      </div>
    </dialog>
  )
}

export default function MapPage() {
  const { user } = useAuth()
  const [sp, setSearchParams] = useSearchParams()
  const [lots, setLots] = useState([])
  const [landmarks, setLandmarks] = useState([])
  const [saved, setSaved] = useState(new Set())
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [mobileView, setMobileView] = useState('map')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [filtersCollapsed, setFiltersCollapsed] = useState(false)
  const [resultsOpen, setResultsOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(() => window.matchMedia('(max-width: 900px)').matches)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [streetOpen, setStreetOpen] = useState(false)

  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 900px)')
    const syncPanels = () => {
      setResultsOpen(false)
      setDetailsOpen(mobile.matches)
    }
    mobile.addEventListener('change', syncPanels)
    return () => mobile.removeEventListener('change', syncPanels)
  }, [])

  const fetchData = useCallback(() => Promise.all([api('/api/lots'), api('/api/landmarks')]), [])

  useEffect(() => {
    let active = true
    fetchData()
      .then(([lotData, landmarkData]) => { if (active) { setLots(lotData); setLandmarks(landmarkData) } })
      .catch(err => { if (active) setLoadError(err.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [fetchData])

  const loadData = () => {
    setLoading(true)
    setLoadError('')
    fetchData()
      .then(([lotData, landmarkData]) => { setLots(lotData); setLandmarks(landmarkData) })
      .catch(err => setLoadError(err.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (user?.role !== 'buyer') return
    let active = true
    api('/api/buyer/favorites')
      .then(data => { if (active) setSaved(new Set(data.map(lot => lot.id))) })
      .catch(() => {})
    return () => { active = false }
  }, [user])

  const f = useMemo(() => Object.fromEntries(FILTER_KEYS.map(key => [key, sp.get(key) || ''])), [sp])
  const sort = sp.get('sort') || 'newest'
  const selectedId = Number(sp.get('lot')) || null
  const lm = landmarks.find(item => String(item.id) === f.lm)

  const updateParams = (changes, replace = true) => {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous)
      Object.entries(changes).forEach(([key, value]) => {
        if (value === '' || value === null || value === undefined) next.delete(key)
        else next.set(key, String(value))
      })
      return next
    }, { replace })
  }

  const set = key => event => updateParams({ [key]: event.target.value, lot: null })
  const onLandmark = event => updateParams({ lm: event.target.value, lot: null })
  const clearSelection = () => {
    updateParams({ lot: null })
    setDetailsOpen(false)
    setStreetOpen(false)
  }
  const toggleResults = () => {
    setResultsOpen(current => !current)
    setDetailsOpen(false)
  }
  const openDetails = () => {
    setResultsOpen(false)
    setDetailsOpen(true)
  }
  const choose = lot => {
    updateParams({ lot: lot.id }, false)
    const mobile = window.matchMedia('(max-width: 900px)').matches
    setDetailsOpen(mobile)
    setResultsOpen(false)
    if (mobile) setMobileView('map')
  }
  const viewOnMap = lot => {
    choose(lot)
    setFiltersOpen(false)
    if (!window.matchMedia('(max-width: 900px)').matches) return
    document.querySelector('.map-workspace')?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start'
    })
  }
  const resetFilters = () => setSearchParams({}, { replace: true })

  async function toggleSave(id) {
    setActionError('')
    try {
      if (saved.has(id)) {
        await api('/api/buyer/favorites/' + id, { method: 'DELETE' })
        setSaved(current => { const next = new Set(current); next.delete(id); return next })
        setActionMessage('Removed from saved lots')
      } else {
        await api('/api/buyer/favorites/' + id, { method: 'POST' })
        setSaved(current => new Set(current).add(id))
        setActionMessage('Lot saved to your dashboard')
      }
    } catch (err) {
      setActionError(err.message)
    }
  }

  async function shareLot(lot) {
    setActionError('')
    try {
      const url = window.location.href
      if (navigator.share) await navigator.share({ title: lot.title + ' | AriLaya', url })
      else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url)
        setActionMessage('Lot link copied')
      } else setActionError('Copy the lot link from your browser address bar')
    } catch (err) {
      if (err.name !== 'AbortError') setActionError('Could not share this link. Copy it from the browser address bar')
    }
  }

  const shown = useMemo(() => {
    const number = value => value === '' ? null : Number(value)
    const query = f.q.trim().toLowerCase()
    const results = lots.filter(lot =>
      (!f.brgy || lot.barangay === f.brgy) &&
      (!f.status || lot.status === f.status) &&
      (!f.type || lot.land_type === f.type) &&
      (!f.offer || (lot.offer_type || 'sale') === f.offer) &&
      (number(f.pmin) === null || lot.price >= number(f.pmin)) &&
      (number(f.pmax) === null || lot.price <= number(f.pmax)) &&
      (number(f.smin) === null || lot.area_sqm >= number(f.smin)) &&
      (number(f.smax) === null || lot.area_sqm <= number(f.smax)) &&
      (!query || [lot.title, lot.address, lot.nearest_road, lot.landmark, offerLabel(lot.offer_type)].join(' ').toLowerCase().includes(query)) &&
      (!lm || distM({ lat: lot.center_lat, lng: lot.center_lng }, lm) <= 1000)
    )
    return results.sort((a, b) => {
      if (sort === 'price-asc') return a.price - b.price
      if (sort === 'price-desc') return b.price - a.price
      if (sort === 'size-desc') return b.area_sqm - a.area_sqm
      if (sort === 'distance' && lm) return distM({ lat: a.center_lat, lng: a.center_lng }, lm) - distM({ lat: b.center_lat, lng: b.center_lng }, lm)
      return String(b.updated_at || '').localeCompare(String(a.updated_at || ''))
    })
  }, [lots, f, lm, sort])

  const sel = shown.find(lot => lot.id === selectedId)
  const target = useMemo(() => {
    if (sel?.boundary?.length) return { bounds: toLL(sel.boundary) }
    if (lm) return { center: [lm.lat, lm.lng] }
    return null
  }, [sel, lm])

  const activeFilters = [
    f.q && ['q', `“${f.q}”`],
    f.brgy && ['brgy', f.brgy],
    f.lm && ['lm', landmarks.find(item => String(item.id) === f.lm)?.name || 'Selected landmark'],
    f.pmin && ['pmin', `From ${peso(f.pmin)}`],
    f.pmax && ['pmax', `Up to ${peso(f.pmax)}`],
    f.smin && ['smin', `At least ${Number(f.smin).toLocaleString()} m²`],
    f.smax && ['smax', `Up to ${Number(f.smax).toLocaleString()} m²`],
    f.type && ['type', f.type],
    f.offer && ['offer', offerLabel(f.offer)],
    f.status && ['status', f.status]
  ].filter(Boolean)

  return (
    <>
      <Header subtitle="Mamburao, Occidental Mindoro" />
      <main className="map-page" id="main-content" tabIndex={-1} data-view={mobileView} data-selected={Boolean(sel)}>
        <h1 className="visually-hidden">Explore mapped lots in Mamburao</h1>
        <aside id="map-filters" className={`map-filter-panel${filtersOpen ? ' is-open' : ''}${filtersCollapsed ? ' is-collapsed' : ''}`} aria-label="Filter lots">
          <div className="map-filter-head">
            <div><span>Mamburao land</span><h2>Find a lot</h2></div>
            <div className="map-filter-head-actions">
              <div className="map-filter-compact-actions">
                <button type="button" className="map-results-toggle" onClick={toggleResults} aria-expanded={resultsOpen} aria-controls="map-results">{resultsOpen ? 'Hide lots' : 'Show lots'}</button>
              </div>
              <button
                type="button"
                className="map-filter-toggle"
                onClick={() => setFiltersCollapsed(current => !current)}
                aria-expanded={!filtersCollapsed}
                aria-controls="map-filter-content"
                aria-label={filtersCollapsed ? 'Show filters' : 'Hide filters'}
                title={filtersCollapsed ? 'Show filters' : 'Hide filters'}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 15 6-6 6 6" /></svg>
              </button>
              <button type="button" className="map-filter-close" onClick={() => setFiltersOpen(false)} aria-label="Close filters">×</button>
            </div>
          </div>
          <div id="map-filter-content" className="map-filter-content">
            <p className="visually-hidden" id="map-price-help">Enter a price with or without commas. Commas are added automatically.</p>
            <div className="map-filter-primary">
              <div className="map-filter-search">
                <label htmlFor="map-search">Road, landmark, or keyword</label>
                <input id="map-search" value={f.q} onChange={set('q')} placeholder="e.g. National Highway" />
              </div>
              <div className="two">
                <div><label htmlFor="map-barangay">Barangay</label>
                  <select id="map-barangay" value={f.brgy} onChange={set('brgy')}><option value="">All barangays</option>{BARANGAYS.map(item => <option key={item}>{item}</option>)}</select></div>
                <div><label htmlFor="map-type">Land type</label>
                  <select id="map-type" value={f.type} onChange={set('type')}><option value="">All types</option>{LAND_TYPES.map(item => <option key={item}>{item}</option>)}</select></div>
                <div><label htmlFor="map-offer">Offer type</label>
                  <select id="map-offer" value={f.offer} onChange={set('offer')}><option value="">All offers</option>{OFFER_TYPES.map(item => <option key={item} value={item}>{offerLabel(item)}</option>)}</select></div>
                <div><label htmlFor="map-status">Status</label>
                  <select id="map-status" value={f.status} onChange={set('status')}><option value="">All statuses</option><option>available</option><option>reserved</option><option>sold</option></select></div>
                <div><label htmlFor="map-max-price">Maximum price (₱)</label><PriceInput id="map-max-price" name="pmax" value={f.pmax} onValueChange={value => updateParams({ pmax: value, lot: null })} placeholder="e.g. 1,000,000" aria-describedby="map-price-help" /></div>
              </div>
            </div>
            <div className="map-filter-secondary">
              <details className="map-more-filters">
                <summary>More filters</summary>
                <div className="two">
                  <div><label htmlFor="map-min-price">Minimum price (₱)</label><PriceInput id="map-min-price" name="pmin" value={f.pmin} onValueChange={value => updateParams({ pmin: value, lot: null })} placeholder="e.g. 500,000" aria-describedby="map-price-help" /></div>
                  <div><label htmlFor="map-landmark">Near landmark (1 km)</label>
                    <select id="map-landmark" value={f.lm} onChange={onLandmark}><option value="">Any</option>{landmarks.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
                  <div><label htmlFor="map-min-size">Minimum size (m²)</label><input id="map-min-size" type="number" min="0" value={f.smin} onChange={set('smin')} /></div>
                  <div><label htmlFor="map-max-size">Maximum size (m²)</label><input id="map-max-size" type="number" min="0" value={f.smax} onChange={set('smax')} /></div>
                </div>
              </details>
              <div className="map-sort-row">
                <label htmlFor="map-sort">Sort results</label>
                <select id="map-sort" value={sort} onChange={event => updateParams({ sort: event.target.value || null })}>
                  <option value="newest">Newest updated</option><option value="price-asc">Price: low to high</option><option value="price-desc">Price: high to low</option><option value="size-desc">Largest area</option>{lm && <option value="distance">Nearest landmark</option>}
                </select>
              </div>
              <button type="button" className="map-reset" onClick={resetFilters}>Reset filters</button>
              <button type="button" className="map-results-toggle" onClick={toggleResults} aria-expanded={resultsOpen} aria-controls="map-results">{resultsOpen ? 'Hide lots' : 'Show lots'}</button>
              <button type="button" className="map-feedback-trigger" onClick={() => requestAnimationFrame(() => setFeedbackOpen(true))} aria-haspopup="dialog">Rate this system</button>
            </div>
            {activeFilters.length > 0 && (
              <div className="map-active-filters" aria-label="Active filters">
                {activeFilters.map(([key, label]) => <button type="button" key={key} onClick={() => updateParams({ [key]: null })} aria-label={`Remove ${label} filter`}>{label}<span aria-hidden="true">×</span></button>)}
              </div>
            )}
            {loadError && <div className="err" role="alert">{loadError} <button type="button" onClick={loadData}>Try again</button></div>}
          </div>
        </aside>
        <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
        <div className={`map-workspace${sel && detailsOpen ? ' has-detail' : ''}`}>
          <MapContainer className="map" center={MAMBURAO} zoom={MAP_INITIAL_ZOOM} minZoom={MAP_MIN_ZOOM} maxZoom={MAP_MAX_ZOOM} zoomControl={false}>
            <ZoomControl position="topright" />
            <MapBaseLayers />
            {landmarks.map(item => (
              <CircleMarker key={item.id} center={[item.lat, item.lng]} radius={6}
                pathOptions={{ color: '#10241b', weight: 2, fillColor: '#fff', fillOpacity: 1 }}>
                <Tooltip>{item.name}{item.category ? ` · ${item.category}` : ''}</Tooltip>
              </CircleMarker>
            ))}
            {shown.map(lot => (
              <Polygon key={lot.id} positions={toLL(lot.boundary)}
                pathOptions={{ color: lot.id === selectedId ? '#fff' : COLORS[lot.status], fillColor: COLORS[lot.status], fillOpacity: lot.id === selectedId ? .3 : .18, weight: lot.id === selectedId ? 4 : 2 }}
                eventHandlers={{ click: () => choose(lot) }}>
                <Tooltip sticky>{lot.title} · {peso(lot.price)}</Tooltip>
              </Polygon>
            ))}
            <FlyTo target={target} />
          </MapContainer>

          <div className="map-overlay">
            <div className="map-mobile-tools">
              <button
                type="button"
                onClick={() => setFiltersOpen(current => !current)}
                aria-expanded={filtersOpen}
                aria-controls="map-filters"
                aria-label={activeFilters.length ? `Filters, ${activeFilters.length} active` : 'Filters'}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16M7 12h10M10 17h4" /></svg>
                <span>Filters</span>
                {activeFilters.length > 0 && <span className="map-mobile-filter-count">{activeFilters.length}</span>}
              </button>
              <div className="map-view-switch" role="group" aria-label="Choose map or list view">
                <button type="button" className={mobileView === 'map' ? 'on' : ''} aria-pressed={mobileView === 'map'} onClick={() => setMobileView('map')}>Map</button>
                <button type="button" className={mobileView === 'list' ? 'on' : ''} aria-pressed={mobileView === 'list'} onClick={() => { setMobileView('list'); setFiltersOpen(false) }}>List</button>
              </div>
            </div>

            <section id="map-results" className={`map-results${resultsOpen ? ' is-open' : ''}`} aria-label="Matching lots">
              <div className="map-results-head">
                <span>{loading ? 'Loading lots…' : `${shown.length} ${shown.length === 1 ? 'result' : 'results'}`}</span>
                {activeFilters.length > 0 && <span>{activeFilters.length} active {activeFilters.length === 1 ? 'filter' : 'filters'}</span>}
                <button type="button" className="map-results-expand" onClick={toggleResults} aria-expanded={resultsOpen} aria-controls="map-results-list" aria-label={resultsOpen ? 'Collapse lot results' : 'Expand lot results'}>
                  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 15 6-6 6 6" /></svg>
                </button>
                <button type="button" className="map-results-close" onClick={() => setResultsOpen(false)} aria-label="Hide lot results">×</button>
              </div>
              <div id="map-results-list" className="map-results-list">
                {loading && <div className="map-loading" role="status">Loading mapped lots…</div>}
                {!loading && !loadError && shown.length === 0 && (
                  <div className="map-empty"><h2>No lots match these filters</h2><p>Try a wider price range, another barangay, or clear the filters.</p><button type="button" className="pri" onClick={resetFilters}>Clear all filters</button></div>
                )}
                {!loading && shown.map(lot => (
                  <LotCard key={lot.id} lot={lot} variant="map" onSelect={choose} onViewMap={viewOnMap} selected={lot.id === selectedId} />
                ))}
              </div>
            </section>

            {sel && !detailsOpen && (
              <section className="map-selection-card" aria-labelledby="selected-lot-title">
                <LotPhotos lot={sel} onViewMap={viewOnMap} className="map-selection-photo" />
                <div className="map-selection-copy">
                  <span>Selected lot</span>
                  <h2 id="selected-lot-title">{sel.title}</h2>
                  <p>{peso(sel.price)} · {Math.round(sel.area_sqm).toLocaleString()} m²</p>
                  <button type="button" className="pri" onClick={openDetails} aria-controls="selected-lot-details">View details</button>
                </div>
                <button type="button" className="map-close-selection" onClick={clearSelection} aria-label="Clear selected lot">×</button>
              </section>
            )}

            {sel && detailsOpen && (
              <section id="selected-lot-details" className="map-detail" aria-labelledby="selected-lot-title">
                <div className="map-detail-grip" aria-hidden="true" />
                <div className="map-detail-head-actions">
                  <button type="button" className="map-collapse-details" onClick={() => { setDetailsOpen(false); setStreetOpen(false) }} aria-label="Collapse lot details" title="Collapse lot details">
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6" /></svg>
                  </button>
                  <button type="button" className="map-close-selection" onClick={clearSelection} aria-label="Clear selected lot">×</button>
                </div>
                <LotPhotos lot={sel} onViewMap={viewOnMap} className="map-detail-photo" />
                <div className="map-detail-head">
                  <div><span className="mu">Selected lot</span><h2 id="selected-lot-title">{sel.title}</h2></div>
                </div>
                <p className="mu map-detail-location">{sel.barangay}{sel.address ? ', ' + sel.address : ''}</p>
                <div className="map-detail-price">{peso(sel.price)}<span>{Math.round(sel.area_sqm).toLocaleString()} m² · {sel.area_sqm ? peso(Math.round(sel.price / sel.area_sqm)) + ' / m²' : 'Price on request'}</span></div>
                <div className="map-detail-actions">
                  {user?.role === 'buyer' && <button className={saved.has(sel.id) ? '' : 'pri'} onClick={() => toggleSave(sel.id)}>{saved.has(sel.id) ? 'Saved' : 'Save lot'}</button>}
                  <button type="button" onClick={() => shareLot(sel)}>Share lot</button>
                  {hasStreetView && <button type="button" onClick={() => setStreetOpen(true)}>Street View</button>}
                  {sel.seller_phone && <a className="map-contact" href={'tel:' + sel.seller_phone}>Call seller</a>}
                </div>
                {!user && <p className="mu"><Link to="/login?role=buyer">Sign in as a buyer</Link> to save this lot.</p>}
                {actionError && <div className="err" role="alert">{actionError}</div>}
                {actionMessage && <div className="ok" role="status">{actionMessage}</div>}
                <dl className="map-detail-facts">
                  <div><dt>Status</dt><dd><span className={'badge ' + sel.status}>{sel.status}</span></dd></div>
                  <div><dt>Offer type</dt><dd>{offerLabel(sel.offer_type)}</dd></div>
                  <div><dt>Land type</dt><dd className="capitalize">{sel.land_type}</dd></div>
                  <div><dt>Nearest road</dt><dd>{sel.nearest_road || '-'}</dd></div>
                  <div><dt>Landmark</dt><dd>{sel.landmark || '-'}</dd></div>
                  <div><dt>Seller</dt><dd><span className="map-seller">{sel.seller_name || '-'}{sel.seller_verified && <VerifiedBadge compact />}</span></dd></div>
                  <div><dt>Contact</dt><dd>{sel.seller_phone ? <a href={'tel:' + sel.seller_phone}>{sel.seller_phone}</a> : '-'}</dd></div>
                </dl>
                <p className="map-boundary-sides"><span>Boundary sides</span>{sideLengths(sel.boundary).map(value => value.toFixed(1) + ' m').join(' · ')}</p>
                {sel.description && <p className="map-detail-description">{sel.description}</p>}
                <p className="map-survey-note">Boundaries are approximate until confirmed by a licensed geodetic engineer.</p>
              </section>
            )}
          </div>
        </div>
        {sel && streetOpen && <StreetViewDialog lot={sel} open onClose={() => setStreetOpen(false)} />}
      </main>
    </>
  )
}
