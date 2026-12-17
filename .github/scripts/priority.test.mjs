import assert from "node:assert/strict"
import { signSession } from "../../functions/_lib/session.js"
import { onRequestPost } from "../../functions/api/request.js"

const tag = "1529273003861348502"
const origin = "https://example.org"
const cookie = "session=" + await signSession({id:"2", username:"tester", hasAccess:true, exp:Date.now()+60000}, "test")
for (const mode of ["regular","boost","repair","reject","denied","role"]) {
  const posts = [], patches = []
  let metadata
  const env = {
    SESSION_SECRET:"test", DISCORD_WEBHOOK_URL:origin+"/hook", DISCORD_GUILD_ID:"1",
    DISCORD_BOT_TOKEN:"test", DISCORD_EXCLUSIVE_ROLE_IDS:"123",
    SCENEAGB_KV:{get(){},put(key,value,options){metadata=options.metadata}},
  }
  global.fetch = async (url,opts={}) => {
    if (opts.method === "POST") {
      posts.push(JSON.parse(opts.body.get("payload_json")))
      if (mode === "reject" && posts.length === 1) return new Response(null,{status:400})
      return Response.json({channel_id:"5"})
    }
    if (url.includes("/members/")) return Response.json({
      roles:mode === "role" ? ["123"] : [],
      premium_since:["regular","role"].includes(mode) ? null : "2026-01-01",
    })
    if (opts.method === "PATCH") {
      patches.push(JSON.parse(opts.body))
      return mode === "denied" ? new Response(null,{status:403}) : Response.json(patches[0])
    }
    return Response.json({type:11,guild_id:"1",applied_tags:mode === "boost" ? [tag] : ["99"]})
  }
  const body = new FormData()
  body.set("title","Mock request")
  body.set("priority","true")
  const request = new Request(origin,{method:"POST",headers:{origin,cookie},body})
  const result = await (await onRequestPost({env,request})).json()
  const priority = mode !== "regular"
  assert.equal(result.sent,true)
  assert.equal(Boolean(metadata.priority),priority)
  assert.equal(Boolean(result.entry.priority),priority)
  assert.equal(result.tagged,priority && mode !== "denied")
  assert.deepEqual(posts[0].applied_tags,priority ? [tag] : undefined)
  assert.equal(posts.length,mode === "reject" ? 2 : 1)
  assert.deepEqual(patches,priority && mode !== "boost" ? [{applied_tags:["99",tag]}] : [])
}
console.log("Priority checks passed with mocked Discord, including simulated permission denial")

const stored = new Map()
const env = {
  SESSION_SECRET:"test", DISCORD_WEBHOOK_URL:origin+"/hook", DISCORD_GUILD_ID:"1",
  DISCORD_BOT_TOKEN:"test", DISCORD_EXCLUSIVE_ROLE_IDS:"123",
  SCENEAGB_KV:{get:key=>stored.get(key),put:(key,value)=>stored.set(key,value)},
}
let roles = ["123"]
global.fetch = async (url,opts={}) => {
  if (url.includes("/members/")) return Response.json({roles})
  if (opts.method === "POST") return Response.json({channel_id:"5"})
  return Response.json({type:11,guild_id:"1",applied_tags:[tag]})
}
async function submit(status) {
  const body = new FormData()
  body.set("title","Quota test")
  body.set("unlimited","true")
  const request = new Request(origin,{method:"POST",headers:{origin,cookie},body})
  const response = await onRequestPost({env,request})
  assert.equal(response.status,status)
  return response.json()
}
await submit(200)
await submit(429)
roles.push("1217571277452349480")
const first = await submit(200)
const second = await submit(200)
assert(first.tagged && second.tagged && second.entry.priority)
assert.notEqual(first.entry.id,second.entry.id)
assert.match(second.entry.id,/^daily-[0-9a-f]{64}$/)
roles = ["1217571277452349480"]
assert(!(await submit(200)).entry.priority)
roles = ["1271935491431858278"]
await submit(429)
assert.equal(stored.size,4)
console.log("Owner exemption, separate booster checks and role removal passed")
