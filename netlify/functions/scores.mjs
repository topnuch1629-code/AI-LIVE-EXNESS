import {leaderboard} from "../../public/js/core.mjs"
export default async function scores(request) {
  if(request.method!=="GET")return new Response(null,{status:405})
  try {
    const response=await fetch('https://ai-trading-arena-live.netlify.app/api/live-state',{signal:AbortSignal.timeout(5500),redirect:'error'})
    if(!response.ok)throw Error()
    const scores=leaderboard(await response.json())
    return Response.json(scores,{headers:{'Cache-Control':'public,max-age=15','Netlify-CDN-Cache-Control':'public,s-maxage=35,stale-while-revalidate=25'}})
  } catch {return Response.json({offline:true},{status:503,headers:{'Cache-Control':'no-store'}})}
}
export const config={path:'/api/scores'}
