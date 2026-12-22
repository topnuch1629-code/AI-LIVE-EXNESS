import {getStore} from '@netlify/blobs'
import {current,teams} from '../../public/js/core.mjs'

export const month=30*86400000
export const replayStore=()=>getStore({name:'arena-replay-v1',consistency:'strong'})
const key='summary'
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e8

// Observe team totals only. Recent trades can have an empty provider, and
// order IDs, fills and prices are not available in the public snapshot.
function observe(bot,previous,stamp){
  const {wins,losses,entries,openPositions}=bot
  if(![wins,losses,entries].every(count)||!Array.isArray(openPositions))return null
  const open=openPositions.length
  if(entries!==wins+losses+open)return null
  const next={wins,losses,entries,open,stamp,rounds:[],flat:null}
  const reset=!previous||['wins','losses','entries'].some(k=>previous[k]>next[k])
  if(!reset){
    next.rounds=previous.rounds.filter(r=>r.to>stamp-month)
    next.flat=previous.flat?.stamp>stamp-month?previous.flat:null
    // A round is an observed interval from flat to flat, not an individual trade.
    if(next.flat&&open===0&&entries>next.flat.entries){
      const base=next.flat
      next.rounds.unshift({from:base.stamp,to:stamp,wins:wins-base.wins,losses:losses-base.losses,
        changes:base.changes??[],trimmed:!!base.trimmed})
      next.rounds=next.rounds.slice(0,60)
    }else if(next.flat&&open>0&&open!==previous.open){
      // Only counts and observation times. Hold the series until flat again.
      const changes=[...(next.flat.changes??[]),[stamp,open]]
      if(changes.length>24)changes.splice(1,1)
      next.flat={...next.flat,changes,trimmed:next.flat.trimmed||next.flat.changes?.length===24}
    }
  }
  if(open===0)next.flat={stamp,wins,losses,entries}
  return next
}

export async function capture(data,stamp,store=replayStore(),now=Date.now()){
  if(!current(stamp,now))return
  for(let retry=0;retry<3;retry++){
    const old=await store.getWithMetadata(key,{type:'json'})
    if(old?.data.stamp>=stamp)return
    const byTeam={...old?.data.byTeam}
    for(const bot of data.bots){
      if(!Object.hasOwn(teams,bot.id))continue
      const item=observe(bot,old?.data.byTeam[bot.id],stamp)
      if(item)byTeam[bot.id]=item
      else if(byTeam[bot.id])byTeam[bot.id]={...byTeam[bot.id],flat:null}
    }
    if(!Object.keys(byTeam).length)return
    const saved=await store.setJSON(key,{stamp,byTeam},old?{onlyIfMatch:old.etag}:{onlyIfNew:true})
    if(saved.modified)return
  }
}

export async function readSummary(store,team,now){
  const item=(await store.get(key,{type:'json'}))?.byTeam[team]
  if(!item||item.stamp<=now-month||item.stamp>now+20000)return null
  const {stamp,wins,losses,rounds}=item
  // Neither an active position nor anything identifying a trading account
  // can cross the member boundary.
  return {stamp,wins,losses,rounds:rounds.filter(r=>r.to>now-month)}
}
