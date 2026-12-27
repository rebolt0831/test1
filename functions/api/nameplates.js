import { scheduled } from "../_lib/actions.js"
import { schema } from "../_lib/plates.js"

const workflow = "rebolt0831/test1/.github/workflows/nameplates.yml@refs/heads/main"
const path = id => "nameplates/" + id + ".webp"

export async function storePlate(db, bucket, id, bytes) {
  const pending = await db.prepare("SELECT id FROM plate_cache WHERE ready=0 AND id=?").bind(id).first()
  if (!pending) return
  // Workflow concurrency serializes uploads. Reuse the same key after a retry.
  const count = await db.prepare("SELECT count(*) AS n FROM plate_cache WHERE ready=1").first()
  if (count.n >= 100) {
    const victim = await db.prepare("SELECT id FROM plate_cache WHERE ready=1 ORDER BY uses,touched,id LIMIT 1").first()
    await bucket.delete(path(victim.id))
    await db.prepare("DELETE FROM plate_cache WHERE id=?").bind(victim.id).run()
  }
  await bucket.put(path(id), bytes, {httpMetadata:{contentType:"image/webp"}})
  await db.prepare("UPDATE plate_cache SET ready=1 WHERE id=?").bind(id).run()
}

export async function onRequestPost({request,env}) {
  if (!await scheduled(request, workflow, "sceneagb-plates")) return new Response(null,{status:403})
  const db=env.SCENEAGB_DB
  await db.prepare(schema).run()
  const id=new URL(request.url).searchParams.get("id")
  if (!id) {
    const rows=await db.prepare("SELECT id,asset FROM plate_cache WHERE ready=0 ORDER BY dispatched LIMIT 10").all()
    return Response.json(rows.results,{headers:{"Cache-Control":"no-store"}})
  }
  if (!/^[a-f0-9]{64}$/.test(id)) return new Response(null,{status:400})
  const bytes=await request.arrayBuffer()
  if (bytes.byteLength>1000000 || new TextDecoder().decode(bytes.slice(8,12))!=="WEBP") return new Response(null,{status:400})
  await storePlate(db,env.SCENEAGB_R2,id,bytes)
  return new Response(null,{status:204})
}
