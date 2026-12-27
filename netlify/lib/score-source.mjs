export async function readScores() {
  const response = await fetch('https://ai-trading-arena-live.netlify.app/api/live-state', {
    signal: AbortSignal.timeout(5500),
    redirect: 'error',
  })
  if (!response.ok) throw Error('Upstream error')
  return response.json()
}
