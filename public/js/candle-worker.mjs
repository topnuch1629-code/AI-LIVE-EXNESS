import {loadDay} from './market-bars.mjs?v=2.0.0'

// The worker never receives account data, exact fill times or prices.
let job
self.onmessage=async({data:{id,symbol,days}})=>{
  job?.abort()
  if(!days)return
  const controller=job=new AbortController()
  try{
    for(const day of days){
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(40000)])
      const bars=await loadDay(symbol,day,signal)
      if(controller.signal.aborted)return
      self.postMessage({id,day,bars})
    }
  }catch{
    if(!controller.signal.aborted)self.postMessage({id,failed:true})
  }
}
