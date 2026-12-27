import {createServer} from 'node:http'
import {createHmac,timingSafeEqual,randomBytes} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {cloud,transact} from './db.mjs'
import {id,env} from './engine.mjs'
import * as engine from './engine.mjs'
const port=Number(env.PORT||7870)
const origin=cloud?env.MASKMAN_ORIGIN:'http://127.0.0.1:'+port
if(cloud&&(!env.SUPABASE_URL||!env.SUPABASE_PUBLISHABLE_KEY||!env.MASKMAN_OWNER_ID||!origin?.startsWith('https://')))throw Error('Set a dedicated Supabase project, owner ID and HTTPS origin')
if(!cloud&&(env.VERCEL||env.NODE_ENV==='production'))throw Error('Configure PostgreSQL before deploying')
const {requireThat:check}=engine
const limits=new Map()
function limit(k,max){
 const now=Date.now()
 let slot=limits.get(k)
 if(!slot||slot.reset<now){slot={count:0,reset:now+60000};limits.set(k,slot)}
 return ++slot.count<=max
}
setInterval(()=>{for(const [key,item] of limits)if(item.reset<Date.now())limits.delete(key)},60000).unref()
const secret=randomBytes(32).toString('hex')
const client=cloud?(await import('@supabase/supabase-js')).createClient(env.SUPABASE_URL,env.SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}}):null
const assets=new Set(['index.html','shop.css','shop.js','maskmannn.png','prices.json','feeds.js','ai.js','links.js','markets.js','marketplace.js','fonts/InterVariable.woff2','fonts/GeistMono-latin.woff2'])
const localFiles={'/manage':'panel.html','/panel.css':'panel.css','/app.js':'dist/app.js'}
const types={html:'text/html',css:'text/css',js:'text/javascript',png:'image/png',json:'application/json',woff2:'font/woff2'}
async function handle(req,res){
 const send=(code,body)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(body??{}))}
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('X-Frame-Options','DENY')
 res.setHeader('Referrer-Policy','no-referrer')
 if(req.headers.host!==new URL(origin).host)return send(403,{error:'Wrong host'})
 const url=new URL(req.url,origin),path=url.pathname
 const ip=req.socket.remoteAddress
 if(!limit(ip,300))return send(429,{error:'Wait one minute'})
 if(req.method==='GET'){
  const file=path==='/'?'index.html':path.slice(1)
  const admin=Object.hasOwn(localFiles,path)
  if(admin||assets.has(file)){
   const src=admin?localFiles[path]:'../'+file
   if(admin)res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'")
   if(!cloud&&path==='/manage')res.setHeader('Set-Cookie','mm_local='+secret+'; Path=/control; HttpOnly; SameSite=Strict')
   let bytes=await readFile(new URL(src,import.meta.url))
   if(file==='index.html')bytes=Buffer.from(bytes.toString().replace('<body>','<body data-partner>'))
   res.writeHead(200,{'Content-Type':types[src.split('.').pop()]+'; charset=utf-8'});res.end(bytes);return
  }
  if(path==='/offers.json')return send(200,await transact(engine.offers))
  if(path==='/config')return send(200,{cloud})
  if(path==='/control/dashboard'&&await owner(req)){
   const page=Math.min(100000,Math.max(0,Number.parseInt(url.searchParams.get('page'))||0))
   return send(200,await engine.dashboard(page,(url.searchParams.get('find')||'').slice(0,2048)))
  }
  return send(404,{error:'Unavailable'})
 }
 if(req.method!=='POST')return send(405,{})
 if(path!=='/callbacks'&&req.headers.origin!==origin)return send(403,{error:'Invalid origin'})
 const buffers=[];let length=0
 for await(const chunk of req){length+=chunk.length;if(length>1500000)return send(413,{});buffers.push(chunk)}
 const raw=Buffer.concat(buffers)
 if(path==='/callbacks'){
  const time=req.headers['x-mm-timestamp'],sign=req.headers['x-mm-signature']||''
  if(!env.MASKMAN_HOOK_SECRET||env.MASKMAN_HOOK_SECRET.length<32||!/^\d{10}$/.test(time)||Math.abs(Date.now()/1000-Number(time))>300||!/^[0-9a-f]{64}$/.test(sign))return send(403,{})
  const digest=createHmac('sha256',env.MASKMAN_HOOK_SECRET).update(time+'.').update(raw).digest()
  if(!timingSafeEqual(digest,Buffer.from(sign,'hex')))return send(403,{})
  const body=JSON.parse(raw)
  return send(200,await transact(async q=>{
   const key=engine.field(body.event)
   const inserted=await q('INSERT INTO mm_callbacks VALUES(?,?) ON CONFLICT(id) DO NOTHING RETURNING id',[key,Date.now()])
   if(!inserted.length)return {duplicate:true}
   await engine.reconcile(q,body.rows)
  }))
 }
 const x=JSON.parse(raw)
 if(path==='/session'&&cloud){
  if(!limit(ip+'auth',6))return send(429,{})
  const {data}=await client.auth.signInWithPassword({email:x.email,password:x.password})
  if(data.user?.id!==env.MASKMAN_OWNER_ID)return send(403,{error:'Owner login required'})
  return send(200,{token:data.session.access_token})
 }
 if(path==='/click'){
  if(!limit(ip+'click',40))return send(429,{})
  return send(200,await transact(async q=>{
   check((await engine.offers(q)).some(p=>p.id===x.id),'Unknown publication')
   await q('INSERT INTO mm_clicks VALUES(?,?,?,?)',[id(),x.id,'Website',Date.now()])
  }))
 }
 if(!await owner(req))return send(401,{error:'Sign in again'})
 if(!limit(ip+'change',45))return send(429,{error:'Wait a minute'})
 const routes={
  '/control/amazon':()=>engine.saveAccount(x),
  '/control/batch':()=>engine.batch(x),
  '/control/check':()=>engine.health(x.id),
  '/control/queue':async()=>{await engine.queue(x);await engine.tick()},
  '/control/cancel':()=>transact(async q=>{await q("UPDATE mm_jobs SET state='cancelled' WHERE id=? AND state IN ('waiting','ready','published')",[x.id]);await engine.log(q,'Cancelled',x.id)}),
  '/control/campaign':()=>engine.campaign(x),
  '/control/toggle':()=>engine.toggle(x),
  '/control/import':()=>engine.importFeed(x.rows),
  '/control/reconcile':()=>transact(q=>engine.reconcile(q,x.rows))
 }
 if(!Object.hasOwn(routes,path))return send(404,{})
 return send(200,await routes[path]())
}
async function owner(req){
 if(!cloud)return (req.headers.cookie||'').split('; ').includes('mm_local='+secret)
 const token=req.headers.authorization?.match(/^Bearer (.+)$/)?.[1]
 if(!token)return false
 return (await client.auth.getUser(token)).data.user?.id===env.MASKMAN_OWNER_ID
}
function failure(action,e){
 const msg=e.public?e.message:'Operation failed. Check configuration or input.'
 transact(q=>engine.log(q,'Failed '+action,msg)).catch(()=>{})
 return msg
}
const server=createServer((req,res)=>handle(req,res).catch(e=>{
 if(res.headersSent)return res.end()
 res.writeHead(400,{'Content-Type':'application/json'})
 res.end(JSON.stringify({error:failure('request',e)}))
}))
server.listen(port,'127.0.0.1',()=>console.log(origin+'/manage'))
const poll=()=>engine.tick().catch(e=>failure('scheduler',e))
poll();setInterval(poll,30000).unref()

