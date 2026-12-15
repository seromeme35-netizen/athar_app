/* Mirrored in functions/lib.js. A cell is 0.03 deg tall (about 3.3 km) and 0.04 deg wide
   (3.5 km or more anywhere in Iraq). A device is found by looking at its own cell and the 8
   around it, so every device within 3 km is always covered. */
export const CELL_LAT = 0.03;
export const CELL_LNG = 0.04;

export function cellOf(lat, lng) {
  return Math.floor(lat / CELL_LAT) + "_" + Math.floor(lng / CELL_LNG);
}

export function neighborCells(lat, lng) {
  const y = Math.floor(lat / CELL_LAT);
  const x = Math.floor(lng / CELL_LNG);
  const out = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) out.push((y + dy) + "_" + (x + dx));
  return out;
}

export function distanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
