const { createHash } = require('node:crypto');

const CELL_DEGREES = 0.002;
const HIGH_OVERLAP = 0.82;
const POSSIBLE_OVERLAP = 0.5;
const HIGH_DISTANCE_M = 25;
const POSSIBLE_DISTANCE_M = 75;
const EARTH_RADIUS_M = 6371008.8;

function normalizeBoundary(boundary) {
  if (typeof boundary === 'string') {
    try { boundary = JSON.parse(boundary); } catch { return null; }
  }
  if (!Array.isArray(boundary)) return null;
  const points = [];
  for (const item of boundary) {
    const lat = Number(item?.lat);
    const lng = Number(item?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    const point = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
    const previous = points[points.length - 1];
    if (!previous || previous.lat !== point.lat || previous.lng !== point.lng) points.push(point);
  }
  if (points.length > 1) {
    const first = points[0];
    const last = points[points.length - 1];
    if (first.lat === last.lat && first.lng === last.lng) points.pop();
  }
  if (points.length < 3 || new Set(points.map(point => `${point.lat},${point.lng}`)).size < 3) return null;
  return points;
}

function canonicalBoundary(points) {
  const sequences = [points, [...points].reverse()];
  let best = '';
  for (const sequence of sequences) {
    for (let index = 0; index < sequence.length; index++) {
      const rotated = [...sequence.slice(index), ...sequence.slice(0, index)];
      const value = rotated.map(point => `${point.lat.toFixed(6)},${point.lng.toFixed(6)}`).join(';');
      if (!best || value < best) best = value;
    }
  }
  return best;
}

function boundaryFingerprint(boundary) {
  const points = normalizeBoundary(boundary);
  return points ? createHash('sha256').update(canonicalBoundary(points)).digest('hex') : null;
}

function centroid(points) {
  return points.reduce((sum, point) => ({ lat: sum.lat + point.lat, lng: sum.lng + point.lng }),
    { lat: 0, lng: 0 });
}

function polygonCenter(points) {
  const sum = centroid(points);
  return { lat: sum.lat / points.length, lng: sum.lng / points.length };
}

function polygonArea(points) {
  const origin = points[0];
  const scaleX = 111320 * Math.cos(origin.lat * Math.PI / 180);
  const scaleY = 110574;
  const projected = points.map(point => [(point.lng - origin.lng) * scaleX, (point.lat - origin.lat) * scaleY]);
  let sum = 0;
  projected.forEach((point, index) => {
    const next = projected[(index + 1) % projected.length];
    sum += point[0] * next[1] - next[0] * point[1];
  });
  return Math.abs(sum) / 2;
}

function distanceM(a, b) {
  const radians = value => value * Math.PI / 180;
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

function onSegment(point, a, b) {
  const cross = (point.lng - a.lng) * (b.lat - a.lat) - (point.lat - a.lat) * (b.lng - a.lng);
  if (Math.abs(cross) > 1e-10) return false;
  return point.lat >= Math.min(a.lat, b.lat) - 1e-10 && point.lat <= Math.max(a.lat, b.lat) + 1e-10
    && point.lng >= Math.min(a.lng, b.lng) - 1e-10 && point.lng <= Math.max(a.lng, b.lng) + 1e-10;
}

function pointInPolygon(point, polygon, includeBoundary = true) {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const a = polygon[previous];
    const b = polygon[index];
    if (onSegment(point, a, b)) return includeBoundary;
    if ((a.lat > point.lat) !== (b.lat > point.lat)
      && point.lng < (b.lng - a.lng) * (point.lat - a.lat) / (b.lat - a.lat) + a.lng) inside = !inside;
  }
  return inside;
}

function segmentsIntersect(a, b, c, d) {
  const orientation = (p, q, r) => (q.lat - p.lat) * (r.lng - p.lng) - (q.lng - p.lng) * (r.lat - p.lat);
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  return (Math.abs(o1) <= 1e-10 && onSegment(c, a, b))
    || (Math.abs(o2) <= 1e-10 && onSegment(d, a, b))
    || (Math.abs(o3) <= 1e-10 && onSegment(a, c, d))
    || (Math.abs(o4) <= 1e-10 && onSegment(b, c, d));
}

function isSimplePolygon(points) {
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      if (j === i + 1 || (i === 0 && j === points.length - 1)) continue;
      if (segmentsIntersect(points[i], points[(i + 1) % points.length], points[j], points[(j + 1) % points.length])) return false;
    }
  }
  return true;
}

