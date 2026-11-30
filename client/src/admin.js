import { api, OFFER_TYPES, offerLabel } from './api'
import { getSupabase } from './supabase'

let map, poly, pts = [], vtx = [], lots = [], sellers = [], editing = null, photoLotId = null, others, started = false;
let reviewFilter = 'pending', reviewQuery = '', sellerFilter = 'all', sellerQuery = '';
const FIELDS = ['title', 'barangay', 'land_type', 'offer_type', 'price', 'status', 'address', 'nearest_road', 'landmark',
  'seller_name', 'seller_phone', 'description'];
const COLORS = { available: '#0f6e56', reserved: '#ba7517', sold: '#888780' };

function showMessage(text, ok = true) {
  $('msg').innerHTML = `<div class="${ok ? 'ok' : 'err'}">${esc(text)}</div>`;
}

function showSellerMessage(text, ok = true) {
  const target = $('seller-msg');
  target.textContent = text;
  target.className = `admin-seller-message ${ok ? 'ok' : 'err'}`;
  target.setAttribute('role', ok ? 'status' : 'alert');
}

function verifiedMark(verified) {
  if (!verified) return '';
  return '<span class="admin-verified" role="img" aria-label="Verified seller" title="Verified seller"><svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path fill="currentColor" fill-rule="evenodd" d="m10 1.4 2.2 1.4 2.5-.2 1.1 2.3 2.3 1.1-.2 2.5 1.4 2.2-1.4 2.2.2 2.5-2.3 1.1-1.1 2.3-2.5-.2L10 18.8l-2.2-1.4-2.5.2-1.1-2.3-2.3-1.1.2-2.5L.7 9.5l1.4-2.2-.2-2.5 2.3-1.1 1.1-2.3 2.5.2L10 1.4ZM5 10.4l1.4-1.4L8.6 11.2l5-5 1.4 1.4-6.4 6.4L5 10.4Z"/></svg></span>';
}

async function runAction(button, task, onError = showMessage) {
  if (button.disabled) return;
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Working…';
  try {
    await task();
  } catch (err) {
    onError(err.message, false);
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

async function boot() {
  try {
    const supabase = await getSupabase();
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      $('login').classList.remove('hidden');
      return;
    }
    const me = await api('/api/admin/me');
    if (me.admin) start();
    else {
      await supabase.auth.signOut();
      $('login').classList.remove('hidden');
    }
  } catch (err) {
    $('login').classList.remove('hidden');
    $('l-msg').innerHTML = `<div class="err">${esc(err.message)}</div>`;
  }
}

$('login').addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button[type="submit"]');
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Signing in…';
  $('l-msg').innerHTML = '';
  try {
    const supabase = await getSupabase();
    const { error } = await supabase.auth.signInWithPassword({ email: $('l-user').value.trim(), password: $('l-pass').value });
    if (error) throw new Error(error.message);
    const me = await api('/api/admin/me');
    if (!me.admin) {
      await supabase.auth.signOut();
      throw new Error('This account does not have admin access.');
    }
    start();
  } catch (err) {
    $('l-msg').innerHTML = `<div class="err">${esc(err.message)}</div>`;
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
});
$('logout').onclick = async () => {
  $('logout').disabled = true;
  try {
    const supabase = await getSupabase();
    await supabase.auth.signOut();
  } finally { location.reload(); }
};

