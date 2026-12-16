import {verifySession,getCookie,isOwner} from "../../_lib/session.js"
import {prepareJournal,commit,lifetime} from "../../_lib/journal.js"

export async function onRequest(ctx) {
  try { return await handle(ctx) }
  catch(error) {
    console.error("Catalogue operation failed",error.name)
    return Response.json({error:"Could not confirm the operation. Wait a minute and reload before retrying."},{status:503})
  }
}

async function handle({request,env}) {
  const reply=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}})
  const user=await verifySession(getCookie(request,"session"),env.SESSION_SECRET)
  if(!await isOwner(user,env))return reply({error:"Owner only"},403)
  const url=new URL(request.url), db=env.SCENEAGB_DB
  await prepareJournal(db)
  if(request.method==="GET"){
    const bin=url.searchParams.has("bin")
    const cursor=Number(url.searchParams.get("before")) || Number.MAX_SAFE_INTEGER
    const {results}=await db.prepare(`SELECT id,stamp,actor,details,pending FROM pack_events
      WHERE id<? ${bin?"AND snapshot IS NOT NULL":""} ORDER BY id DESC LIMIT 51`).bind(cursor).all()
    return reply({items:results.slice(0,50).map(r=>({...JSON.parse(r.details),id:r.id,stamp:r.stamp,actor:r.actor,pending:r.pending})),more:results.length>50})
  }
  if(request.method!=="POST" || request.headers.get("Origin")!==url.origin)return reply({},403)
  const {id,action,version}=await request.json()
  const row=await db.prepare("SELECT details,snapshot FROM pack_events WHERE id=? AND snapshot IS NOT NULL AND stamp>?").bind(id,Date.now()-lifetime).first()
  if(!row)return reply({error:"Item expired or already removed."},404)
  const info=JSON.parse(row.details)
  if(action==="purge"){
    await db.batch([
      db.prepare(`INSERT INTO pack_events(stamp,actor,operation,details,pending)
        SELECT ?,?,'Purged',json_set(details,'$.operation','Purged'),0 FROM pack_events WHERE id=? AND snapshot IS NOT NULL`).bind(Date.now(),user.username+" ("+user.id+")",id),
      db.prepare("UPDATE pack_events SET snapshot=NULL WHERE id=?").bind(id)
    ])
    return reply({ok:true})
  }
  if(action!=="restore")return reply({},400)
  const {pack,index}=JSON.parse(row.snapshot)
  const kv=env.SCENEAGB_KV
  if(Number(await kv.get("site-version"))!==version)return reply({error:"Catalogue changed. Reload before restoring."},409)
  const list=await kv.get(info.key,"json")
  if(!Array.isArray(list)||list.length>=500||list.some(p=>p.id===pack.id))
    return reply({error:"Catalogue unavailable, full or already contains this pack."},409)
  list.splice(index,0,pack)
  await commit(env,user,version,[[info.key,list]],[{...info,operation:"Restored"}],id)
  return reply({ok:true})
}
