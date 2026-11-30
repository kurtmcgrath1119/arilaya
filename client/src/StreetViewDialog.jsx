import { useEffect, useId, useRef, useState } from 'react'
import { GOOGLE_MAPS_API_KEY } from './streetViewConfig'
import './street-view.css'

let mapsPromise

function loadGoogleMaps() {
  if (window.google?.maps?.StreetViewPanorama) return Promise.resolve(window.google.maps)
  if (mapsPromise) return mapsPromise
  mapsPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    const timeout = window.setTimeout(() => reject(new Error('Street View took too long to load. Please try again.')), 15000)
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_MAPS_API_KEY)}&v=weekly&loading=async`
    script.async = true
    script.onload = () => {
      window.clearTimeout(timeout)
      if (window.google?.maps?.StreetViewPanorama) resolve(window.google.maps)
      else reject(new Error('Street View could not start. Check the Google Maps API configuration.'))
    }
    script.onerror = () => {
      window.clearTimeout(timeout)
      reject(new Error('Street View could not load. Check your connection and try again.'))
    }
    document.head.appendChild(script)
  }).catch(error => {
    mapsPromise = undefined
    throw error
  })
  return mapsPromise
}

export default function StreetViewDialog({ lot, open, onClose }) {
  const dialogRef = useRef(null)
  const viewerRef = useRef(null)
  const titleId = useId()
  const [status, setStatus] = useState('loading')
  const [message, setMessage] = useState('Checking nearby Street View imagery…')

  useEffect(() => {
    if (!open || !dialogRef.current || dialogRef.current.open) return
    dialogRef.current.showModal()
  }, [open])

  useEffect(() => {
    if (!open) return
    let active = true
    if (viewerRef.current) viewerRef.current.innerHTML = ''

    loadGoogleMaps()
      .then(maps => new Promise((resolve, reject) => {
        const service = new maps.StreetViewService()
        service.getPanorama({
          location: { lat: Number(lot.center_lat), lng: Number(lot.center_lng) },
          radius: 1000,
          preference: maps.StreetViewPreference.NEAREST
        }, (data, resultStatus) => {
          if (resultStatus === maps.StreetViewStatus.OK) resolve(data)
          else if (resultStatus === maps.StreetViewStatus.ZERO_RESULTS) resolve(null)
          else reject(new Error('Street View is temporarily unavailable. Please try again.'))
        })
      }))
      .then(panorama => {
        if (!active) return
        if (!panorama) {
          setStatus('empty')
          setMessage('No Street View imagery is available near this lot yet. You can still use the satellite map to inspect the surroundings.')
          return
        }
        if (!viewerRef.current) return
        viewerRef.current.innerHTML = ''
        new window.google.maps.StreetViewPanorama(viewerRef.current, {
          position: panorama.location.latLng,
          pov: { heading: 0, pitch: 0 },
          zoom: 0,
          visible: true,
          addressControl: true,
          linksControl: true,
          panControl: true,
          zoomControl: true,
          fullscreenControl: true,
          motionTracking: false
        })
        setStatus('ready')
        setMessage('')
      })
      .catch(error => {
        if (!active) return
        setStatus('error')
        setMessage(error.message || 'Street View could not load.')
      })

    return () => { active = false }
  }, [open, lot.center_lat, lot.center_lng])

  if (!open || !GOOGLE_MAPS_API_KEY) return null

  return (
    <dialog ref={dialogRef} className="street-view-dialog" aria-labelledby={titleId} closedby="any" onClose={onClose}>
      <div className="street-view-shell">
        <header>
          <div>
            <span>Street View</span>
            <h2 id={titleId}>{lot.title}</h2>
          </div>
          <button type="button" onClick={() => dialogRef.current?.close()} aria-label="Close Street View" autoFocus>×</button>
        </header>
        <div className="street-view-stage">
          <div ref={viewerRef} className={status === 'ready' ? 'street-view-canvas is-ready' : 'street-view-canvas'} />
          {status !== 'ready' && <div className="street-view-status" role={status === 'error' ? 'alert' : 'status'}>{message}</div>}
        </div>
        <p className="street-view-note">Imagery may not show the exact parcel. Confirm access, boundaries, and current conditions during a site visit.</p>
      </div>
    </dialog>
  )
}