async function start() {
  if (started) return;
  started = true;
  $('login').classList.add('hidden');
  $('app').classList.remove('hidden');
  $('logout').classList.remove('hidden');
  fillSelect($('a-barangay'), BARANGAYS);
  fillSelect($('a-land_type'), LAND_TYPES);
  $('a-offer_type').innerHTML = OFFER_TYPES.map(value => `<option value="${value}">${offerLabel(value)}</option>`).join('');
  fillSelect($('a-status'), ['available', 'reserved', 'sold']);
  map = makeMap('map', 15);
  others = L.layerGroup().addTo(map);
  poly = L.polygon([], { color: '#ffeb3b', weight: 3, fillOpacity: 0.35, interactive: false }).addTo(map);
  map.on('click', event => { pts.push({ lat: event.latlng.lat, lng: event.latlng.lng }); redraw(); });
  $('undo').onclick = () => { pts.pop(); redraw(); };
  $('clear').onclick = () => { pts = []; redraw(); };
  $('new').onclick = resetForm;
  $('save').onclick = save;
  $('tbl').onclick = onTable;
  $('review-search').oninput = event => { reviewQuery = event.target.value.trim().toLowerCase(); renderLots(); };
  $('review-filter').onchange = event => { reviewFilter = event.target.value; renderLots(); };
  $('seller-tbl').onclick = onSellerTable;
  $('seller-search').oninput = event => { sellerQuery = event.target.value.trim().toLowerCase(); renderSellers(); };
  $('seller-filter').onchange = event => { sellerFilter = event.target.value; renderSellers(); };
  $('photo-dialog-close').onclick = () => $('photo-dialog').close();
  $('photo-dialog').addEventListener('click', event => { if (event.target === $('photo-dialog')) $('photo-dialog').close(); });
  $('photo-upload-form').addEventListener('submit', event => {
    event.preventDefault();
    uploadSelectedPhotos();
  });
  $('photo-dialog-grid').addEventListener('click', onPhotoGrid);
  resetForm();
  await Promise.all([loadLots(), loadSellers()]);
  loadFeedback();
}

function redraw() {
  vtx.forEach(marker => marker.remove());
  vtx = pts.map((point, index) => {
    const marker = L.marker([point.lat, point.lng], { draggable: true, icon: L.divIcon({ className: 'vtx', iconSize: [14, 14] }) }).addTo(map);
    marker.on('drag', event => {
      const ll = event.target.getLatLng();
      pts[index] = { lat: ll.lat, lng: ll.lng };
      poly.setLatLngs(toLL(pts));
      updArea();
    });
    return marker;
  });
  poly.setLatLngs(toLL(pts));
  updArea();
}

function updArea() {
  $('area').textContent = pts.length >= 3
    ? `${pts.length} points · area ≈ ${Math.round(areaSqm(pts))} m²`
    : `${pts.length} point(s) placed (need at least 3)`;
}

function visibleLots() {
  return lots.filter(lot => {
    const approval = lot.approval || 'approved';
    const matchesReview = reviewFilter === 'all' || approval === reviewFilter;
    const haystack = [lot.title, lot.barangay, lot.seller_name, lot.nearest_road, lot.landmark, offerLabel(lot.offer_type)].join(' ').toLowerCase();
    return matchesReview && (!reviewQuery || haystack.includes(reviewQuery));
  });
}

function mapStyle(lot) {
  const approval = lot.approval || 'approved';
  if (approval === 'pending') return { color: '#ba7517', fillColor: '#ba7517', fillOpacity: 0.22, weight: 2, dashArray: '6' };
  if (approval === 'rejected') return { color: '#a32d2d', fillColor: '#a32d2d', fillOpacity: 0.18, weight: 2, dashArray: '3 6' };
  return { color: COLORS[lot.status], fillColor: COLORS[lot.status], fillOpacity: 0.25, weight: 1.5 };
}

async function loadLots() {
  $('review-count').textContent = 'Loading…';
  try {
    lots = await api('/api/lots');
    renderLots();
  } catch (err) {
    $('review-count').textContent = 'Unavailable';
    $('tbl').innerHTML = `<tr><td><div class="err">${esc(err.message)}</div></td></tr>`;
  }
}

