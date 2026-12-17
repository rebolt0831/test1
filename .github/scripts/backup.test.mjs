import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes} from 'node:crypto'
process.env.BACKUP_KEY=randomBytes(32).toString('hex')
const {open,seal,restore,retention,selectRecords}=await import('./backup.mjs')
const data=randomBytes(25000)
const cipher=seal('one',data)
assert.deepEqual(open('one',cipher),data)
assert.throws(()=>open('two',cipher))
cipher[99]^=23
assert.throws(()=>open('one',cipher))
const days=Array.from({length:240},(_,i)=>new Date(Date.UTC(2026,0,i+1)).toISOString().replace(/[-:.]/g,'')+'.agb')
const kept=retention(days)
assert(days.slice(-14).every(n=>kept.has(n)))
assert(kept.size<=28&&kept.size>14)
const board=items=>({name:'community:v1',value:JSON.stringify(items)})
const before=[board([{type:'edit',id:1},{type:'request',id:2}])]
const saved=[board([{type:'edit',id:3},{type:'request',id:4}])]
const selected=selectRecords(before,saved,k=>k==='requests')
assert.deepEqual(JSON.parse(selected[0].value).map(r=>r.id),[4,1])
const db=new DatabaseSync(':memory:')
const writes=new Map()
global.fetch=async(url,opts)=>{
  if(url.endsWith('/query')){
    const {sql,params}=JSON.parse(opts.body)
    return Response.json({success:true,result:[{success:true,results:db.prepare(sql).all(...params)}]})
  }
  assert.equal(opts.method,'PUT')
  writes.set(url.split('/').pop(),opts.body.toString())
  return Response.json({success:true})
}
const snapshot={images:[],records:[{name:'library:v2:1',value:'{"fav":["a"]}',metadata:null,expires:null,live:1}],history:[{id:1,stamp:12,operation:'Added',pending:0}],values:[{name:'packs',data:Buffer.from('[]').toString('base64')}]}
await restore(snapshot,{fresh:true,images:[],records:[]},()=>true)
assert.equal(db.prepare('select value from sceneagb_records').get().value,snapshot.records[0].value)
assert.equal(db.prepare('select operation from pack_events').get().operation,'Added')
assert.equal(db.prepare('select phase from sceneagb_migration').get().phase,'active')
assert.equal(writes.get('packs'),'[]')
console.log('Encryption, tamper rejection, retention, selective merge and SQLite recovery passed')
