// Local only. Never commit the downloaded OAuth file or the generated secrets.
import fs from 'node:fs'
import http from 'node:http'
import {randomBytes,createHash} from 'node:crypto'
import {homedir} from 'node:os'
import {join} from 'node:path'
const {client_id,client_secret}=JSON.parse(fs.readFileSync(process.argv[2])).installed
const state=randomBytes(24).toString('hex'), verifier=randomBytes(48).toString('hex')
let redirect_uri
const server=http.createServer(async(req,res)=>{
  const p=new URL(req.url,redirect_uri).searchParams
  if(p.get('state')!==state || !p.get('code'))return res.writeHead(400).end('Invalid callback')
  server.close()
  try{
    const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({
      client_id,client_secret,redirect_uri,code_verifier:verifier,code:p.get('code'),grant_type:'authorization_code'
    })})
    const {refresh_token}=await r.json()
    if(!refresh_token)throw Error()
    const file=join(homedir(),'sceneagb-secrets-'+Date.now()+'.txt')
    fs.writeFileSync(file,'DRIVE_AUTH\n'+JSON.stringify({client_id,client_secret,refresh_token})+'\nBACKUP_KEY (keep the original key if reconnecting)\n'+randomBytes(32).toString('hex'),{flag:'wx',mode:0o600})
    console.log('Private credentials written to',file)
    res.end('Connected. Return to your terminal for the private file location.')
  }catch{res.end('Connection failed. Retry the setup.')}
})
server.listen(0,'127.0.0.1',()=>{
  redirect_uri='http://127.0.0.1:'+server.address().port+'/'
  console.log('Open this link on this PC:\nhttps://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({
    client_id,redirect_uri,state,response_type:'code',access_type:'offline',prompt:'consent',
    scope:'https://www.googleapis.com/auth/drive.file',code_challenge_method:'S256',
    code_challenge:createHash('sha256').update(verifier).digest('base64url')
  }))
})
