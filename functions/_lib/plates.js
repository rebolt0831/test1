const pilot = "478faf66e996858c4b0aab027773c2760e81583dc1483a11248b4201414b1a9c"
async function digest(value) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,"0")).join("")
}

export async function plateKey(env, id, plate) {
  if (!env.SCENEAGB_DB || !env.SCENEAGB_R2 || !/^nameplates\/(?:[\w-]+\/)+$/.test(plate?.asset)) return
  if (env.NAMEPLATE_MODE !== "all" && await digest(id) !== pilot) return
  return digest(plate.asset)
}

export const schema = "CREATE TABLE IF NOT EXISTS plate_cache (id TEXT PRIMARY KEY, asset TEXT UNIQUE, uses INTEGER, touched INTEGER, ready INTEGER, dispatched INTEGER)"
export async function registerPlate(env, id, plate, login) {
  const key = await plateKey(env,id,plate)
  if (!key) return
  const db = env.SCENEAGB_DB
  await db.prepare(schema).run()
  const row = await db.prepare(`INSERT INTO plate_cache VALUES(?,?,1,unixepoch(),0,0)
    ON CONFLICT(id) DO UPDATE SET uses=uses+?, touched=unixepoch() RETURNING ready`)
    .bind(key, plate.asset, login ? 1 : 0).first()
  if (row.ready || !env.BACKUP_DISPATCH_TOKEN) return
  const claim = await db.prepare("UPDATE plate_cache SET dispatched=unixepoch() WHERE id=? AND ready=0 AND dispatched<unixepoch()-600").bind(key).run()
  if (!claim.meta.changes) return
  const response = await fetch("https://api.github.com/repos/rebolt0831/test1/actions/workflows/nameplates.yml/dispatches", {
    method:"POST", headers:{"User-Agent":"sceneagb","Authorization":"Bearer "+env.BACKUP_DISPATCH_TOKEN,"Content-Type":"application/json"},
    body:JSON.stringify({ref:"main"})
  })
  if (!response.ok) throw Error("Dispatch failed")
}
