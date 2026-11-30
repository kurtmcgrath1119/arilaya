import { Link } from 'react-router-dom'
import LotPhotos from './LotPhotos'
import VerifiedBadge from './VerifiedBadge'
import { peso, offerLabel } from './api'
import './lot-card.css'

const formatType = value => value ? value.charAt(0).toUpperCase() + value.slice(1) : 'Land'

function DetailIcon({ name }) {
  const paths = {
    pin: 'M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z M12 8v4 M10 10h4',
    ruler: 'M4 16 16 4l4 4L8 20z M9 11l2 2 M12 8l2 2 M6 14l2 2'
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
  )
}

export default function LotCard({ lot, mapUrl, onViewMap, onSelect, selected = false, variant = 'grid', actions = null, meta = null }) {
  const destination = mapUrl || `/map?lot=${lot.id}`
  const title = onSelect
    ? <button type="button" className="lot-card-title-button" onClick={() => onSelect(lot)} aria-pressed={selected}>{lot.title}</button>
    : <Link to={destination}>{lot.title}</Link>

  return (
    <article className={`lot-card lot-card-${variant}${selected ? ' is-selected' : ''}`}>
      <LotPhotos lot={lot} mapUrl={!onSelect ? destination : undefined} onViewMap={onSelect ? onViewMap : undefined} />
      <div className="lot-card-body">
        <div className="lot-card-kicker">
          <span className={`badge ${lot.status}`}>{lot.status}</span>
          <span className="lot-card-offer">{offerLabel(lot.offer_type)}</span>
          <span className="lot-card-type">{formatType(lot.land_type)}</span>
          {lot.seller_verified && <VerifiedBadge compact />}
        </div>
        <h3>{title}</h3>
        {meta}
        <p className="lot-card-location"><DetailIcon name="pin" /><span>{lot.barangay}{lot.nearest_road ? ` · ${lot.nearest_road}` : ''}</span></p>
        <div className="lot-card-facts">
          <span><DetailIcon name="ruler" />{Math.round(lot.area_sqm).toLocaleString()} m²</span>
          {lot.area_sqm > 0 && <span>{peso(Math.round(lot.price / lot.area_sqm))} / m²</span>}
        </div>
        <div className="lot-card-footer">
          <strong>{peso(lot.price)}</strong>
          {onSelect
            ? <button type="button" className="lot-card-action" onClick={() => onSelect(lot)}>{selected ? 'Selected' : 'View lot'}</button>
            : <Link className="lot-card-action" to={destination}>View lot</Link>}
        </div>
        {actions && <div className="lot-card-actions">{actions}</div>}
      </div>
    </article>
  )
}
