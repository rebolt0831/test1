import { verifySession, getCookie, isLiveAdmin } from "../../_lib/session.js"
import { migrationState, migrate } from "../../_lib/records.js"

export async function onRequest({request,env}) {
  const reply = (body,status=200) => Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}})
  const user = await verifySession(getCookie(request,"session"),env.SESSION_SECRET)
  if (!user || !(await isLiveAdmin(user,env))) return reply({},403)
  const db = env.SCENEAGB_DB
  const post = request.method === "POST"
  if (post && (request.headers.get("Origin") !== new URL(request.url).origin ||
      request.headers.get("X-Sceneagb-Migration") !== "copy")) return reply({},403)
  if (!post && request.method !== "GET") return reply({},405)
  try {
    const {phase,checked,started} = post ? await migrate(env) : await migrationState(db)
    const wait = phase==="copying" ? Math.max(0,started+90-Math.floor(Date.now()/1000)) : 0
    return reply({phase,checked,wait})
  } catch (error) {
    console.error("D1 migration check failed",error.name)
    return reply({error:"Could not verify the next batch. Check the D1 binding and retry."},503)
  }
}
