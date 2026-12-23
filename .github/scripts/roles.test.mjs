import {createHmac} from "node:crypto"
import {verifySession} from "../../functions/_lib/session.js"
import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {signSession,teamRole} from '../../functions/_lib/session.js'
import {onRequestPost as save} from '../../functions/api/admin/save.js'
import {onRequest as history} from '../../functions/api/admin/history.js'
import {onRequest as site} from '../../functions/api/site.js'
import {onRequestGet as check} from '../../functions/api/admin/check.js'
import {onRequestGet as login} from '../../functions/auth/callback.js'
import {onRequestGet as staff} from '../../functions/api/admin/catalogue.js'
import {onRequestGet as main} from '../../functions/api/packs.js'
import {onRequestGet as exclusive} from '../../functions/api/exclusive-packs.js'
new Function(fs.readFileSync('admin/index.html','utf8').split('<script>')[1].split('</script>')[0])
const sql=new DatabaseSync(':memory:')
const db={prepare(q){let a=[];return {bind(...args){a=args;return this},run(){return sql.prepare(q).run(...a)},first(){return sql.prepare(q).get(...a)},all(){return {results:sql.prepare(q).all(...a)}}}},batch(ss){return ss.map(s=>s.run())}}
const kv=new Map([['site-version','1'],['packs','[]'],['categories','[]'],['exclusive-packs','[]'],['exclusive-categories','[]']])
const env={SCENEAGB_DB:db,SCENEAGB_KV:{get(k,t){return t?JSON.parse(kv.get(k)):kv.get(k)},put(k,v){kv.set(k,v)}},SESSION_SECRET:'mock',DISCORD_GUILD_ID:'1',DISCORD_BOT_TOKEN:'mock',DISCORD_ADMIN_ROLE_IDS:'old'}
const legacy=Buffer.from(JSON.stringify({id:"1",exp:Date.now()+60000,role:"owner"})).toString("base64")
const signature=createHmac("sha256","mock").update(legacy).digest("base64")
assert.equal(await verifySession(legacy+"."+signature,"mock"),null)
let roles=[]
global.fetch=async()=>Response.json({roles})
// Run from the repository root with Node 22.13+ using an in-memory SQLite database.
const cookie='session='+await signSession({username:'tester',id:'1',exp:Date.now()+100000,isAdmin:true},'mock')
async function run(fn,data,status=200,path=''){
const origin='https://example.org'
const request=new Request(origin+'/'+path,{headers:{origin,cookie},method:data?'POST':'GET',body:data?JSON.stringify(data):undefined})
const r=await fn({request,env}); const v=await r.json()
assert.equal(r.status,status,JSON.stringify(v));return v}
const owner='1217571277452349480',admin='1271935491431858278',creator='1267678045968269323'
const previousFetch=global.fetch
const realNow=Date.now
const start=Date.now()
const day=86400000
try {
  for(const [ids,days] of [[[],90],[['booster'],90],[[creator],30],[[admin],30],[[owner],30],[[creator,'booster'],30],[[owner,admin,'booster'],30],[null,30]]){
    Date.now=()=>start
    global.fetch=async url=>url.endsWith('/token') ? Response.json({access_token:'test'}) :
      url.endsWith('/@me') ? Response.json({id:'1',username:'test'}) :
      ids ? Response.json({roles:ids}) : new Response(null,{status:503})
    const response=await login({request:new Request('https://example.org/auth/callback?code=test'),
      env:{...env,DISCORD_EXCLUSIVE_ROLE_IDS:'booster'}})
    const cookie=response.headers.get('set-cookie')
    assert.ok(cookie.endsWith('Max-Age='+days*86400))
    const token=cookie.slice('session='.length,cookie.indexOf(';'))
    const session=await verifySession(token,env.SESSION_SECRET)
    assert.equal(session.exp,start+days*day)
    Date.now=()=>start+31*day
    assert.equal(teamRole([owner],session),null)
    assert.equal(Boolean(await verifySession(token,env.SESSION_SECRET)),days===90)
    Date.now=()=>start+91*day
    assert.equal(await verifySession(token,env.SESSION_SECRET),null)
  }
} finally {
  Date.now=realNow
  global.fetch=previousFetch
}
roles=['old'];await run(check,null,403)
roles=[creator,owner,admin];assert.equal((await run(check)).role,'owner')
const pack={id:'p',title:'first',img:'example',link:'https://mega.nz/old'}
let form={baseVersion:1,packs:[pack],exclusivePacks:[{...pack,id:'e'}],categories:[],exclusiveCategories:[]}
roles=[creator];await run(save,form);form.baseVersion++
await run(save,{...form,packs:[]},403)
await run(save,{...form,repair:{}},403)
await run(save,{...form,edit:{}},403)
await run(save,{...form,packs:[{...pack,title:'edit'}]},403)
await run(history,null,403)
roles=[admin];await run(save,{...form,categories:[{name:'Bad'}]},403)
await run(site,{},403);await run(history,null,403)
await run(save,{baseVersion:2,repair:{id:'p',link:'https://mega.nz/new'}})
await run(save,{...form,baseVersion:3,packs:[],exclusivePacks:[]})
roles=[owner];let items=(await run(history,null,200,'?bin')).items;assert.equal(items.length,2)
const log=(await run(history)).items;assert.equal(log.find(e=>e.operation==='Edited').previousLink,pack.link)
await run(history,{id:items.find(x=>x.key==='packs').id,action:'restore',version:4})
assert.equal(JSON.parse(kv.get('packs'))[0].link,'https://mega.nz/new')
await run(history,{id:items.find(x=>x.key==='exclusive-packs').id,action:'purge'})
assert.equal((await run(history,null,200,'?bin')).items.length,0)
await run(save,{...form,baseVersion:5,packs:[],exclusivePacks:[],categories:[{name:'new'}]})
sql.exec('UPDATE pack_events SET stamp=0')
assert.equal((await run(history,null,200,'?bin')).items.length,0)
roles=[admin]
const edit={id:'p',title:'first',link:pack.link,res:'4K',size:'1 GB',tags:'tour',fps:'30',duration:'1:00',videos:'1',format:'mp4',year:'2026',video:'https://example.org/test.mp4',hidden:['fps','updated'],updated:0}
await run(save,{...form,baseVersion:6,categories:[{name:'new'}]})
const modify=async changes=>(await run(save,{baseVersion:Number(kv.get('site-version')),edit:{...edit,...changes}})).pack
assert.equal((await modify({})).highlightedAt,undefined)
const highlighted=await modify({highlight:true})
assert.ok(highlighted.highlightedAt)
assert.deepEqual(highlighted.hidden,['fps','updated'])
assert.equal(highlighted.video,"")
assert.equal(highlighted.fps,'30')
assert.equal(highlighted.updated,0)
await new Promise(resolve=>setTimeout(resolve,5))
assert.equal((await modify({highlight:true,title:'correction'})).highlightedAt,highlighted.highlightedAt)
const storedPack=()=>JSON.parse(kv.get('packs'))[0]
assert.equal(storedPack().highlightedAt,highlighted.highlightedAt)
assert.equal((await modify({highlight:false,title:'correction'})).highlightedAt,undefined)
assert.equal(storedPack().highlightedAt,undefined)
const bulk=async p=>run(save,{...form,baseVersion:Number(kv.get('site-version')),categories:[{name:'new'}],packs:[p]})
await bulk({...storedPack(),highlightedAt:highlighted.highlightedAt})
assert.equal(storedPack().highlightedAt,highlighted.highlightedAt)
const cleared=storedPack()
delete cleared.highlightedAt
await bulk(cleared)
assert.equal(storedPack().highlightedAt,undefined)
const category=JSON.parse(kv.get('categories'))[0]
const hiddenForm={...form,fullCatalogue:true,baseVersion:Number(kv.get('site-version')),
  categories:[{...category,unlisted:true}],
  packs:[{...pack,category:'new'},{...pack,id:'secondary',also:['new']},{...pack,id:'visible'}],
  exclusivePacks:[{...pack,id:'e',unlisted:true}]}
