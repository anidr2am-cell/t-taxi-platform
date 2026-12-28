const cities = [
  /bangkok|бангкок|กรุงเทพ|방콕|バンコク|曼谷/iu,
  /patt?aya|патта?й?я|พัทยา|파타야|パタヤ|芭[提達达堤]雅/iu,
  /phuket|пхукет|ภูเก็ต|푸켓|プーケット|普吉|布吉/iu,
];

// Compare whole names only. Keep accents and Thai combining marks intact.
function key(value) {
  return (value || '').normalize('NFKC').toLowerCase().replace(/[\s,、]+/gu, ' ').trim();
}

function rankPlaces(rows, input, providerNames = new Map()) {
  const query = key(input);
  const city = cities.find(pattern => pattern.test(input));
  const score = row => {
    const exact = query && (key(row.mainText) === query || key(providerNames.get(row.placeId)) === query);
    const locality = city ? Number(city.test(row.secondaryText)) * 2 + Number(city.test(row.mainText)) : 0;
    return (exact ? 4 : 0) + locality;
  };
  return rows.sort((a, b) => score(b) - score(a));
}

module.exports = { cities, rankPlaces };
