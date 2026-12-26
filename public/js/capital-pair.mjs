const allowed = [1, 10, 100, 1000]

export function readCapitalPair(saved) {
  try {
    const pair = JSON.parse(saved)
    if (Array.isArray(pair) && pair.length === 2 && pair[0] !== pair[1] &&
        pair.every(scale => allowed.includes(scale))) return pair
  } catch { /* Ignore an invalid preference. */ }
  return [100, 1000]
}

// Keep tap order separate from display order so any two distinct taps choose a pair.
export function selectScale(pair, scale) {
  if (!allowed.includes(scale) || pair[1] === scale) return pair
  return [pair[1], scale]
}
