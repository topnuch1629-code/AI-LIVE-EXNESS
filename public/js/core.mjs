export const teams={
  Claude:{host:'Cole',color:'#ff9a70'}, OpenAI:{host:'Miller',color:'#4aefc0'},
  Gemini:{host:'Kin',color:'#78c6ff'}, Grok:{host:'Jane',color:'#ce9aff'}
}
export const current=(stamp,now=Date.now())=>Number.isFinite(stamp)&&stamp>now-120000&&stamp<=now+20000
export function leaderboard(data) {
  const stamp=Date.parse(data.updated_at_utc)
  if (!Number.isFinite(stamp)||data.bots.length!==4||new Set(data.bots.map(b=>b.id)).size!==4) throw Error('Incomplete feed')
  const all=data.bots.map(b=>{
    if(!Object.hasOwn(teams,b.id)||![b.balance,b.floating,b.apiTotal].every(Number.isFinite)||b.apiTotal<0)throw Error('Invalid team')
    const gross=Math.round((b.balance+b.floating-10000)*100)/100
    const cost=Math.round(b.apiTotal*10000)/10000
    const net=Math.round((gross-cost)*100)/100
    if(![net,gross,cost].every(Number.isFinite))throw Error('Invalid amount')
    const row={id:b.id,gross,cost,net}
    if(typeof b.model==='string'&&b.model.trim())row.model=b.model.trim()
    if(Number.isFinite(b.apiToday)&&b.apiToday>=0)row.apiToday=Math.round(b.apiToday*10000)/10000
    if(Number.isFinite(b.apiCap)&&b.apiCap>0)row.apiCap=Math.round(b.apiCap*10000)/10000
    if(Number.isInteger(b.wins)&&b.wins>=0)row.wins=b.wins
    if(Number.isInteger(b.losses)&&b.losses>=0)row.losses=b.losses
    if(Number.isInteger(b.entries)&&b.entries>=0)row.entries=b.entries
    if(Number.isInteger(b.cycles)&&b.cycles>=0)row.cycles=b.cycles
    if(Number.isFinite(b.profitFactor)&&b.profitFactor>=0)row.profitFactor=Math.round(b.profitFactor*100)/100
    if(Number.isFinite(b.bestTrade))row.bestTrade=Math.round(b.bestTrade*100)/100
    if(Array.isArray(b.openPositions))row.openPositions=b.openPositions.length
    if(typeof b.budgetMode==='string'&&b.budgetMode.trim())row.budgetMode=b.budgetMode.trim()
    return row
  })
  return {stamp,total:all.length,rows:all.filter(b=>b.net>0).sort((a,b)=>b.net-a.net)}
}
export const cash=(v,signed=true,digits=2)=>(signed&&v>0?'+':'')+'$'+v.toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits})
export const youtube={
  channelId:'UC7IaMxOwBeU3-cH1epua3oQ',
  videoId:'4cNRzbFPfe4',
  liveUrl:'https://www.youtube.com/channel/UC7IaMxOwBeU3-cH1epua3oQ/live',
  watchUrl:'https://www.youtube.com/watch?v=4cNRzbFPfe4',
  embedUrl:'https://www.youtube-nocookie.com/embed/4cNRzbFPfe4?autoplay=1&playsinline=1&rel=0'
}
export const attributionSources=['yt-live','yt-desc','google','guide','replay','direct','other']
export function normalizeSource(raw){
  if(typeof raw!=='string')return 'direct'
  const clean=raw.trim().toLowerCase()
  if(!clean)return 'direct'
  return attributionSources.includes(clean)?clean:'other'
}
