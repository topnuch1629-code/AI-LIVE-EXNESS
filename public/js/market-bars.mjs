// The viewer reads a public daily archive directly from Exness. Only the
// symbol and UTC day are used for the request. No member or order fields.
export const DAY=86400000, M5=300000
const maxZip=24*1024*1024,maxCSV=128*1024*1024
function requireValue(ok){if(!ok)throw Error('Invalid daily archive')}
export function source(symbol,day){
  requireValue(typeof symbol==='string'&&/^[A-Za-z0-9_]{1,24}$/.test(symbol)&&Number.isSafeInteger(day)&&day>0&&day%DAY===0)
  const date=new Date(day).toISOString().slice(0,10)
  const code=symbol+'m'
  const file='Exness_'+code+'_'+date.replaceAll('-','_')
  return {date,code,file,url:'https://ticks.ex2archive.com/ticks/'+code+'/'+date.replaceAll('-','/')+'/'+file+'.zip'}
}
export function daysFor(opened,closed){
  const first=Math.floor(opened/DAY)*DAY,last=Math.floor(closed/DAY)*DAY
  requireValue(Number.isSafeInteger(first)&&first>0&&closed>=opened&&last-first<7*DAY)
  return Array.from({length:1+(last-first)/DAY},(_,i)=>first+i*DAY)
}
export function groupBars(input,period){
  requireValue([M5,3*M5,12*M5].includes(period))
  const result=[]
  for(const b of input){
    const at=Math.floor(b.at/period)*period
    const last=result.at(-1)
    if(!last||last.at!==at)result.push({...b,at})
    else{
      last.high=Math.max(last.high,b.high)
      last.low=Math.min(last.low,b.low)
      last.close=b.close
    }
  }
  return result
}
export function visibleBars(bars,trade,period){
  const start=Math.floor(trade.opened/period)*period
  const finish=Math.floor(trade.closed/period)*period
  const left=bars.findIndex(b=>b.at===start),right=bars.findIndex(b=>b.at===finish)
  if(left<0||right<left)return null
  const padding=Math.max(8,Math.ceil((42-(right-left+1))/2))
  const first=Math.max(0,Math.min(left-padding,bars.length-(right-left+1+2*padding)))
  const visible=bars.slice(first,Math.max(right+1+padding,first+42))
  return {bars:visible,entry:left-first,exit:right-first}
}

const crcTable=Uint32Array.from({length:256},(_,v)=>{
  for(let i=0;i<8;i++)v=(v&1)?(v>>>1)^0xedb88320:v>>>1
  return v
})

// A single named deflate member. Never extract paths or trust expanded sizes.
export async function decodeDay(bytes,symbol,day){
  const expected=source(symbol,day)
  requireValue(bytes.length>=98&&bytes.length<=maxZip)
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true)
  const end=bytes.length-22
  requireValue(u32(end)===0x06054b50&&u16(end+10)===1&&u16(end+20)===0)
  const cd=u32(end+16)
  requireValue(cd+46<=end&&u32(cd)===0x02014b50&&u32(cd+42)===0&&u32(0)===0x04034b50)
  requireValue(u16(cd+10)===8&&u16(8)===8&&!(u16(6)&1))
  const text=new TextDecoder('utf-8',{fatal:true})
  const name=expected.file+'.csv'
  requireValue(text.decode(bytes.subarray(cd+46,cd+46+u16(cd+28)))===name)
  requireValue(text.decode(bytes.subarray(30,30+u16(26)))===name)
  const offset=30+u16(26)+u16(28),size=u32(cd+20),length=u32(cd+24)
  requireValue(length>0&&length<=maxCSV&&offset+size<=cd)
  const stream=new Blob([bytes.subarray(offset,offset+size)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const reader=stream.getReader(),parser=tickParser(symbol,day)
  let count=0,crc=-1
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      count+=value.length
      requireValue(count<=length)
      for(let i=0;i<value.length;i++)crc=crcTable[(crc^value[i])&255]^(crc>>>8)
      parser.push(text.decode(value,{stream:true}))
    }
    requireValue(count===length&&((crc^-1)>>>0)===u32(cd+16))
    return parser.finish()
  }finally{await reader.cancel().catch(()=>{})}
}

export function tickParser(symbol,day){
  const {code,date}=source(symbol,day)
  const prefix='"exness","'+code+'","'+date+' '
  const bars=[]
  let carry='',header=false,previous=-1
  function row(line){
    if(!header){
      requireValue(line==='"Exness","Symbol","Timestamp","Bid","Ask"')
      header=true
      return
    }
    if(!line)return
    requireValue(line.startsWith(prefix))
    const match=/^(\d{2}):(\d{2}):(\d{2})\.(\d{3})Z",(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/.exec(line.slice(prefix.length))
    requireValue(match&&+match[1]<24&&+match[2]<60&&+match[3]<60)
    const stamp=day+(+match[1])*3600000+(+match[2])*60000+(+match[3])*1000+(+match[4])
    const bid=Number(match[5]),ask=Number(match[6])
    requireValue(stamp>=previous&&bid>0&&bid<1e9&&ask>0&&ask<1e9)
    previous=stamp
    const at=Math.floor(stamp/M5)*M5
    const bar=bars.at(-1)
    if(!bar||at!==bar.at)bars.push({at,open:bid,high:bid,low:bid,close:bid})
    else{
      bar.high=Math.max(bar.high,bid)
      bar.low=Math.min(bar.low,bid)
      bar.close=bid
    }
  }
  return {
    push(chunk){
      const lines=(carry+chunk).split(/\r?\n/)
      carry=lines.pop()
      requireValue(carry.length<512)
      for(const line of lines)row(line)
    },
    finish(){
      if(carry)row(carry)
      requireValue(header&&bars.length)
      return bars
    }
  }
}
export async function loadDay(symbol,day,signal){
  const {url}=source(symbol,day)
  const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal})
  if(!res.ok)throw Error('Archive not available')
  const length=Number(res.headers.get('Content-Length'))
  requireValue(length>0&&length<=maxZip)
  const bytes=new Uint8Array(length)
  const reader=res.body.getReader()
  let start=0
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      requireValue(start+value.length<=length)
      bytes.set(value,start)
      start+=value.length
    }
    requireValue(start===length)
  }finally{await reader.cancel().catch(()=>{})}
  return decodeDay(bytes,symbol,day)
}