function renderLots() {
  const visible = visibleLots();
  others.clearLayers();
  visible.forEach(lot => L.polygon(toLL(lot.boundary), { ...mapStyle(lot), bubblingMouseEvents: false })
    .on('click', () => edit(lot.id)).addTo(others));
  $('review-count').textContent = `${visible.length} shown`;
  if (visible.length === 0) {
    $('tbl').innerHTML = '<tr><td><div class="admin-empty">No listings match this review filter.</div></td></tr>';
    return;
  }
  $('tbl').innerHTML = '<tr><th scope="col">Lot</th><th scope="col">Review</th><th scope="col">Updated</th><th scope="col">Actions</th></tr>' + visible.map(lot => {
    const approval = lot.approval || 'approved';
    const photo = lot.photos?.[0]?.url;
    const photoCount = lot.photos?.length || 0;
    const updated = String(lot.updated_at || lot.created_at || '').slice(0, 10);
    return `<tr>
      <td><div class="admin-lot">${photo ? `<img src="${esc(photo)}" alt="" width="72" height="54" loading="lazy">` : '<span class="admin-no-photo">No photo</span>'}<div><strong>${esc(lot.title)}</strong><br><span class="mu">${esc(lot.barangay)} · ${offerLabel(lot.offer_type)} · ${peso(lot.price)} · ${lot.status}</span><br><span class="admin-lot-seller">${esc(lot.seller_name || 'Unknown seller')} ${verifiedMark(lot.seller_verified)}</span></div></div></td>
      <td><span class="badge ${approval}">${esc(approval)}</span></td>
      <td><span class="mu">${esc(updated || '-')}</span></td>
      <td><div class="admin-row-actions">${approval !== 'approved' ? `<button data-act="approve" data-id="${lot.id}">Approve</button>` : ''}${approval === 'pending' ? `<button data-act="reject" data-id="${lot.id}">Reject</button>` : ''}<button data-act="photos" data-id="${lot.id}">Photos (${photoCount})</button><button data-act="edit" data-id="${lot.id}">Edit</button><button class="del" data-act="del" data-id="${lot.id}">Delete</button></div></td>
    </tr>`;
  }).join('');
}

function visibleSellers() {
  return sellers.filter(seller => {
    const matchesStatus = sellerFilter === 'all' || (sellerFilter === 'verified' ? seller.verified : !seller.verified);
    const haystack = [seller.name, seller.email, seller.phone, seller.barangay].join(' ').toLowerCase();
    return matchesStatus && (!sellerQuery || haystack.includes(sellerQuery));
  });
}

async function loadSellers() {
  $('seller-count').textContent = 'Loading…';
  try {
    sellers = await api('/api/admin/sellers');
    renderSellers();
  } catch (err) {
    $('seller-count').textContent = 'Unavailable';
    $('seller-tbl').innerHTML = `<caption class="visually-hidden">Seller verification list</caption><tr><td><div class="err">${esc(err.message)}</div></td></tr>`;
  }
}

function renderSellers() {
  const visible = visibleSellers();
  const caption = '<caption class="visually-hidden">Seller verification list</caption>';
  $('seller-count').textContent = `${visible.length} shown`;
  if (visible.length === 0) {
    $('seller-tbl').innerHTML = caption + '<tr><td><div class="admin-empty">No sellers match this filter.</div></td></tr>';
    return;
  }
  $('seller-tbl').innerHTML = caption + '<thead><tr><th scope="col">Seller</th><th scope="col">Contact</th><th scope="col">Listings</th><th scope="col">Verification</th><th scope="col">Action</th></tr></thead><tbody>' + visible.map(seller => {
    const name = seller.name || 'Unnamed seller';
    const joined = String(seller.created_at || '').slice(0, 10);
    return `<tr>
      <th scope="row"><strong>${esc(name)}</strong><br><span class="mu">${esc(seller.email)}</span>${joined ? `<br><span class="mu">Joined ${esc(joined)}</span>` : ''}</th>
      <td>${seller.phone ? `<a href="tel:${esc(seller.phone)}">${esc(seller.phone)}</a>` : '<span class="mu">No phone</span>'}<br><span class="mu">${esc(seller.barangay || 'Barangay not set')}</span></td>
      <td>${Number(seller.lot_count || 0)}</td>
      <td>${seller.verified ? '<span class="admin-verification-state">' + verifiedMark(true) + 'Verified</span>' : '<span class="mu">Not verified</span>'}</td>
      <td><button type="button" class="${seller.verified ? 'del' : 'pri'}" data-act="${seller.verified ? 'revoke' : 'verify'}" data-seller-id="${esc(seller.id)}" aria-label="${seller.verified ? 'Revoke verification for' : 'Verify'} ${esc(name)}">${seller.verified ? 'Revoke' : 'Verify'}</button></td>
    </tr>`;
  }).join('') + '</tbody>';
}

