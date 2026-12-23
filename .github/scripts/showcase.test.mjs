import assert from "node:assert/strict"
import { check } from "../../functions/api/showcase-check.js"
const now = Date.now()
const day = 86400000
const store = new Map([["tracker:state", JSON.stringify({start:now-5*day})]])
const env = { APIFY_TOKEN:"test", SCENEAGB_KV:{
  get(k, type) { return type && store.has(k) ? JSON.parse(store.get(k)) : store.get(k) },
  put(k, value) { store.set(k,value) },
}}
let used = 0
let runs=0
global.fetch=async (path, options) => {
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
assert.equal((await run())[0].added,0)
used=4
store.delete("tracker:reservation")
assert.match(await (await check(env)).text(),/reserve/)
assert.equal(runs,2)
console.log("Tracker simulations passed")
