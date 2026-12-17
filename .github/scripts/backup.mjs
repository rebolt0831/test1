import {createCipheriv,createDecipheriv,randomBytes,createHash} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
const e=process.env, enc=encodeURIComponent
const key=Buffer.from(e.BACKUP_KEY||'','hex')
const hash=b=>createHash('sha256').update(b).digest('hex')
const statusKey='backup-status:v1'
const types=['main','exclusive','categories','pages','libraries','requests','showcase','history','images','other']
const catalogue={'packs':'main','exclusive-packs':'exclusive','categories':'categories','exclusive-categories':'categories','site-content:v1':'pages'}
const kind=k=>catalogue[k]||(/^(cover|preview):/.test(k)?'showcase':/^library:/.test(k)?'libraries':/^(request|vote):/.test(k)?'requests':'other')
const stamp=()=>new Date().toISOString().replace(/[-:.]/g,'')
export function seal(name,data){
  const iv=randomBytes(12), c=createCipheriv('aes-256-gcm',key,iv)
  c.setAAD(Buffer.from(name))
  return Buffer.concat([iv,c.update(data),c.final(),c.getAuthTag()])
}
export function open(name,b){
  const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12))
  d.setAAD(Buffer.from(name));d.setAuthTag(b.subarray(-16))
  return Buffer.concat([d.update(b.subarray(12,-16)),d.final()])
}
export function retention(names){
  const keep=new Set(),days=new Set(),weeks=new Set(),months=new Set()
  for(const name of [...names].sort().reverse()){
    const day=name.slice(0,8),month=day.slice(0,6)
    const week=Math.floor((Date.UTC(+day.slice(0,4),+day.slice(4,6)-1,+day.slice(6))/86400000+3)/7)
    for(const [set,id,n] of [[days,day,14],[weeks,week,8],[months,month,6]]){
      if(set.size<n&&!set.has(id)){set.add(id);keep.add(name)}
    }
    if(keep.size<14)keep.add(name)
  }
  return keep
}
async function http(url,options={}){
  const r=await fetch(url,{signal:AbortSignal.timeout(90000),...options})
  if(!r.ok)throw Error('HTTP '+r.status+' from '+new URL(url).hostname)
  return r
}
const cfBase='https://api.cloudflare.com/client/v4/accounts/'+e.CF_ACCOUNT+'/'
const cf=(path,opts={})=>http(cfBase+path,{...opts,headers:{Authorization:'Bearer '+e.CF_TOKEN,...opts.headers}})
const kv='storage/kv/namespaces/'+e.KV_ID+'/'
async function put(k,data,meta,expiration){
  let body=data
  if(meta!=null){
    body=new FormData()
    body.set('metadata',JSON.stringify(meta))
    body.set('value',new Blob([data]),'value')
  }
  await cf(kv+'values/'+enc(k)+(expiration?'?expiration='+expiration:''),{method:'PUT',body,headers:meta==null?{'Content-Type':'application/octet-stream'}:{}})
}
async function sql(query,params=[]){
  const r=await (await cf('d1/database/'+e.D1_ID+'/query',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sql:query,params})})).json()
  if(!r.success||!r.result[0]?.success)throw Error('Database query failed')
  return r.result[0].results
}
let token,folder,s3,aws
const drive=(path,opts={},upload=false)=>http('https://www.googleapis.com/'+(upload?'upload/':'')+'drive/v3/files'+path,
  {...opts,headers:{Authorization:'Bearer '+token,...opts.headers}})