function onSellerTable(event) {
  const button = event.target.closest('button[data-act]');
  if (!button || button.disabled) return;
  const seller = sellers.find(item => item.id === button.dataset.sellerId);
  if (!seller) return;
  const verify = button.dataset.act === 'verify';
  const name = seller.name || 'this seller';
  if (!verify && !confirm(`Remove verified status from ${name}?`)) return;
  runAction(button, async () => {
    await api('/api/admin/sellers/' + seller.id + '/verification', { method: 'PATCH', body: { verified: verify } });
    await Promise.all([loadSellers(), loadLots()]);
    showSellerMessage(verify ? `${name} is now verified.` : `Verification removed from ${name}.`);
  }, showSellerMessage);
}

function onTable(event) {
  const button = event.target.closest('button[data-act]');
  if (!button || button.disabled) return;
  const id = Number(button.dataset.id);
  const action = button.dataset.act;
  if (action === 'edit') edit(id);
  if (action === 'photos') openPhotos(id);
  if (action === 'approve' || action === 'reject') {
    runAction(button, async () => {
      await api('/api/admin/lots/' + id + '/approval', { method: 'PATCH', body: { approval: action === 'approve' ? 'approved' : 'rejected' } });
      await loadLots();
    });
  }
  if (action === 'del' && confirm('Delete this lot permanently?')) {
    runAction(button, async () => {
      await api('/api/lots/' + id, { method: 'DELETE' });
      if (editing === id) resetForm();
      await loadLots();
    });
  }
}

function openPhotos(id) {
  const lot = lots.find(item => item.id === id);
  if (!lot) return;
  photoLotId = id;
  $('photo-dialog-title').textContent = lot.title;
  $('photo-dialog-files').value = '';
  setPhotoStatus('');
  renderPhotoGrid(lot);
  $('photo-dialog').showModal();
}

function renderPhotoGrid(lot) {
  const photos = lot?.photos || [];
  $('photo-dialog-grid').innerHTML = photos.length
    ? photos.map((photo, index) => `<figure>
        <a href="${esc(photo.url)}" target="_blank" rel="noopener"><img src="${esc(photo.url)}" alt="${esc(lot.title)}, photo ${index + 1}" loading="lazy"></a>
        <button type="button" data-remove-photo="${photo.id}" aria-label="Remove photo ${index + 1}">Remove</button>
      </figure>`).join('')
    : '<p class="admin-photo-empty">No photos yet. Choose images above and upload them to this listing.</p>';
}

function setPhotoStatus(text, ok = true) {
  const status = $('photo-dialog-status');
  status.textContent = text;
  status.className = `admin-photo-status ${ok ? 'ok' : 'err'}`;
  status.setAttribute('role', ok ? 'status' : 'alert');
}

