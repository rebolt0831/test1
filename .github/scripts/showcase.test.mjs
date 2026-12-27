import assert from "node:assert/strict"
import { check } from "../../functions/api/showcase-check.js"
import { onRequest } from "../../functions/api/community.js"
import { signSession } from "../../functions/_lib/session.js"
const now = Date.now()
const day = 86400000
const store = new Map([["tracker:state", JSON.stringify({start:now-5*day})]])
const env = { APIFY_TOKEN:"test", SCENEAGB_KV:{
  get(k, type) { return type && store.has(k) ? JSON.parse(store.get(k)) : store.get(k) },
  put(k, value) { store.set(k,value) },
  delete(k) { store.delete(k) },
}}
const old = Array.from({length:24}, (_,i)=>({id:String(i),type:"edit",url:"https://www.tiktok.com/@old/video/"+(100000000000000+i)}))
store.set("community:v1",JSON.stringify([{type:"soon",title:"Keep"},...old]))
let used = 0
let runs=0
global.fetch=async (path, options) => {
  if(path.includes("discord.com/")) return Response.json({roles:["1271935491431858278"]})
  if(path.endsWith("users/me/limits"))return Response.json({data:{current:{monthlyUsageUsd:used},limits:{maxMonthlyUsageUsd:5},monthlyUsageCycle:{startAt:new Date(now-day),endAt:new Date(now+day)}}})
  assert.ok(path.includes("deepmine~tiktok-video-search"))
  const event = "apify-default-dataset-item"
  if(options.method==="GET")return Response.json({data:{pricingInfos:[{
    startedAt:new Date(now-day),pricingModel:"PAY_PER_EVENT",
    pricingPerEvent:{actorChargeEvents:{[event]:{eventTieredPricingUsd:{FREE:{tieredEventPriceUsd:0.00025}}}}}
  }]}})
  runs++
  assert.equal(new URL(path).searchParams.get("maxTotalChargeUsd"),"0.00175")
  return Response.json([{caption:"@sceneagb",videoUrl:"https://www.tiktok.com/@test/video/123456789123456789",postedAt:new Date(now-1000)}])
}
async function run(){
  store.delete("tracker:reservation")
  assert.equal(await (await check(env)).text(),"TikTok checked")
  return JSON.parse(store.get("tracker:state")).searches
}
const results=await run()
assert.equal(results[0].added,1)
assert.equal(results.length,1)
assert.equal(results[0].name,"TikTok")
const board = () => JSON.parse(store.get("community:v1"))
const entry = board()[0]
assert.equal(entry.credit,"@test")
assert.equal(entry.type,"edit")
assert.equal(entry.caption,undefined)
assert.equal(board().length,25)
assert.equal(board()[1].title,"Keep")
assert.equal(board().at(-1).id,"22")
Object.assign(env,{SESSION_SECRET:"mock",DISCORD_GUILD_ID:"1",DISCORD_BOT_TOKEN:"mock"})
const cookie="session="+await signSession({username:"tester",id:"1",exp:Date.now()+60000,isAdmin:true},"mock")
async function moderate(action) {
  const origin="https://example.org"
  const request=new Request(origin+"/api/community",{method:"POST",headers:{origin,cookie},
    body:JSON.stringify({...entry,action,credit:"@corrected"})})
  assert.equal((await onRequest({request,env})).status,200)
}
await moderate("update")
assert.equal(board()[0].credit,"@corrected")
await moderate("remove")
assert.equal((await run())[0].added,0)
assert.equal(board().length,24)
assert.ok(!board().some(item=>item.url===entry.url))
used=4
store.delete("tracker:reservation")
assert.match(await (await check(env)).text(),/reserve/)
assert.equal(runs,2)
console.log("Tracker simulations passed")
