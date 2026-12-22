import {getStore} from '@netlify/blobs'
import {teams} from '../../public/js/core.mjs'

export const historyStore=()=>getStore({name:'arena-trade-archive-v1',consistency:'strong'})
const price=n=>Number.isFinite(n)&&n>0&&n<1e9

// Only the team from the server-side trial is allowed here. No visitor
// request can reach the local export or the stream, even on a cache miss.
export async function historyFor(store,team,now){
  if(!Object.hasOwn(teams,team))return null
  const snapshot=await store.get('closed',{type:'json'})
  const asOf=snapshot?.asOf
  const rows=snapshot?.teams?.[team]
  if(!Number.isSafeInteger(asOf)||asOf<=0||asOf>now+60000||!Array.isArray(rows)||rows.length>500)return null
  const trades=[]
  for(const row of rows){
    const {symbol,side,opened,closed,entry,exit,cents}=row||{}
    if(typeof symbol!=='string'||!/^[A-Za-z0-9_]{1,24}$/.test(symbol)||!['BUY','SELL'].includes(side)||
      !Number.isSafeInteger(opened)||!Number.isSafeInteger(closed)||opened<=0||closed<opened||
      closed>Math.min(now,asOf+60000)||!price(entry)||!price(exit)||
      !Number.isSafeInteger(cents)||Math.abs(cents)>=1e11)return null
    trades.push({symbol,side,opened,closed,entry,exit,cents})
  }
  return {asOf,trades:trades.sort((a,b)=>b.closed-a.closed||b.opened-a.opened)}
}
