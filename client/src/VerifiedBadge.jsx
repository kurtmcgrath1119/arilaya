export default function VerifiedBadge({ compact = false }) {
  return (
    <span className={`verified-badge${compact ? ' is-compact' : ''}`} title="AriLaya verified this seller’s profile">
      <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <path fill="currentColor" fillRule="evenodd" d="m10 1.4 2.2 1.4 2.5-.2 1.1 2.3 2.3 1.1-.2 2.5 1.4 2.2-1.4 2.2.2 2.5-2.3 1.1-1.1 2.3-2.5-.2L10 18.8l-2.2-1.4-2.5.2-1.1-2.3-2.3-1.1.2-2.5L.7 9.5l1.4-2.2-.2-2.5 2.3-1.1 1.1-2.3 2.5.2L10 1.4ZM5 10.4l1.4-1.4L8.6 11.2l5-5 1.4 1.4-6.4 6.4L5 10.4Z" />
      </svg>
      <span>{compact ? 'Verified' : 'Verified seller'}</span>
    </span>
  )
}
