// No region code is returned to the browser. This hint changes the UI language only.
export default function locale(req,ctx){
  return Response.json({th:ctx.geo?.country?.code==='TH'}, {headers:{'Cache-Control':'private, no-store','Netlify-CDN-Cache-Control':'no-store'}})
}
export const config={path:'/api/language'}
