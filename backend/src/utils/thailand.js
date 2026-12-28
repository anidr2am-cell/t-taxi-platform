// geoBoundaries gbOpen THA ADM0 76911100, simplified, rounded to 5 decimals.
// © OpenStreetMap contributors via Wambacher, ODbL 1.0
// https://www.openstreetmap.org/copyright | https://www.geoboundaries.org/api/current/gbOpen/THA/ADM0/
const polygons = require('./thailand.json');

// Even-odd crossing across all rings also excludes enclaves.
function inThailand(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return polygons.some(polygon => {
    let inside = false;
    for (const ring of polygon) {
      let [x, y] = ring[ring.length - 1];
      for (const [nextX, nextY] of ring) {
        if ((y > lat) !== (nextY > lat) &&
            lng < x + (nextX - x) * (lat - y) / (nextY - y)) inside = !inside;
        x = nextX;
        y = nextY;
      }
    }
    return inside;
  });
}

module.exports = inThailand;
