async function digest(value) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,"0")).join("")
}

export async function plateKey(env, plate) {
  if (!env.SCENEAGB_DB || !env.SCENEAGB_R2 || !/^nameplates\/(?:[\w-]+\/)+$/.test(plate?.asset)) return
  return digest(plate.asset)
}

export const schema = "CREATE TABLE IF NOT EXISTS plate_cache (id TEXT PRIMARY KEY, asset TEXT UNIQUE, uses INTEGER, touched INTEGER, ready INTEGER, dispatched INTEGER)"
export async function registerPlate(env, plate, login) {
  const key = await plateKey(env,plate)
  if (!key) return
  const db = env.SCENEAGB_DB
  // A profile refresh can discover a new design, but only login counts as use.
  async function record() {
    if (!login) {
      const existing = await db.prepare("SELECT ready FROM plate_cache WHERE id=?").bind(key).first()
      if (existing) return existing
    }
    return db.prepare(`INSERT INTO plate_cache VALUES(?,?,?,unixepoch(),0,0)
      ON CONFLICT(id) DO UPDATE SET uses=uses+excluded.uses, touched=unixepoch() RETURNING ready`)
      .bind(key, plate.asset, login ? 1 : 0).first()
  }
  const row = await record().catch(async error => {
    if (!/no such table: plate_cache/.test(error.message)) throw error
    await db.prepare(schema).run()
    return record()
  })
  if (row.ready || !env.BACKUP_DISPATCH_TOKEN) return
  const claim = await db.prepare("UPDATE plate_cache SET dispatched=unixepoch() WHERE id=? AND ready=0 AND dispatched<unixepoch()-600").bind(key).run()
  if (!claim.meta.changes) return
  const response = await fetch("https://api.github.com/repos/rebolt0831/test1/actions/workflows/nameplates.yml/dispatches", {
    method:"POST", headers:{"User-Agent":"sceneagb","Authorization":"Bearer "+env.BACKUP_DISPATCH_TOKEN,"Content-Type":"application/json"},
    body:JSON.stringify({ref:"main"})
  })
  if (!response.ok) throw Error("Dispatch failed")
}
