// Stage recoverable copies before updating KV. KV and D1 cannot commit atomically.
export const lifetime = 30 * 86400000
export async function prepareJournal(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS pack_events (
      id INTEGER PRIMARY KEY, stamp INTEGER, actor TEXT, operation TEXT,
      details TEXT, snapshot TEXT, batch TEXT, pending INTEGER DEFAULT 1)`),
    db.prepare("CREATE TABLE IF NOT EXISTS catalogue_guard (id INTEGER PRIMARY KEY, version INTEGER, until_ms INTEGER)"),
    db.prepare("CREATE INDEX IF NOT EXISTS bin_expiry ON pack_events(stamp) WHERE snapshot IS NOT NULL"),
    db.prepare("CREATE INDEX IF NOT EXISTS event_batch ON pack_events(batch)"),
    db.prepare("UPDATE pack_events SET snapshot=NULL WHERE snapshot IS NOT NULL AND stamp <= ?").bind(Date.now()-lifetime)
  ])
}

export function changes(key, before, after) {
  const old = new Map(before.map(p=>[p.id,p]))
  const next = new Map(after.map(p=>[p.id,p]))
  const events = []
  const add = (operation,p,extra={}) => events.push({operation,key,id:p.id,
    title:p.title || p.name || p.img,...extra})
  before.forEach((p,index)=>{
    if (!next.has(p.id)) add("Deleted",p,key.endsWith("packs") ? {snapshot:{pack:p,index}} : {})
  })
  for(const p of after) {
    const previous=old.get(p.id)
    if(!previous) add("Added",p)
    else {
      const fields=Object.keys({...previous,...p}).filter(k=>JSON.stringify(previous[k])!==JSON.stringify(p[k]))
      if(fields.length) add("Edited",p,{fields,previousTitle:previous.title || previous.name,previousLink:previous.link,link:p.link})
    }
  }
  const a=before.filter(p=>next.has(p.id)), b=after.filter(p=>old.has(p.id))
  b.forEach((p,i)=>{if(a[i]?.id!==p.id)add("Reordered",p)})
  return events
}

export async function commit(env,user,version,writes,events,restoreId=null) {
  const db=env.SCENEAGB_DB
  await prepareJournal(db)
  const batch=crypto.randomUUID()
  const actor=user.username+" ("+user.id+")"
  const stamp=Date.now()
  const statements=[]
  // Bound parameter size for bulk catalogue operations.
  let chunk=[], size=0
  function flush(){
    statements.push(db.prepare(`INSERT INTO pack_events(stamp,actor,operation,details,snapshot,batch)
      SELECT ?,?,json_extract(value,'$.operation'),json_remove(value,'$.snapshot'),
      json_extract(value,'$.snapshot'),? FROM json_each(?)`).bind(stamp,actor,batch,JSON.stringify(chunk)))
    chunk=[];size=0
  }
  for(const event of events){
    const n=new TextEncoder().encode(JSON.stringify(event)).length
    if(size+n>75000 && chunk.length)flush()
    chunk.push(event);size+=n+1
  }
  if(chunk.length)flush()
  if(!statements.length)return version
  // Serialize competing saves across Cloudflare locations, including restores.
  const guard=await db.prepare(`INSERT INTO catalogue_guard VALUES(1,?,?)
    ON CONFLICT(id) DO UPDATE SET version=excluded.version,until_ms=excluded.until_ms
    WHERE catalogue_guard.version<=? AND catalogue_guard.until_ms<? RETURNING version`)
    .bind(version,stamp+60000,version,stamp).first()
  if(!guard)throw new Error("Catalogue busy")
  await db.batch(statements)
  for(const [key,items] of writes)await env.SCENEAGB_KV.put(key,JSON.stringify(items))
  await env.SCENEAGB_KV.put("site-version",String(version+1))
  const finish=[db.prepare("UPDATE pack_events SET pending=0 WHERE batch=?").bind(batch)]
  if(restoreId)finish.push(db.prepare("UPDATE pack_events SET snapshot=NULL WHERE id=?").bind(restoreId))
  finish.push(db.prepare("UPDATE catalogue_guard SET version=?,until_ms=0 WHERE id=1").bind(version+1))
  await db.batch(finish)
  return version+1
}