function samplePoints(points) {
  const center = polygonCenter(points);
  const samples = [center];
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length];
    for (const ratio of [0.25, 0.5, 0.75]) {
      const edge = { lat: point.lat + (next.lat - point.lat) * ratio, lng: point.lng + (next.lng - point.lng) * ratio };
      samples.push({ lat: edge.lat + (center.lat - edge.lat) * 0.2, lng: edge.lng + (center.lng - edge.lng) * 0.2 });
    }
  });
  return samples;
}

function coverage(source, target) {
  const samples = samplePoints(source);
  return samples.filter(point => pointInPolygon(point, target, false)).length / samples.length;
}

function polygonsIntersect(a, b) {
  if (pointInPolygon(polygonCenter(a), b) || pointInPolygon(polygonCenter(b), a)) return true;
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (segmentsIntersect(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
    }
  }
  return false;
}

function compareBoundaries(a, b) {
  const first = normalizeBoundary(a);
  const second = normalizeBoundary(b);
  if (!first || !second) return null;
  const firstArea = polygonArea(first);
  const secondArea = polygonArea(second);
  if (!(firstArea > 0) || !(secondArea > 0)) return null;
  const exact = boundaryFingerprint(first) === boundaryFingerprint(second);
  const overlap = Math.max(coverage(first, second), coverage(second, first));
  const areaRatio = Math.min(firstArea, secondArea) / Math.max(firstArea, secondArea);
  const distance = distanceM(polygonCenter(first), polygonCenter(second));
  const intersects = polygonsIntersect(first, second);
  let confidence = null;
  if (exact || (intersects && overlap >= HIGH_OVERLAP && areaRatio >= 0.65)
    || (areaRatio >= 0.9 && distance <= HIGH_DISTANCE_M && overlap >= 0.75)) confidence = 'high';
  else if (intersects && overlap >= POSSIBLE_OVERLAP && areaRatio >= 0.35 && distance <= POSSIBLE_DISTANCE_M) confidence = 'possible';
  return {
    confidence,
    overlap: Number(overlap.toFixed(3)),
    area_ratio: Number(areaRatio.toFixed(3)),
    distance_m: Math.round(distance)
  };
}

function bounds(points) {
  return points.reduce((box, point) => ({
    minLat: Math.min(box.minLat, point.lat), maxLat: Math.max(box.maxLat, point.lat),
    minLng: Math.min(box.minLng, point.lng), maxLng: Math.max(box.maxLng, point.lng)
  }), { minLat: Infinity, maxLat: -Infinity, minLng: Infinity, maxLng: -Infinity });
}

function gridKeys(boundary) {
  const points = normalizeBoundary(boundary);
  if (!points) return [];
  const box = bounds(points);
  const keys = [];
  for (let lat = Math.floor(box.minLat / CELL_DEGREES); lat <= Math.floor(box.maxLat / CELL_DEGREES); lat++) {
    for (let lng = Math.floor(box.minLng / CELL_DEGREES); lng <= Math.floor(box.maxLng / CELL_DEGREES); lng++) keys.push(`${lat}:${lng}`);
  }
  return keys.sort();
}

function findDuplicates(boundary, candidates, currentUserId, excludeLotId = null) {
  const matches = [];
  for (const row of candidates) {
    if (excludeLotId && Number(row.id) === Number(excludeLotId)) continue;
    const comparison = compareBoundaries(boundary, row.boundary);
    if (!comparison?.confidence) continue;
    const visible = row.owner_id === currentUserId || row.approval === 'approved';
    matches.push({
      id: visible ? row.id : null,
      title: visible ? row.title : 'A pending lot listing',
      barangay: visible ? row.barangay : '',
      address: visible ? row.address : '',
      status: row.status,
      approval: row.approval,
      ...comparison
    });
  }
  return matches.sort((a, b) => (a.confidence === b.confidence ? b.overlap - a.overlap : a.confidence === 'high' ? -1 : 1));
}

module.exports = {
  normalizeBoundary,
  boundaryFingerprint,
  polygonCenter,
  polygonArea,
  isSimplePolygon,
  bounds,
  gridKeys,
  compareBoundaries,
  findDuplicates
};
