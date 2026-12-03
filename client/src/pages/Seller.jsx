import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { MapContainer, Polygon, Marker, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import { api, peso, toLL, areaSqm, BARANGAYS, LAND_TYPES, OFFER_TYPES, offerLabel, MAMBURAO } from '../api'
import PriceInput from '../PriceInput'
import { MAP_MAX_ZOOM, MAP_MIN_ZOOM } from '../mapConfig'
import { useAuth } from '../useAuth'
import LotCard from '../LotCard'
import VerifiedBadge from '../VerifiedBadge'
import MapBaseLayers from '../MapBaseLayers'
import Header from '../Header'
import './seller.css'

const dot = L.divIcon({ className: 'vtx', iconSize: [14, 14] })
const EMPTY = { title: '', barangay: BARANGAYS[0], land_type: 'residential', offer_type: 'sale', price: '', status: 'available',
  address: '', nearest_road: '', landmark: '', description: '' }
const APPROVAL = { pending: 'Pending review', approved: 'Live on map', rejected: 'Rejected' }
const MAX_PHOTOS = 6
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']

function DrawLayer({ pts, setPts }) {
  useMapEvents({ click: event => setPts(current => [...current, { lat: event.latlng.lat, lng: event.latlng.lng }]) })
  return (
    <>
      {pts.length >= 2 && <Polygon positions={toLL(pts)} pathOptions={{ color: '#8dc63f', weight: 3, fillOpacity: 0.35, interactive: false }} />}
      {pts.map((point, index) => (
        <Marker key={index} position={[point.lat, point.lng]} icon={dot} draggable
          eventHandlers={{ dragend: event => { const ll = event.target.getLatLng(); setPts(current => current.map((item, i) => (i === index ? { lat: ll.lat, lng: ll.lng } : item))) } }} />
      ))}
    </>
  )
}

function FitOnce({ pts }) {
  const map = useMap()
  const fitted = useRef(false)
  useEffect(() => {
    if (fitted.current || pts.length < 3) return
    map.fitBounds(toLL(pts), { maxZoom: MAP_MAX_ZOOM, padding: [40, 40] })
    fitted.current = true
  }, [pts, map])
  return null
}

const WIZARD_STEPS = [
  { title: 'Lot details', hint: 'Information and price' },
  { title: 'Map boundary', hint: 'Mark the corners' },
  { title: 'Photos', hint: 'Show the property' },
  { title: 'Review', hint: 'Check and submit' }
]

function DuplicateReview({ matches, override, setOverride }) {
  const high = matches.filter(match => match.confidence === 'high')
  const possible = matches.filter(match => match.confidence === 'possible')
  if (!matches.length) return <div className="sd-duplicate-clear" role="status">No matching lot was found. This listing is ready for admin review.</div>

  const renderMatch = (match, index) => (
    <div className="sd-duplicate-match" key={match.id || `private-${index}`}>
      <div>
        <strong>{match.title}</strong>
        <span>{match.id ? [match.barangay, match.address].filter(Boolean).join(' · ') || 'Existing listing' : 'Details are private until the admin approves that listing.'}</span>
        <small>{Math.round(match.overlap * 100)}% boundary overlap · about {match.distance_m} m between centers</small>
      </div>
      {match.id && match.approval === 'approved' && <a href={`/map?lot=${match.id}`}>View listing</a>}
    </div>
  )

  return (
    <section className="sd-duplicate-review" aria-labelledby="duplicate-review-title">
      <h3 id="duplicate-review-title">Check for an existing listing</h3>
      {high.length > 0 && (
        <div className="sd-duplicate-block high" role="alert">
          <strong>This lot appears to already be listed</strong>
          <p>Submit this property only once. Edit the existing listing from My listings, or correct the boundary if this is a different lot.</p>
          {high.map(renderMatch)}
        </div>
      )}
      {possible.length > 0 && (
        <div className="sd-duplicate-block possible">
          <strong>This boundary may overlap another listing</strong>
          <p>Neighboring lots can share an edge. Review the match and continue only if you are certain these are different properties.</p>
          {possible.map(renderMatch)}
          <label className="sd-duplicate-confirm">
            <input id="duplicate-override" name="duplicate_override" type="checkbox" checked={override} onChange={event => setOverride(event.target.checked)} />
            <span>I confirm these are different properties and the boundary is correct.</span>
          </label>
        </div>
      )}
    </section>
  )
}

function LotForm({ lot, profile, onSaved, onCancel }) {
  const id = useId()
  const [step, setStep] = useState(0)
  const [v, setV] = useState(lot ? Object.fromEntries(Object.keys(EMPTY).map(key => [key, lot[key] ?? EMPTY[key]])) : EMPTY)
  const [pts, setPts] = useState(lot ? lot.boundary.map(point => ({ lat: point.lat, lng: point.lng })) : [])
  const [coords, setCoords] = useState({ lat: '', lng: '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(false)
  const [duplicates, setDuplicates] = useState([])
  const [override, setOverride] = useState(false)
  const [photos, setPhotos] = useState(lot?.photos || [])
  const [removedIds, setRemovedIds] = useState([])
  const [previews, setPreviews] = useState([])
  const previewUrls = useRef([])
  const headingRef = useRef(null)
  const errorRef = useRef(null)
  const previousStep = useRef(0)
  const area = pts.length >= 3 ? areaSqm(pts) : 0
  const activePhotos = photos.filter(photo => !removedIds.includes(photo.id))
  const photoSlots = MAX_PHOTOS - activePhotos.length - previews.length
  const hasHighDuplicate = duplicates.some(match => match.confidence === 'high')
  const hasPossibleDuplicate = duplicates.some(match => match.confidence === 'possible')

  useEffect(() => () => previewUrls.current.forEach(url => URL.revokeObjectURL(url)), [])

  useEffect(() => {
    if (previousStep.current === step) return
    previousStep.current = step
    headingRef.current?.focus()
  }, [step])

  useEffect(() => {
    if (err) errorRef.current?.focus()
  }, [err])

  function resetDuplicates() {
    setDuplicates([])
    setOverride(false)
  }

  const set = key => event => {
    setV({ ...v, [key]: event.target.value })
    resetDuplicates()
    setErr('')
  }

  function changePrice(value) {
    setV({ ...v, price: value })
    resetDuplicates()
    setErr('')
  }

  function changePoints(update) {
    setPts(update)
    resetDuplicates()
    setErr('')
  }

  function choosePhotos(event) {
    const selected = Array.from(event.target.files || [])
    const invalid = selected.find(file => !PHOTO_TYPES.includes(file.type) || file.size > 8 * 1024 * 1024)
    if (invalid) return setErr('Choose JPG, PNG, or WebP photos that are 8 MB or smaller.')
    const accepted = selected.slice(0, Math.max(0, photoSlots)).map(file => ({ file, url: URL.createObjectURL(file) }))
    if (selected.length > accepted.length) setErr(`You can add up to ${MAX_PHOTOS} photos per listing.`)
    else setErr('')
    const next = [...previews, ...accepted]
    previewUrls.current = next.map(preview => preview.url)
    setPreviews(next)
    event.target.value = ''
  }

  function removeExisting(photoId) {
    setPhotos(current => current.filter(photo => photo.id !== photoId))
    setRemovedIds(current => [...current, photoId])
  }

  function removePreview(index) {
    URL.revokeObjectURL(previews[index].url)
    const next = previews.filter((_, i) => i !== index)
    previewUrls.current = next.map(preview => preview.url)
    setPreviews(next)
  }

  function addCoordinatePoint() {
    const lat = Number(coords.lat)
    const lng = Number(coords.lng)
    if (coords.lat === '' || coords.lng === '' || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setErr('Enter a valid latitude (-90 to 90) and longitude (-180 to 180).')
      return
    }
    changePoints(current => [...current, { lat, lng }])
    setCoords({ lat: '', lng: '' })
  }

  function openStep(next) {
    setErr('')
    setStep(next)
    if (next < 3) resetDuplicates()
  }

  async function next(event) {
    event.preventDefault()
    setErr('')
    if (step === 0) {
      if (!v.title.trim()) return setErr('Enter a clear title for your lot.')
      if (v.price === '' || !(Number(v.price) >= 0)) return setErr('Enter a valid price.')
      openStep(1)
      return
    }
    if (step === 1) {
      if (pts.length < 3) return setErr('Add at least 3 corners of your lot on the map or by coordinates.')
      openStep(2)
      return
    }
    if (step !== 2) return

    setChecking(true)
    try {
      const payload = { ...v, boundary: pts }
      if (lot) payload.lot_id = lot.id
      const data = await api('/api/seller/lots/check-duplicate', { method: 'POST', body: payload })
      setDuplicates(data.duplicates || [])
      setOverride(false)
      setStep(3)
    } catch (error) {
      setErr(error.message)
    } finally {
      setChecking(false)
    }
  }

  async function save(event) {
    event.preventDefault()
    setErr('')
    if (hasHighDuplicate) return setErr('This lot appears to already be listed. Correct the boundary or edit the existing listing.')
    if (hasPossibleDuplicate && !override) return setErr('Confirm that the possible match is a different property before submitting.')
    setBusy(true)
    try {
      const body = new FormData()
      Object.entries(v).forEach(([key, value]) => body.append(key, value))
      body.append('boundary', JSON.stringify(pts))
      body.append('area_sqm', String(Math.round(area * 10) / 10))
      body.append('center_lat', String(pts.reduce((sum, point) => sum + point.lat, 0) / pts.length))
      body.append('center_lng', String(pts.reduce((sum, point) => sum + point.lng, 0) / pts.length))
      body.append('duplicate_override', String(override))
      previews.forEach(preview => body.append('photos', preview.file))
      if (removedIds.length) body.append('removePhotos', removedIds.join(','))
      if (lot) await api('/api/seller/lots/' + lot.id, { method: 'PUT', body })
      else await api('/api/seller/lots', { method: 'POST', body })
      onSaved(lot ? 'Listing updated and sent for review.' : 'Listing submitted. You’ll see it on the map once the admin approves it.')
    } catch (error) {
      if (error.status === 409 && Array.isArray(error.payload?.duplicates)) {
        setDuplicates(error.payload.duplicates)
        setOverride(false)
      }
      setErr(error.message)
    } finally {
      setBusy(false)
    }
  }

  const currentStep = WIZARD_STEPS[step]
  const address = [v.address, v.barangay].filter(Boolean).join(', ')

  return (
    <form className={'sd-form sd-wizard' + (step === 1 ? ' sd-wizard-wide' : '')} onSubmit={step === 3 ? save : next} aria-busy={busy || checking} aria-labelledby={`${id}-step-title`}>
      <nav className="sd-wizard-progress" aria-label="Posting progress">
        <ol>
          {WIZARD_STEPS.map((item, index) => (
            <li key={item.title} className={index === step ? 'on' : index < step ? 'done' : ''}>
              <button
                type="button"
                disabled={index > step || busy || checking}
                aria-current={index === step ? 'step' : undefined}
                onClick={() => openStep(index)}
              >
                <span className="sd-wizard-number">{index < step ? '✓' : index + 1}</span>
                <span><b>{item.title}</b><small>{item.hint}</small></span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <div className="sd-card sd-wizard-card">
        <header className="sd-wizard-heading">
          <span className="sd-eyebrow">Step {step + 1} of {WIZARD_STEPS.length}</span>
          <h2 id={`${id}-step-title`} ref={headingRef} tabIndex={-1}>{step === 0 ? (lot ? 'Edit lot details' : 'Start with the lot details') : step === 1 ? 'Mark the lot boundary' : step === 2 ? 'Add lot photos' : 'Review your listing'}</h2>
          <p>{step === 0 ? 'Tell buyers what the property is, where it is, and how much it costs. You can review everything before submitting.'
            : step === 1 ? 'Click each corner of the lot in order. Drag the corner handles to adjust the shape, or enter coordinates below.'
            : step === 2 ? 'Clear photos help buyers understand the lot, access road, and surroundings before they contact you.'
            : 'Check the information below. New and edited listings are sent to the admin for approval before appearing on the public map.'}</p>
        </header>

        {err && <div className="err" role="alert" ref={errorRef} tabIndex={-1}>{err}</div>}

        {step === 0 && (
          <div className="sd-wizard-panel">
            <label htmlFor={`${id}-title`}>Listing title <span className="sd-required" aria-hidden="true">*</span></label>
            <input id={`${id}-title`} name="title" required maxLength={80} value={v.title} onChange={set('title')} placeholder="e.g. Residential lot near the market" aria-describedby={`${id}-title-help`} enterKeyHint="next" />
            <p className="sd-field-help" id={`${id}-title-help`}>Use a short, specific title that distinguishes this lot.</p>
            <div className="two">
              <div><label htmlFor={`${id}-barangay`}>Barangay</label><select id={`${id}-barangay`} name="barangay" value={v.barangay} onChange={set('barangay')}>{BARANGAYS.map(item => <option key={item}>{item}</option>)}</select></div>
              <div><label htmlFor={`${id}-type`}>Land type</label><select id={`${id}-type`} name="land_type" value={v.land_type} onChange={set('land_type')}>{LAND_TYPES.map(item => <option key={item}>{item}</option>)}</select></div>
              <div><label htmlFor={`${id}-offer`}>Offer type</label><select id={`${id}-offer`} name="offer_type" value={v.offer_type} onChange={set('offer_type')} aria-describedby={`${id}-offer-help`}>{OFFER_TYPES.map(item => <option key={item} value={item}>{offerLabel(item)}</option>)}</select><p className="sd-field-help" id={`${id}-offer-help`}>Choose whether this lot is for sale, for lease, or for rent.</p></div>
              <div><label htmlFor={`${id}-price`}>Price (₱) <span className="sd-required" aria-hidden="true">*</span></label><PriceInput id={`${id}-price`} name="price" required value={v.price} onValueChange={changePrice} placeholder="e.g. 1,250,000" enterKeyHint="next" aria-describedby={`${id}-price-help`} /><p className="sd-field-help" id={`${id}-price-help`}>Numbers only. Commas are added automatically, for example 1,250,000.</p></div>
              <div><label htmlFor={`${id}-status`}>Availability</label><select id={`${id}-status`} name="status" value={v.status} onChange={set('status')}><option value="available">Available</option><option value="reserved">Reserved</option><option value="sold">Sold</option></select></div>
            </div>
            <label htmlFor={`${id}-address`}>Street / address</label>
            <input id={`${id}-address`} name="address" value={v.address} onChange={set('address')} placeholder="Sitio, street, or nearby area" autoComplete="street-address" />
            <div className="two">
              <div><label htmlFor={`${id}-road`}>Nearest road</label><input id={`${id}-road`} name="nearest_road" value={v.nearest_road} onChange={set('nearest_road')} /></div>
              <div><label htmlFor={`${id}-landmark`}>Nearest landmark</label><input id={`${id}-landmark`} name="landmark" value={v.landmark} onChange={set('landmark')} /></div>
            </div>
            <label htmlFor={`${id}-description`}>Description</label>
            <textarea id={`${id}-description`} name="description" rows="4" value={v.description} onChange={set('description')} placeholder="Describe the lot, access, terrain, and anything buyers should know." />
            {profile && !profile.phone && <div className="sd-warn">Add a contact number in the Profile tab so buyers can reach you. You can still save this listing as a draft by leaving this page.</div>}
          </div>
        )}

        {step === 1 && (
          <div className="sd-wizard-panel">
            <div className="sd-map">
              <MapContainer style={{ height: '100%' }} center={lot ? [lot.center_lat, lot.center_lng] : MAMBURAO} zoom={lot ? 18 : 15} minZoom={MAP_MIN_ZOOM} maxZoom={MAP_MAX_ZOOM}>
                <MapBaseLayers />
                <DrawLayer pts={pts} setPts={changePoints} />
                {lot && <FitOnce pts={pts} />}
              </MapContainer>
            </div>
            <div className="sd-map-status">
              <span className={pts.length >= 3 ? 'ready' : ''}>{pts.length < 3 ? `${pts.length} corner(s) added · at least 3 needed` : `${pts.length} corners · about ${Math.round(area).toLocaleString('en-PH')} m²`}</span>
              <div className="row">
                <button type="button" onClick={() => changePoints(current => current.slice(0, -1))} disabled={!pts.length}>Undo point</button>
                <button type="button" onClick={() => changePoints([])} disabled={!pts.length}>Clear</button>
              </div>
            </div>
            <div className="sd-coordinate-entry">
              <h3>Add a corner by coordinates</h3>
              <p className="mu">Use this when you already know the exact latitude and longitude.</p>
              <div className="two">
                <div><label htmlFor={`${id}-lat`}>Latitude</label><input id={`${id}-lat`} name="latitude" type="number" step="any" min="-90" max="90" value={coords.lat} onChange={event => setCoords({ ...coords, lat: event.target.value })} placeholder="13.2233" /></div>
                <div><label htmlFor={`${id}-lng`}>Longitude</label><input id={`${id}-lng`} name="longitude" type="number" step="any" min="-180" max="180" value={coords.lng} onChange={event => setCoords({ ...coords, lng: event.target.value })} placeholder="120.5960" /></div>
              </div>
              <button type="button" onClick={addCoordinatePoint}>Add point</button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="sd-wizard-panel">
            <div className="sd-photo-editor">
              <h3>Lot photos <span>{activePhotos.length + previews.length}/{MAX_PHOTOS}</span></h3>
              <p className="mu" id={`${id}-photo-help`}>Photos are optional, but a front view, access road, and surroundings are recommended. JPG, PNG, or WebP, up to 8 MB each.</p>
              {(activePhotos.length > 0 || previews.length > 0) && (
                <div className="sd-photo-grid">
                  {activePhotos.map((photo, index) => (
                    <div className="sd-photo-thumb" key={photo.id}>
                      <img src={photo.url} alt={`Lot photo ${index + 1}`} width="320" height="240" />
                      <button type="button" onClick={() => removeExisting(photo.id)} aria-label={`Remove lot photo ${index + 1}`}>Remove</button>
                    </div>
                  ))}
                  {previews.map((preview, index) => (
                    <div className="sd-photo-thumb new" key={preview.url}>
                      <img src={preview.url} alt={`New lot photo ${activePhotos.length + index + 1}`} width="320" height="240" />
                      <button type="button" onClick={() => removePreview(index)} aria-label={`Remove new photo ${index + 1}`}>Remove</button>
                    </div>
                  ))}
                </div>
              )}
              {activePhotos.length + previews.length === 0 && <div className="sd-photo-empty">No photos yet. You can continue without photos and add them later by editing this listing.</div>}
              <label htmlFor={`${id}-photos`}>Choose photos</label>
              <input id={`${id}-photos`} name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={choosePhotos} aria-describedby={`${id}-photo-help`} disabled={photoSlots <= 0} />
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="sd-wizard-panel">
            <div className="sd-review-grid">
              <section className="sd-review-section">
                <div className="sd-review-head"><h3>Lot details</h3><button type="button" onClick={() => openStep(0)}>Edit</button></div>
                <dl>
                  <div><dt>Title</dt><dd>{v.title}</dd></div>
                  <div><dt>Location</dt><dd>{address || '—'}</dd></div>
                  <div><dt>Land type</dt><dd className="sd-capitalize">{v.land_type}</dd></div>
                  <div><dt>Offer type</dt><dd>{offerLabel(v.offer_type)}</dd></div>
                  <div><dt>Price</dt><dd>{peso(v.price)}</dd></div>
                  <div><dt>Availability</dt><dd className="sd-capitalize">{v.status}</dd></div>
                  <div><dt>Nearest road</dt><dd>{v.nearest_road || '—'}</dd></div>
                  <div><dt>Nearest landmark</dt><dd>{v.landmark || '—'}</dd></div>
                </dl>
                {v.description && <p className="sd-review-description">{v.description}</p>}
              </section>

              <section className="sd-review-section">
                <div className="sd-review-head"><h3>Boundary</h3><button type="button" onClick={() => openStep(1)}>Edit</button></div>
                <dl>
                  <div><dt>Corners</dt><dd>{pts.length}</dd></div>
                  <div><dt>Calculated area</dt><dd>{Math.round(area).toLocaleString('en-PH')} m²</dd></div>
                </dl>
                <p className="mu">The final area is recalculated on the server from these corners.</p>
              </section>

              <section className="sd-review-section sd-review-photos">
                <div className="sd-review-head"><h3>Photos</h3><button type="button" onClick={() => openStep(2)}>Edit</button></div>
                {activePhotos.length + previews.length === 0 ? <p className="mu">No photos added.</p> : (
                  <div className="sd-review-photo-list">
                    {[...activePhotos, ...previews].map((photo, index) => <img key={photo.id || photo.url} src={photo.url} alt={`Review lot photo ${index + 1}`} width="96" height="72" />)}
                  </div>
                )}
              </section>
            </div>

            <DuplicateReview matches={duplicates} override={override} setOverride={setOverride} />
            <p className="sd-review-contact">Buyers will contact you at <b>{profile?.phone || 'no number yet'}</b>. {profile && !profile.phone && 'Add a number in Profile after submitting so buyers can reach you.'}</p>
          </div>
        )}

        <footer className="sd-wizard-actions">
          {step === 0
            ? <button type="button" onClick={onCancel}>Cancel</button>
            : <button type="button" onClick={() => openStep(step - 1)} disabled={busy || checking} enterKeyHint="previous">Back</button>}
          <span className="mu">{currentStep.title} · {step + 1} of {WIZARD_STEPS.length}</span>
          {step < 3
            ? <button className="pri" type="submit" disabled={checking || busy} enterKeyHint="next">{checking ? 'Checking lot…' : 'Continue'}</button>
            : <button className="pri" type="submit" disabled={busy || checking || hasHighDuplicate || (hasPossibleDuplicate && !override)} enterKeyHint="done">{busy ? 'Submitting…' : lot ? 'Save and send for review' : 'Submit for review'}</button>}
        </footer>
      </div>
    </form>
  )
}

function ProfileTab({ profile, setProfile, flash, onSaved }) {
  const id = useId()
  const [phone, setPhone] = useState(profile?.phone || '')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(event) {
    event.preventDefault()
    setErr('')
    setBusy(true)
    try {
      const data = await api('/api/seller/profile', { method: 'PATCH', body: { phone } })
      setProfile({ ...profile, phone: data.phone })
      flash('Contact number saved.')
      onSaved?.()
    } catch (error) {
      setErr(error.message)
    } finally {
      setBusy(false)
    }
  }

  if (!profile) return null
  const address = [profile.street, profile.barangay, profile.city, profile.province].filter(Boolean).join(', ')
  return (
    <form className="sd-card sd-profile" onSubmit={save}>
      <h2>Edit your profile</h2>
      <table><tbody>
        <tr><td>Name</td><td>{profile.name}</td></tr>
        <tr><td>Email</td><td>{profile.email}</td></tr>
        <tr><td>Verification</td><td>{profile.verified ? <VerifiedBadge /> : <span className="sd-unverified">Not verified</span>}</td></tr>
        <tr><td>Address</td><td>{address || '-'}</td></tr>
        <tr><td>Member since</td><td>{(profile.created_at || '').slice(0, 10)}</td></tr>
      </tbody></table>
      <p className="mu sd-verification-note">Verification is controlled by an administrator after checking the seller’s profile and contact details. It does not guarantee land titles or property condition.</p>
      <label htmlFor={`${id}-phone`}>Contact number (shown to buyers)</label>
      <input id={`${id}-phone`} value={phone} onChange={event => setPhone(event.target.value)} placeholder="09171234567" inputMode="tel" autoComplete="tel" />
      {err && <div className="err" role="alert">{err}</div>}
      <div className="row"><button className="pri" disabled={busy}>{busy ? 'Saving…' : 'Save number'}</button></div>
      <p className="mu">A new number applies to listings you create or edit from now on.</p>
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
    <section className="sd-side-profile" aria-labelledby="seller-side-profile">
      <div className="sd-side-head">
        {profile.picture
          ? <img className="sd-avatar-img" src={profile.picture} alt="" referrerPolicy="no-referrer" />
          : <span className="sd-avatar" aria-hidden="true">{initial}</span>}
        <div>
          <h2 id="seller-side-profile">{profile.name || 'Your profile'}</h2>
          <span>{profile.email}</span>
        </div>
      </div>
      <dl>
        <div><dt>Verification</dt><dd>{profile.verified ? <VerifiedBadge compact /> : <span className="sd-unverified">Not verified</span>}</dd></div>
        <div><dt>Contact number</dt><dd>{profile.phone || 'Not set'}</dd></div>
        <div><dt>Address</dt><dd>{address || 'Not set'}</dd></div>
        <div><dt>Member since</dt><dd>{(profile.created_at || '').slice(0, 10) || '-'}</dd></div>
      </dl>
      <button type="button" className="sd-side-edit" onClick={onEdit}>Edit profile</button>
    </section>
  )
}

export default function Seller() {
  const { user, loading } = useAuth()
  const [tab, setTab] = useState('overview')
  const [lots, setLots] = useState([])
  const [profile, setProfile] = useState(null)
  const [editing, setEditing] = useState(null)
  const [toast, setToast] = useState('')
  const [error, setError] = useState('')
  const [dataLoading, setDataLoading] = useState(true)
  const [profileOpen, setProfileOpen] = useState(false)

  const fetchData = useCallback(() => Promise.all([api('/api/seller/lots'), api('/api/seller/profile')]), [])

  useEffect(() => {
    if (user?.role !== 'seller') return
    let active = true
    fetchData()
      .then(([lotData, profileData]) => { if (active) { setLots(lotData); setProfile(profileData) } })
      .catch(err => { if (active) setError(err.message) })
      .finally(() => { if (active) setDataLoading(false) })
    return () => { active = false }
  }, [user, fetchData])

  const load = () => {
    setDataLoading(true)
    setError('')
    fetchData()
      .then(([lotData, profileData]) => { setLots(lotData); setProfile(profileData) })
      .catch(err => setError(err.message))
      .finally(() => setDataLoading(false))
  }
  const flash = text => setToast(text)

  if (loading) return <div className="sd-page-status" role="status">Loading your dashboard…</div>
  if (!user || user.role !== 'seller') return <Navigate to="/login?role=seller" replace />

  const pending = lots.filter(lot => lot.approval === 'pending').length
  const liveAvailable = lots.filter(lot => lot.approval === 'approved' && lot.status === 'available').length
  const startNew = () => { setEditing(null); setTab('post') }
  const edit = lot => { setEditing(lot); setTab('post') }
  const saved = message => { flash(message); load(); setEditing(null); setTab('listings') }

  const changeStatus = async (lot, status) => {
    try {
      await api(`/api/seller/lots/${lot.id}/status`, { method: 'PATCH', body: { status } })
      flash('Status updated.')
      load()
    } catch (err) {
      flash(err.message)
    }
  }
  const remove = async lot => {
    if (!confirm(`Delete “${lot.title}”? This cannot be undone.`)) return
    try {
      await api('/api/seller/lots/' + lot.id, { method: 'DELETE' })
      flash('Listing deleted.')
      load()
    } catch (err) {
      flash(err.message)
    }
  }

  const steps = [
    ['Create your account', true],
    ['Add a contact number', !!profile?.phone],
    ['Post your first lot', lots.length > 0],
    ['Get approved and go live', lots.some(lot => lot.approval === 'approved')]
  ]

  return (
    <>
      <Header subtitle="Seller" />
      <div className="sd-green-shell">
        <main className="sd sd-dash-page" id="main-content" tabIndex={-1}>
          <section className="sd-hero sd-hero-plain">
            <div><span className="sd-eyebrow">Seller dashboard</span><h1>Manage your listings</h1><p>Post your lot, keep its status up to date, and let buyers around Mamburao find it on the map.</p></div>
            <button className="sd-cta" onClick={startNew}>Post a new lot</button>
          </section>

          <div className="sd-dash">
            <aside className="sd-side" aria-label="Your profile">
              <ProfileSummary profile={profile} onEdit={() => setProfileOpen(true)} />
            </aside>

            <div className="sd-dash-main sd-panel">
              <div className="sd-stats">
                <div className="sd-stat"><b>{lots.length}</b><span>Total listings</span></div>
                <div className="sd-stat"><b>{liveAvailable}</b><span>Approved & available</span></div>
                <div className="sd-stat"><b>{lots.filter(lot => lot.status === 'sold').length}</b><span>Sold</span></div>
                <div className="sd-stat"><b>{pending}</b><span>Pending review</span></div>
              </div>

              <div className="sd-tabs" role="group" aria-label="Seller dashboard sections">
                <button className={tab === 'overview' ? 'on' : ''} aria-pressed={tab === 'overview'} onClick={() => setTab('overview')}>Overview</button>
                <button className={tab === 'post' ? 'on' : ''} aria-pressed={tab === 'post'} onClick={startNew}>{editing ? 'Edit lot' : 'Post a lot'}</button>
                <button className={tab === 'listings' ? 'on' : ''} aria-pressed={tab === 'listings'} onClick={() => setTab('listings')}>My listings ({lots.length})</button>
              </div>

              {toast && <div className="sd-toast" role="status">{toast}<button type="button" onClick={() => setToast('')} aria-label="Dismiss notification">×</button></div>}
              {error && <div className="sd-error" role="alert">{error}<button type="button" onClick={load}>Try again</button></div>}
              {dataLoading && <div className="sd-page-status" role="status">Loading your listings…</div>}

              {!dataLoading && tab === 'overview' && (
                <div className="sd-grid2">
                  <div className="sd-card"><h2>Getting started</h2><ul className="sd-check">{steps.map(([title, done]) => <li key={title} className={done ? 'done' : ''}><span className="sd-tick">{done ? '✓' : ''}</span><span>{title}</span></li>)}</ul></div>
                  <div className="sd-card"><h2>Tips for a good listing</h2><p className="mu">Mark the lot’s corners carefully, because the size comes from the boundary you draw.</p><p className="mu">Set the status to <b>reserved</b> or <b>sold</b> as soon as it changes, so buyers don’t waste time.</p><p className="mu">New and edited listings are reviewed by the admin before they appear to buyers.</p></div>
                </div>
              )}

              {tab === 'post' && <LotForm key={editing?.id ?? 'new'} lot={editing} profile={profile} onSaved={saved} onCancel={() => setTab('listings')} />}

              {!dataLoading && tab === 'listings' && (
                <div className="sd-card">
                  <div className="sd-section-head"><div><h2>My listings</h2><p className="mu">Approval and availability are tracked separately.</p></div><button type="button" className="pri" onClick={startNew}>Post a lot</button></div>
                  {lots.length === 0 && <div className="sd-empty">You haven’t posted a lot yet.<div className="row" style={{ justifyContent: 'center' }}><button className="pri" onClick={startNew}>Post your first lot</button></div></div>}
                  {lots.map(lot => (
                    <LotCard
                      key={lot.id}
                      lot={lot}
                      variant="compact"
                      mapUrl={lot.approval === 'approved' ? '/map?lot=' + lot.id : '/map'}
                      meta={<span className={'badge ' + lot.approval}>{APPROVAL[lot.approval] || lot.approval}</span>}
                      actions={<>
                        <select value={lot.status} onChange={event => changeStatus(lot, event.target.value)} aria-label={`Change status for ${lot.title}`}><option>available</option><option>reserved</option><option>sold</option></select>
                        <button type="button" onClick={() => edit(lot)}>Edit</button><button type="button" className="del" onClick={() => remove(lot)}>Delete</button>
                      </>}
                    />
                  ))}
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