await run(save,{...hiddenForm,categories:[{...category,unlisted:true,name:'rename'}]},403)
await run(save,hiddenForm)
hiddenForm.baseVersion++
assert.deepEqual((await run(main)).packs.map(p=>p.id),['visible'])
assert.deepEqual((await run(main)).categories,[])
assert.deepEqual((await run(exclusive)).packs,[])
assert.equal((await run(staff)).packs.length,3)
assert.equal((await run(staff,null,200,'?exclusive')).packs[0].unlisted,true)
await run(save,{...hiddenForm,fullCatalogue:false,packs:[]},400)
roles=[creator]
await run(save,{...hiddenForm,categories:[category]},403)
await run(save,{...hiddenForm,packs:[...hiddenForm.packs,{...pack,id:'draft',unlisted:true}]},403)
await run(save,{...hiddenForm,exclusivePacks:form.exclusivePacks},403)
roles=[owner]
await run(save,{...hiddenForm,categories:[category],exclusivePacks:form.exclusivePacks})
assert.equal((await run(main)).packs.length,3)
assert.equal((await run(exclusive)).packs.length,1)
const shared={...pack,category:'Film',also:['Interviews','Tour']}
const mixed=[shared,{...shared,id:'second',category:'Interviews',also:['Film']},
  {...shared,id:'solo',also:[]},{...shared,id:'manual',unlisted:true}]
const cats=[{name:'Film',unlisted:true},{name:'Interviews'},{name:'Tour',unlisted:true}]
await run(save,{fullCatalogue:true,baseVersion:Number(kv.get('site-version')),
  packs:mixed,exclusivePacks:mixed,categories:cats,exclusiveCategories:cats})
for(const endpoint of [main,exclusive]){
  const publicData=await run(endpoint)
  assert.deepEqual(publicData.categories.map(c=>c.name),['Interviews'])
  assert.deepEqual(publicData.packs.map(p=>[p.id,p.category,p.also]),
    [['p','Interviews',[]],['second','Interviews',[]]])
}
assert.equal((await run(staff)).packs[0].category,'Film')
assert.deepEqual((await run(staff)).packs[0].also,['Interviews','Tour'])
roles=[]
await run(staff,null,403)
await run(check,null,403)
await run(history,null,403)
await run(save,form,403)
console.log('All role, catalogue, audit, restore, purge and expiry checks passed')
