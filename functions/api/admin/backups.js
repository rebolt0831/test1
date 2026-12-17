import {verifySession,getCookie,isOwner} from "../../_lib/session.js"

export async function onRequest({request,env}){
  const reply=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}})
  const user=await verifySession(getCookie(request,"session"),env.SESSION_SECRET)
  if(!await isOwner(user,env))return reply({},403)
  const token=env.BACKUP_DISPATCH_TOKEN
  const status=await env.SCENEAGB_KV.get("backup-status:v1","json")
  const api="https://api.github.com/repos/rebolt0831/test1/actions/workflows/backup.yml"
  const headers={"User-Agent":"sceneagb-backup","Authorization":"Bearer "+token,"Content-Type":"application/json"}
  if(request.method==="GET"){
    let last=null
    if(token){
      const r=await fetch(api+"/runs?branch=main&per_page=1",{headers})
      if(r.ok){
        const run=(await r.json()).workflow_runs?.[0]
        last=run?.conclusion||run?.status
      }else last="Check GitHub token"
    }
    return reply({status,last,configured:!!token})
  }
  if(!token||request.method!=="POST"||request.headers.get("Origin")!==new URL(request.url).origin||request.headers.get("X-Backup")!=="owner")return reply({},403)
  const {snapshot="",sections="all",confirm=""}=await request.json()
  const allowed=["all","main","exclusive","categories","pages","libraries","requests","showcase","history","images","other"]
  if(typeof sections!=="string"||sections.split(",").some(s=>!allowed.includes(s))||
    (snapshot && (confirm!=="RESTORE"||!status?.files?.includes(snapshot))))return reply({},400)
  const r=await fetch(api+"/dispatches",{method:"POST",headers,body:JSON.stringify({ref:"main",inputs:{snapshot,sections,confirm}})})
  return reply({ok:r.ok},r.ok?202:502)
}