async function uploadSelectedPhotos() {
  if (!photoLotId) return;
  const input = $('photo-dialog-files');
  const files = [...input.files];
  if (!files.length) {
    setPhotoStatus('Choose at least one photo to upload.', false);
    return;
  }
  const body = new FormData();
  files.forEach(file => body.append('photos', file));
  const button = $('photo-dialog-upload');
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Uploading…';
  setPhotoStatus('Processing and uploading photos…');
  try {
    await api(`/api/admin/lots/${photoLotId}/photos`, { method: 'POST', body });
    input.value = '';
    await loadLots();
    renderPhotoGrid(lots.find(item => item.id === photoLotId));
    setPhotoStatus('Photos uploaded.');
  } catch (err) {
    setPhotoStatus(err.message, false);
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

async function onPhotoGrid(event) {
  const button = event.target.closest('button[data-remove-photo]');
  if (!button || !photoLotId || !confirm('Remove this photo from the listing?')) return;
  const photoId = Number(button.dataset.removePhoto);
  button.disabled = true;
  try {
    await api(`/api/admin/lots/${photoLotId}/photos/${photoId}`, { method: 'DELETE' });
    await loadLots();
    renderPhotoGrid(lots.find(item => item.id === photoLotId));
    setPhotoStatus('Photo removed.');
  } catch (err) {
    setPhotoStatus(err.message, false);
    button.disabled = false;
  }
}

function edit(id) {
  const lot = lots.find(item => item.id === id);
  if (!lot) return;
  editing = id;
  $('form-title').textContent = 'Edit lot #' + id;
  FIELDS.forEach(field => { $('a-' + field).value = lot[field] ?? (field === 'offer_type' ? 'sale' : ''); });
  pts = lot.boundary.map(point => ({ lat: point.lat, lng: point.lng }));
  redraw();
  map.fitBounds(poly.getBounds(), { maxZoom: 18, padding: [40, 40] });
  $('msg').innerHTML = '';
  document.querySelector('.admin-form-section')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

function resetForm() {
  editing = null;
  $('form-title').textContent = 'Add a lot';
  FIELDS.forEach(field => { $('a-' + field).value = field === 'barangay' ? BARANGAYS[0] : field === 'land_type' ? 'residential' : field === 'offer_type' ? 'sale' : field === 'status' ? 'available' : ''; });
  pts = [];
  redraw();
  $('msg').innerHTML = '';
}

function save() {
  if (pts.length < 3) {
    showMessage('Place at least 3 boundary points before saving.', false);
    return;
  }
  const body = { boundary: pts };
  FIELDS.forEach(field => { body[field] = $('a-' + field).value; });
  body.area_sqm = Math.round(areaSqm(pts) * 10) / 10;
  body.center_lat = pts.reduce((sum, point) => sum + point.lat, 0) / pts.length;
  body.center_lng = pts.reduce((sum, point) => sum + point.lng, 0) / pts.length;
  runAction($('save'), async () => {
    if (editing) await api('/api/lots/' + editing, { method: 'PUT', body });
    else await api('/api/lots', { method: 'POST', body });
    showMessage('Saved.');
    resetForm();
    await loadLots();
  });
}

async function loadFeedback() {
  $('fbsum').innerHTML = 'Loading…';
  try {
    const { avg, recent } = await api('/api/admin/feedback');
    const format = key => avg[key] ? Number(avg[key]).toFixed(2) : '-';
    $('fbsum').innerHTML = `<div class="admin-feedback-summary">Responses: <b>${Number(avg.count || 0)}</b><table>
      <tr><td>Functionality</td><td>${format('functionality')} / 5</td></tr><tr><td>Usability</td><td>${format('usability')} / 5</td></tr>
      <tr><td>Reliability</td><td>${format('reliability')} / 5</td></tr><tr><td>Satisfaction</td><td>${format('satisfaction')} / 5</td></tr></table></div>` +
      (recent.length ? recent.map(item => `<article class="admin-feedback-item"><p>“${esc(item.comment)}”</p><span>${esc(item.role)} · ${esc(String(item.created_at || '').slice(0, 10) || 'Date unavailable')}</span></article>`).join('') : '<p class="admin-empty">No feedback yet.</p>');
  } catch (err) {
    $('fbsum').innerHTML = `<div class="err">${esc(err.message)}</div>`;
  }
}

boot();
