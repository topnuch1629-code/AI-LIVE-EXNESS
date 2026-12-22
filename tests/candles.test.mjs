import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateRawSync,crc32} from 'node:zlib'
import {source,daysFor,tickParser,decodeDay,groupBars,visibleBars,DAY,M5} from '../public/js/market-bars.mjs'

const day=Date.UTC(2026,0,12)
const header='"Exness","Symbol","Timestamp","Bid","Ask"\n'
const tick=(time,bid)=>'"exness","TESTm","2026-01-12 '+time+'Z",'+bid+',110.55\n'
const body=header+tick('00:00:00.001',100)+tick('00:02:01.000',103)+tick('00:04:00.005',98)+tick('00:04:59.999',102)+tick('00:05:00.000',99)+tick('01:00:01.100',104)
function bars(){
  const parser=tickParser('TEST',day)
  for(let i=0;i<body.length;i+=17)parser.push(body.slice(i,i+17))
  return parser.finish()
}
function zip(){
  const name=Buffer.from('Exness_TESTm_2026_01_12.csv')
  const compressed=deflateRawSync(body)
  const start=Buffer.alloc(30),cd=Buffer.alloc(46),end=Buffer.alloc(22)
  start.writeUInt32LE(0x04034b50)
  cd.writeUInt32LE(0x02014b50)
  for(const [buffer,offset] of [[start,0],[cd,2]]){
    buffer.writeUInt16LE(8,offset+8)
    buffer.writeUInt32LE(crc32(body),offset+14)
    buffer.writeUInt32LE(compressed.length,offset+18)
    buffer.writeUInt32LE(body.length,offset+22)
    buffer.writeUInt16LE(name.length,offset+26)
  }
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(1,8); end.writeUInt16LE(1,10)
  end.writeUInt32LE(cd.length+name.length,12)
  end.writeUInt32LE(start.length+name.length+compressed.length,16)
  return Buffer.concat([start,name,compressed,cd,name,end])
}
test('daily URL is restricted to one standard account market and a UTC date',()=>{
  assert.equal(source('TEST',day).url,'https://ticks.ex2archive.com/ticks/TESTm/2026/01/12/Exness_TESTm_2026_01_12.zip')
  for(const symbol of ['../TEST','?token','TEST/','', 'https://example.org'])assert.throws(()=>source(symbol,day))
  assert.deepEqual(daysFor(day+DAY-1000,day+DAY),[day,day+DAY])
  assert.throws(()=>daysFor(day,day+7*DAY))
})
test('Bid OHLC respects 5-minute boundaries and never fills missing intervals',()=>{
  assert.deepEqual(bars(),[
    {at:day,open:100,high:103,low:98,close:102},
    {at:day+M5,open:99,high:99,low:99,close:99},
    {at:day+12*M5,open:104,high:104,low:104,close:104}
  ])
  for(const interval of [3*M5,12*M5]){
    assert.deepEqual(groupBars(bars(),interval)[0],{at:day,open:100,high:103,low:98,close:99})
    assert.equal(groupBars(bars(),interval).length,2)
  }
})
test('arrow indices follow opening and closing buckets including a single shared candle',()=>{
  const trade={opened:day+M5-1,closed:day+M5}
  const r=visibleBars(bars(),trade,M5)
  assert.deepEqual([r.entry,r.exit],[0,1])
  const one=visibleBars(groupBars(bars(),3*M5),trade,3*M5)
  assert.deepEqual([one.entry,one.exit],[0,0])
  assert.equal(visibleBars(bars(),{...trade,closed:day+2*M5},M5),null)
})
test('corrupt dates, other symbols, invalid prices and reversed ticks are rejected',()=>{
  for(const bad of [body.replace('TESTm','OTHERm'),body.replace('01-12','01-11'),body.replace('100,','0,'),body+tick('00:00:00.000',97)]){
    assert.throws(()=>tickParser('TEST',day).push(bad))
  }
})
test('only a single valid matching archive can produce a chart',async()=>{
  const data=zip()
  assert.deepEqual(await decodeDay(data,'TEST',day),bars())
  await assert.rejects(decodeDay(data,'OTHER',day))
  await assert.rejects(decodeDay(data.subarray(0,data.length-2),'TEST',day))
  const offset=data.readUInt32LE(data.length-6)
  data[offset+16]^=1
  await assert.rejects(decodeDay(data,'TEST',day))
  data.writeUInt32LE(200*1024*1024,offset+24)
  await assert.rejects(decodeDay(data,'TEST',day))
})
