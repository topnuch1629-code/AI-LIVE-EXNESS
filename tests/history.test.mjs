import test from 'node:test'
import assert from 'node:assert/strict'
import {historyFor} from '../netlify/lib/history.mjs'
import {follow} from '../netlify/functions/follow.mjs'
import {mockDB} from '../scripts/mock.mjs'
import {month} from '../netlify/lib/replay.mjs'

const now=Date.now()
const trade={symbol:'TEST',side:'SELL',opened:now-80000,closed:now-10000,entry:1.12345,exit:1.12456,cents:-29}
async function archive(rows){
  const db=mockDB()
  await db.setJSON('closed',{asOf:now,teams:{Claude:rows,Gemini:[{...trade,symbol:'OTHER'}]}})
  return db
}
test('private trade history preserves reported cents and precision and strips all other fields',async()=>{
  const recent={...trade,closed:now,cents:0}
  const db=await archive([{...trade,login:'omit',position_id:'omit'},recent])
  assert.deepEqual(await historyFor(db,'Claude',now),{asOf:now,trades:[recent,trade]})
  assert.equal(await historyFor(db,'constructor',now),null)
  assert.equal(await historyFor(db,'Grok',now),null)
  assert.equal(await historyFor(db,'Claude',now-70000),null)
})
test('reject open, malformed and future fills instead of showing guessed outcomes',async()=>{
  for(const bad of [{closed:0},{closed:now+1},{opened:now},{symbol:'<b>'},{entry:Infinity},{exit:null},{side:'HOLD'},{cents:1.2}]){
    assert.equal(await historyFor(await archive([{...trade,...bad}]),'Claude',now),null)
  }
})
test('follow reads only a verified active member’s chosen team and never calls the stream',async()=>{
  const db=mockDB(),copy=await archive([trade])
  const origin='https://fixture.example'
  let reads=0
  const call=(action='',time=now,signed=true,down=false)=>follow(new Request(origin+'/api/follow?team=Gemini',{
    method:action?'POST':'GET',headers:{origin,'X-Arena-Team':action==='start'?'Claude':'Gemini','X-Arena-Action':action}
  }),'x'.repeat(48),{identify:()=>signed?{id:'fixture',email:'qa@example.org'}:null,
    members:()=>db,summary:()=>db,history:()=>{reads++;if(down)throw Error();return copy},now:time}).then(r=>r.json())
  assert.equal((await call('',now,false)).history,undefined)
  assert.equal((await call()).history,undefined)
  assert.equal(reads,0)
  assert.deepEqual((await call('start')).history.trades,[trade])
  assert.deepEqual((await call()).history.trades,[trade])
  assert.equal((await call('pause')).history,undefined)
  assert.equal((await call()).history,undefined)
  assert.equal(reads,2)
  assert.equal((await call('resume',now,true,true)).history,null)
  assert.equal((await call('',now+month)).history,undefined)
  assert.equal(reads,3)
})
