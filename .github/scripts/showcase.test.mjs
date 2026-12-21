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
const url = "https://www.instagram.com/p/DhLs9MhtDCU/"
const post = {url, caption:"scp:sceneagb", ownerUsername:"tester", timestamp:new Date(now-3*day).toISOString()}
let rows = [post, {...post,url:"https://www.instagram.com/reels/Test_123/",caption:"",mentions:["@sceneagb"]},
  {...post,url:"",shortCode:"Other_1",caption:"sceneagbother"}]
let runs=0
global.fetch=async (path, options) => {
  if(path.endsWith("users/me/limits"))return Response.json({data:{current:{monthlyUsageUsd:used},limits:{maxMonthlyUsageUsd:5},monthlyUsageCycle:{startAt:new Date(now-day),endAt:new Date(now+day)}}})
  const ig = path.includes("instagram")
  const event = ig ? "post" : "apify-default-dataset-item"
  if(options.method==="GET")return Response.json({data:{pricingInfos:[{
    startedAt:new Date(now-day),pricingModel:"PAY_PER_EVENT",
    pricingPerEvent:{actorChargeEvents:{[event]:{eventTieredPricingUsd:{FREE:{tieredEventPriceUsd:ig?0.00015:0.00025}}}}}
  }]}})
  runs++
  if(ig){
    assert.equal(JSON.parse(options.body).maxItems,3)
    assert.equal(new URL(path).searchParams.get("maxTotalChargeUsd"),"0.00045")
    return Response.json(rows)
  }
  return Response.json([{caption:"@sceneagb",videoUrl:"https://www.tiktok.com/@test/video/123456789123456789",postedAt:new Date(now-1000)}])
}
async function run(){
  store.delete("tracker:reservation")
  assert.equal(await (await check(env)).text(),"TikTok and Instagram checked")
  return JSON.parse(store.get("tracker:state")).searches
}
const results=await run()
assert.equal(results[0].added,1)
assert.deepEqual(results[1],{name:"Instagram",returned:3,matched:2,added:2})
assert.equal(JSON.parse(store.get("tracker:clip:ig-DhLs9MhtDCU")).url,url)
assert.equal((await run())[1].added,0)
rows=[{...post,timestamp:new Date(now-6*day)}, {...post,url:null,shortCode:"test_1234",caption:"@sceneagbpriv"}]
assert.equal((await run())[1].matched,1)
used=4
store.delete("tracker:reservation")
assert.match(await (await check(env)).text(),/reserve/)
assert.equal(runs,6)
console.log("Tracker simulations passed")
