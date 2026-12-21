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
    return {id:b.id,gross,cost,net}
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
