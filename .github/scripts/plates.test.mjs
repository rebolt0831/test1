import assert from "node:assert/strict"
import {DatabaseSync} from "node:sqlite"
import {registerPlate,plateKey,schema} from "../../functions/_lib/plates.js"
import {storePlate} from "../../functions/api/nameplates.js"
const sql=new DatabaseSync(":memory:")
const db={prepare(q){let args=[];return {
  bind(...a){args=a;return this},
  run(){return {meta:sql.prepare(q).run(...args)}},
  first(){return sql.prepare(q).get(...args)}
}}}
const files=new Map()
const bucket={put(k,v){files.set(k,v)},delete(k){files.delete(k)}}
const env={SCENEAGB_DB:db,SCENEAGB_R2:bucket,BACKUP_DISPATCH_TOKEN:"mock"}
const plate=i=>({asset:"nameplates/test/"+i+"/"})
sql.exec(schema)
assert.equal(await plateKey(env,null),undefined)
assert.match(await plateKey(env,plate(0)),/^[a-f0-9]{64}$/)
let dispatched=0
global.fetch=async()=>{dispatched++;return new Response(null,{status:204})}
async function add(i){
  await registerPlate(env,plate(i),true)
  const key=await plateKey(env,plate(i))
  await storePlate(db,bucket,key,new Uint8Array())
  return "nameplates/"+key+".webp"
}
const first=await add(0)
await registerPlate(env,plate(0),true)
await registerPlate(env,plate(0),false)
assert.equal(sql.prepare("SELECT uses FROM plate_cache").get().uses,2)
assert.equal(dispatched,1)
const least=await add(1)
for(let i=2;i<100;i++){
  await add(i)
  await registerPlate(env,plate(i),true)
}
await add(100)
assert.equal(files.size,100)
assert.ok(files.has(first))
assert.ok(!files.has(least))
await add(1)
assert.ok(files.has(least))
assert.equal(files.size,100)
console.log("Public availability, reuse, LFU eviction and reactivation passed")