async function files(q){
  const items=[]
  let pageToken=''
  do{
    const p=new URLSearchParams({q:q+' and trashed=false',fields:'nextPageToken,files(id,name,size,md5Checksum)',pageSize:1000})
    if(pageToken)p.set('pageToken',pageToken)
    const r=await (await drive('?'+p)).json()
    items.push(...r.files);pageToken=r.nextPageToken
  }while(pageToken)
  return items
}
const index=new Map()
async function connect(){
  if(key.length!==32)throw Error('Invalid key')
  const auth=JSON.parse(e.DRIVE_AUTH)
  token=(await (await http('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({...auth,grant_type:'refresh_token'})})).json()).access_token
  const name='sceneagb Backups'
  const matches=await files("name='"+name+"' and mimeType='application/vnd.google-apps.folder'")
  if(matches.length>1)throw Error('Duplicate folders')
  folder=matches[0]?.id
  if(!folder){
    if(e.SNAPSHOT)throw Error('Missing recovery folder')
    folder=(await (await drive('',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,mimeType:'application/vnd.google-apps.folder'})})).json()).id
  }
  for(const file of await files("'"+folder+"' in parents")){
    if(index.has(file.name))throw Error('Duplicate files')
    index.set(file.name,file)
  }
  aws=await import('@aws-sdk/client-s3')
  s3=new aws.S3Client({endpoint:'https://'+e.CF_ACCOUNT+'.r2.cloudflarestorage.com',region:'auto',forcePathStyle:true,
    credentials:{accessKeyId:e.R2_ACCESS,secretAccessKey:e.R2_SECRET}})
}
async function upload(name,bytes){
  const b=seal(name,bytes),sep=randomBytes(20).toString('hex')
  const body=Buffer.concat([Buffer.from('--'+sep+'\r\nContent-Type: application/json\r\n\r\n'+JSON.stringify({name,parents:[folder]})+'\r\n--'+sep+'\r\nContent-Type: application/octet-stream\r\n\r\n'),b,Buffer.from('\r\n--'+sep+'--')])
  const file=await (await drive('?uploadType=multipart&fields=id,name,size,md5Checksum',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+sep},body},true)).json()
  if(file.md5Checksum!==createHash('md5').update(b).digest('hex'))throw Error('Upload mismatch')
  index.set(name,file)
}
async function download(name){
  const f=index.get(name)
  if(!f)throw Error('Missing backup file')
  return open(name,Buffer.from(await (await drive('/'+f.id+'?alt=media')).arrayBuffer()))
}
const read=async name=>JSON.parse(gunzipSync(await download(name)))
const snapshots=()=>[...index.keys()].filter(n=>/^\d{8}T\d{9}Z\.agb$/.test(n)).sort().reverse()
const Bucket=e.R2_BUCKET
async function rows(table,order){
  const out=[]
  while(true){
    const page=await sql('SELECT * FROM '+table+' ORDER BY '+order+' LIMIT 250 OFFSET '+out.length)
    out.push(...page)
    if(page.length<250)return out
  }
}
async function capture(){
  let name=stamp()+'.agb'
  const values=[],images=[]
  const tables=(await sql("SELECT name FROM sqlite_master WHERE type='table'")).map(r=>r.name)
  const fresh=!tables.includes('sceneagb_migration')
  if(fresh&&!(e.SNAPSHOT&&e.SECTIONS==='all'&&e.CONFIRM==='RECOVER EMPTY'))throw Error('Missing database')
  if(!fresh && (await sql('SELECT phase FROM sceneagb_migration'))[0]?.phase!=='active')throw Error('Database not active')
  const records=fresh?[]:await rows('sceneagb_records','name')
  const history=tables.includes('pack_events')?await rows('pack_events','id'):[]
  let cursor=''
  do{
    const page=await (await cf(kv+'keys?limit=1000&cursor='+enc(cursor))).json()
    for(const item of page.result){
      if(item.name===statusKey||/^(library:|community:|request:|vote:|broken:|tracker:|missing:)/.test(item.name))continue
      const data=Buffer.from(await (await cf(kv+'values/'+enc(item.name))).arrayBuffer())
      values.push({...item,data:data.toString('base64')})
    }
    cursor=page.result_info?.cursor
  }while(cursor)
  if(!e.SNAPSHOT&&Object.keys(catalogue).filter(k=>k!=='site-content:v1').some(k=>!values.some(v=>v.name===k)))throw Error('Missing catalogue')
  for await(const page of aws.paginateListObjectsV2({client:s3},{Bucket})){
    for(const {Key,ETag,Size} of page.Contents||[]){
      const file=hash(JSON.stringify([Key,ETag,Size]))+'.img'
      if(!index.has(file)){
        const obj=await s3.send(new aws.GetObjectCommand({Bucket,Key,IfMatch:ETag}))
        const bytes=Buffer.from(await obj.Body.transformToByteArray())
        if(bytes.length!==Size)throw Error('Image size mismatch')
        await upload(file,bytes)
      }
      images.push({Key,file,Size})
    }
  }
  if(fresh)name='empty-'+name
  const data={name,fresh,records,history,values,images}
  await upload(name,gzipSync(JSON.stringify(data)))
  if((await read(name)).name!==name)throw Error('Verification failed')
  return data
}
export function selectRecords(current,saved,has){
  const chosen=new Map(current.map(r=>[r.name,r]))
  for(const r of saved){
    if(r.name==='community:v1'){
      if(!has('requests')&&!has('showcase'))continue
      const matches=i=>has(i.type==='edit'?'showcase':'requests')
      const old=JSON.parse(chosen.get(r.name)?.value||'[]')
      chosen.set(r.name,{...r,value:JSON.stringify([...JSON.parse(r.value||'[]').filter(matches),...old.filter(i=>!matches(i))])})
    }else if(has(kind(r.name)))chosen.set(r.name,r)
  }
  return [...chosen.values()]
}
async function insert(table,columns,items){
  // Stage large data in small statements, then apply in a single SQL statement.
  const temp='restore_'+table
  await sql('DROP TABLE IF EXISTS '+temp)
  await sql('CREATE TABLE '+temp+' AS SELECT * FROM '+table+' WHERE 0')
  const fields=columns.split(',').map(c=>"json_extract(value,'$."+c+"')").join(',')
  for(let i=0;i<items.length;i+=20)
    await sql('INSERT INTO '+temp+' SELECT '+fields+' FROM json_each(?)',[JSON.stringify(items.slice(i,i+20))])
  await sql('INSERT OR REPLACE INTO '+table+' SELECT * FROM '+temp)
  await sql('DROP TABLE '+temp)
}
export async function restore(saved,current,has){
  if(saved.fresh)throw Error('Not a complete recovery point')
  const cache=new Map()
  if(has('images'))for(const image of saved.images){
    if(current.images.some(i=>i.file===image.file))continue
    const data=await download(image.file)
    if(data.length!==image.Size)throw Error('Image size mismatch')
    cache.set(image.file,data)
  }
  if(current.fresh){
    await sql('CREATE TABLE IF NOT EXISTS sceneagb_records(name TEXT PRIMARY KEY,value TEXT,metadata TEXT,expires INTEGER,live INTEGER NOT NULL) WITHOUT ROWID')
    await sql('CREATE INDEX IF NOT EXISTS sceneagb_expiry ON sceneagb_records(expires) WHERE expires IS NOT NULL')
    await sql('CREATE TABLE IF NOT EXISTS sceneagb_migration(id INTEGER PRIMARY KEY,phase TEXT,step INTEGER,cursor TEXT,checked INTEGER,started INTEGER)')
  }
  for(const {Key,file} of saved.images){
    if(cache.has(file))await s3.send(new aws.PutObjectCommand({Bucket,Key,Body:cache.get(file),ContentType:({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif'})[Key.split('.').pop().toLowerCase()]||'application/octet-stream'}))
  }
  if(['libraries','requests','showcase','other'].some(has)){
    const result=selectRecords(current.records,saved.records,has)
    const changed=result.filter(r=>!current.records.includes(r))
    await insert('sceneagb_records','name,value,metadata,expires,live',changed)
  }
  if(has('history')&&saved.history.length){
    await sql('CREATE TABLE IF NOT EXISTS pack_events(id INTEGER PRIMARY KEY,stamp INTEGER,actor TEXT,operation TEXT,details TEXT,snapshot TEXT,batch TEXT,pending INTEGER DEFAULT 1)')
    await insert('pack_events','id,stamp,actor,operation,details,snapshot,batch,pending',saved.history)
  }
  for(const item of saved.values){
    if(item.name==='site-version'||!has(kind(item.name))||item.expiration<=Date.now()/1000+65)continue
    await put(item.name,Buffer.from(item.data,'base64'),item.metadata,item.expiration)
  }
  if(current.fresh)await sql("INSERT OR REPLACE INTO sceneagb_migration VALUES(1,'active',7,'',0,?)",[Math.floor(Date.now()/1000)])
  if(['main','exclusive','categories'].some(has))await put('site-version',String(Date.now()))
}
async function prune(){
  const keep=retention(snapshots()),used=new Set()
  for(const name of keep){
    const data=await read(name)
    for(const im of data.images){
      if(!index.has(im.file))throw Error('Missing image')
      used.add(im.file)
    }
  }
  for(const name of snapshots().filter(n=>!keep.has(n))){
    await drive('/'+index.get(name).id,{method:'DELETE'});index.delete(name)
  }
  for(const [name,f] of index){
    if(/^[a-f0-9]{64}\.img$/.test(name)&&!used.has(name)){
      await drive('/'+f.id,{method:'DELETE'});index.delete(name)
    }
  }
}
async function main(){
  await connect()
  const restoreName=e.SNAPSHOT
  const sections=(e.SECTIONS||'all').split(',')
  if(restoreName&&(!snapshots().includes(restoreName)||!['RESTORE','RECOVER EMPTY'].includes(e.CONFIRM)||sections.some(s=>!types.includes(s)&&s!=='all')))throw Error('Invalid recovery selection')
  if(!e.CF_ACCOUNT||!e.CF_TOKEN||!e.D1_ID||!e.KV_ID||!Bucket||!e.R2_ACCESS||!e.R2_SECRET)throw Error('Missing configuration')
  const latest=snapshots()[0]
  if(latest)await read(latest)
  const saved=restoreName?await read(restoreName):null
  const current=await capture()
  if(saved)await restore(saved,current,k=>sections.includes('all')||sections.includes(k))
  else await prune()
  await put(statusKey,JSON.stringify({at:Date.now(),restored:restoreName||null,files:snapshots().filter(n=>!current.fresh||n!==current.name),
    bytes:[...index.values()].reduce((n,f)=>n+Number(f.size),0),images:current.images.length}))
  console.log(saved?'Recovery complete':'Encrypted backup verified')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  main().catch(async error=>{
    console.error('Backup job failed',/^HTTP \d+ from [a-z.]+$/.test(error.message)?error.message:error.name)
    process.exitCode=1
  })
}
