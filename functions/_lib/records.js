const prefixes = ["library:v1:", "library:v2:", "community:v1", "request:", "vote:", "broken:v1:", "tracker:"]
const managed = key => prefixes.some(prefix => key.startsWith(prefix))
const timestamp = () => Math.floor(Date.now() / 1000)

export async function migrationState(db) {
  if (!db) return { phase: "unbound" }
  try {
    return await db.prepare("SELECT * FROM sceneagb_migration WHERE id=1").first() || { phase: "ready" }
  } catch (error) {
    if (/no such table: (?:main\.)?sceneagb_migration\b/.test(error.message)) return { phase: "ready" }
    throw error
  }
}

export async function migrate(env) {
  const db = env.SCENEAGB_DB
  const kv = env.SCENEAGB_KV
  if (!db || !kv) throw Error("Bindings required")
  const state = await migrationState(db)
  if (state.phase === "ready") {
    await db.batch([
      db.prepare("CREATE TABLE IF NOT EXISTS sceneagb_records (name TEXT PRIMARY KEY, value TEXT, metadata TEXT, expires INTEGER, live INTEGER NOT NULL) WITHOUT ROWID"),
      db.prepare("CREATE TABLE IF NOT EXISTS sceneagb_migration (id INTEGER PRIMARY KEY, phase TEXT, step INTEGER, cursor TEXT, checked INTEGER, started INTEGER)"),
    ])
    await db.prepare("CREATE INDEX IF NOT EXISTS sceneagb_expiry ON sceneagb_records(expires) WHERE expires IS NOT NULL").run()
    await db.prepare("INSERT OR IGNORE INTO sceneagb_migration VALUES(1,'copying',0,'',0,?)").bind(timestamp()).run()
    return migrationState(db)
  }
  if (state.phase !== "copying") return state
  // Let writes made just before the transition propagate through KV.
  if (timestamp() < state.started + 90) return state
  const prefix = prefixes[state.step]
  const page = await kv.list({ prefix, limit: 8, ...(state.cursor && {cursor: state.cursor}) })
  const statements = []
  for (const key of page.keys) {
    const value = await kv.get(key.name)
    if (value === null) {
      if (key.expiration && key.expiration <= timestamp()) continue
      throw Error("Missing source record")
    }
    const args = [key.name, value, JSON.stringify(key.metadata ?? null), key.expiration ?? null]
    // Concurrent changes and deletions always take precedence over the snapshot.
    statements.push(db.prepare("INSERT OR IGNORE INTO sceneagb_records VALUES(?,?,?,?,0)").bind(...args))
    statements.push(db.prepare("SELECT live, value IS ? AND metadata IS ? AND expires IS ? AS matched FROM sceneagb_records WHERE name=?")
      .bind(value,args[2],args[3],key.name))
  }
  if (statements.length) {
    const results = await db.batch(statements)
    for (let i=1; i<results.length; i+=2) {
      const row = results[i].results[0]
      if (!row?.live && !row?.matched) throw Error("Verification failed")
    }
  }
  const step = state.step + Number(page.list_complete)
  if (!page.list_complete && !page.cursor) throw Error("Incomplete page")
  await db.prepare("UPDATE sceneagb_migration SET step=?,cursor=?,checked=checked+?,phase=? WHERE id=1 AND step=? AND cursor=?")
    .bind(step,page.list_complete ? "" : page.cursor,statements.length/2,step===prefixes.length?"active":"copying",state.step,state.cursor).run()
  return migrationState(db)
}

// New writes go to D1 from the start of the import. Until verification completes,
// read unchanged records from KV. Never fall back to stale KV on a D1 error.
export function records(env) {
  const kv = env.SCENEAGB_KV
  const db = env.SCENEAGB_DB
  if (!db || !kv) return kv
  let status
  const originals = new Map()
  const state = () => status ??= migrationState(db)
  // A long-running tracker call can overlap the start of the import.
  async function writingToKV(name) {
    if (!managed(name)) return true
    if (status && (await status).phase === "ready") status = null
    return (await state()).phase === "ready"
  }
  const visible = row => row.value !== null && (row.expires === null || row.expires > timestamp())
  async function save(name,value,options={}) {
    const expires = options.expirationTtl ? timestamp()+options.expirationTtl : null
    const args = [name,value,JSON.stringify(options.metadata ?? null),expires]
    let sql = "INSERT INTO sceneagb_records VALUES(?,?,?,?,1) ON CONFLICT(name) DO UPDATE SET value=excluded.value,metadata=excluded.metadata,expires=excluded.expires,live=1"
    // Concurrent requests must not overwrite a newer library, board or daily slot.
    if (originals.has(name)) {
      sql += " WHERE sceneagb_records.value IS ? OR sceneagb_records.expires<=?"
      args.push(originals.get(name),timestamp())
    }
    const result = await db.prepare(sql).bind(...args).run()
    if (!result.meta.changes) throw Error("Record changed during save")
    originals.set(name,value)
  }
  return {
    async pruneExpired() {
      if ((await state()).phase === "active") {
        await db.prepare("DELETE FROM sceneagb_records WHERE expires<=?").bind(timestamp()).run()
      }
    },
    async get(name,type) {
      if (!managed(name) || (await state()).phase==="ready") return kv.get(name,type)
      const row = await db.prepare("SELECT value,expires,live FROM sceneagb_records WHERE name=?").bind(name).first()
      const value = (await state()).phase==="copying" && !row?.live
        ? await kv.get(name) : row && visible(row) ? row.value : null
      originals.set(name,value)
      return type==="json" && value!==null ? JSON.parse(value) : value
    },
    getWithMetadata: (...args) => kv.getWithMetadata(...args),
    async put(name,value,options) {
      if (await writingToKV(name)) return kv.put(name,value,options)
      await save(name,value,options)
    },
    async delete(name) {
      if (await writingToKV(name)) return kv.delete(name)
      if ((await state()).phase==="copying") return save(name,null)
      await db.prepare("DELETE FROM sceneagb_records WHERE name=?").bind(name).run()
    },
    async list({prefix,cursor}) {
      if (!managed(prefix) || (await state()).phase==="ready") return kv.list({prefix,cursor})
      const copying = (await state()).phase==="copying"
      const keys = new Map()
      if (copying) {
        let next
        do {
          const page = await kv.list({prefix,cursor:next})
          for (const key of page.keys) keys.set(key.name,key)
          next = page.list_complete ? null : page.cursor
        } while (next)
      }
      let after = cursor || prefix
      do {
        const {results} = await db.prepare("SELECT name,metadata,expires,live,value IS NOT NULL AS present FROM sceneagb_records WHERE name>? AND name<? ORDER BY name LIMIT 500")
          .bind(after,prefix+"\uffff").all()
        for (const row of results) {
          if (copying && !row.live) continue
          if (!row.present || (row.expires !== null && row.expires <= timestamp())) keys.delete(row.name)
          else keys.set(row.name,{name:row.name,metadata:JSON.parse(row.metadata)})
        }
        after = results.length===500 ? results.at(-1).name : null
      } while (copying && after)
      return {keys:[...keys.values()],list_complete:!after,cursor:after}
    },
  }
}
