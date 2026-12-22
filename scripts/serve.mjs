import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve,extname,sep} from 'node:path'
import scores from '../netlify/functions/scores.mjs'
import {mockDB} from './mock.mjs'
import {follow} from '../netlify/functions/follow.mjs'
import {randomBytes} from 'node:crypto'
const db=mockDB()
const trialSecret=randomBytes(32).toString('hex')
import {handle} from '../netlify/functions/partner.mjs'
const base=resolve('public')
const port=Number(process.env.PORT||18562)
const mime={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.webp':'image/webp','.avif':'image/avif','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.woff2':'font/woff2','.zip':'application/zip','.txt':'text/plain; charset=utf-8','.xml':'application/xml; charset=utf-8'}
const pretty={
  '/':'/index.html',
  '/th':'/th/index.html',
  '/guide':'/guide.html',
  '/th/guide':'/th/guide.html',
  '/replay':'/replay.html',
  '/th/replay':'/th/replay.html',
  '/methodology':'/methodology.html',
  '/th/methodology':'/th/methodology.html',
  '/follow':'/follow.html',
  '/review':'/review.html',
  '/terms':'/terms.html',
  '/th/terms':'/th/terms.html'
}
let cache,expires=0
createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1:'+port)
  try{
    if(url.pathname.startsWith('/api/')){
      const input=new Request(url,{method:req.method,headers:req.headers,...(req.method==='POST'?{body:req,duplex:'half'}:{})})
      let out
      if(url.pathname==='/api/follow'){out=await follow(input,trialSecret,{identify:async()=>null})}else if(url.pathname==='/api/language'){out=Response.json({th:process.env.THAI_PREVIEW==='1'})}else if(url.pathname==='/api/scores'){
        if(!cache||expires<Date.now()){cache=await scores(input);expires=Date.now()+30000}
        out=cache.clone()
      }else out=await handle(input,{},db)
      res.writeHead(out.status,Object.fromEntries(out.headers))
      return res.end(Buffer.from(await out.arrayBuffer()))
    }
    const rawPath=decodeURIComponent(url.pathname)
    const cleanPath=rawPath.length>1&&rawPath.endsWith('/')?rawPath.slice(0,-1):rawPath
    const mapped=pretty[cleanPath]||rawPath
    const file=resolve(base,mapped.replace(/^\/+/,''))
    if(!file.startsWith(base+sep))throw Error()
    const data=await readFile(file)
    res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'});res.end(data)
  }catch{res.writeHead(404);res.end('Not found')}
}).listen(port,'127.0.0.1',()=>console.log('Preview http://127.0.0.1:'+port))
