import '../markets.js'
import {randomUUID} from 'node:crypto'
import {transact} from './db.mjs'
export const {identify,names}=globalThis.MaskMarkets
export const networks=['Amazon Associates','Flipkart Affiliate','Cuelinks','Admitad','vCommission','Impact','EarnKaro']
export const channels=['Website','Telegram','WhatsApp Business','Instagram','Facebook']
export const id=()=>randomUUID()
export const env=process.env
export const live=n=>networks.includes(n)&&(env.MASKMAN_APPROVALS||'').split('|').includes(n)
export function requireThat(ok,reason){if(!ok)throw Object.assign(Error(reason),{public:true})}
export function field(v,max=120){
 requireThat(typeof v==='string'&&v.trim()&&v.length<=max&&!/[\u0000-\u001f]/.test(v),'Missing or invalid text field')
 return v.trim()
}
function date(v){const t=Date.parse(v);requireThat(t>Date.now(),'Choose a future expiry');return t}
function cents(v){const amount=Math.round(Number(v)*100);requireThat(v!==''&&v!=null&&Number.isFinite(amount)&&amount>=0&&amount<2147483647,'Invalid amount');return amount}
export const log=(q,a,m)=>q('INSERT INTO mm_events VALUES(?,?,?,?)',[id(),Date.now(),a,m])
export function eligible(campaigns,item,channel){
 return campaigns.filter(c=>live(c.network)&&c.enabled&&c.merchant===item.merchant&&c.channel===channel&&Number(c.expires)>Date.now()&&(c.category==='*'||c.category===item.category))
 .sort((a,b)=>b.rate-a.rate||a.id.localeCompare(b.id))
}
export async function campaign(x){
 requireThat(names.includes(x.merchant)&&networks.includes(x.network)&&channels.includes(x.channel),'Invalid campaign')
 requireThat(x.merchant!=='Amazon'||(x.network==='Amazon Associates'&&x.channel==='Website'),'Amazon requires its own website campaign')
 requireThat(x.network!=='Amazon Associates'||x.merchant==='Amazon','Wrong merchant')
 requireThat(x.network!=='Flipkart Affiliate'||x.merchant==='Flipkart','Wrong merchant')
 const rate=cents(x.rate)
 requireThat(rate<=10000,'Enter a percentage between 0 and 100')
 return transact(async q=>{
  await q('INSERT INTO mm_campaigns VALUES(?,?,?,?,?,?,?,?,?)',[id(),x.merchant,x.network,field(x.label),field(x.category),rate,date(x.expires),0,x.channel])
  await log(q,'Campaign draft',x.network+' · '+x.merchant)
 })
}
export async function toggle(x){
 return transact(async q=>{
  const [c]=await q('SELECT * FROM mm_campaigns WHERE id=?',[x.id])
  requireThat(c&&(c.enabled||live(c.network)&&Number(c.expires)>Date.now()),'Partner approval and server configuration required')
  await q('UPDATE mm_campaigns SET enabled=? WHERE id=?',[c.enabled?0:1,c.id])
  await log(q,'Campaign status',c.label+(c.enabled?' paused':' enabled'))
 })
}
export function clean(row){
 let item
 try{item=identify(row.url)}catch{throw Object.assign(Error('Invalid or tagged URL. Use a full product link.'),{public:true})}
 return {...item,title:field(row.title||item.merchant+' · '+item.id,200),category:field(row.category||'General')}
}
export async function importFeed(rows){
 requireThat(Array.isArray(rows)&&rows.length&&rows.length<=1000,'Import 1–1,000 rows')
 return transact(async q=>{
  for(const row of rows){
   const p=clean(row),now=Date.now(),amount=cents(row.price),until=date(row.expires)
   requireThat(p.merchant!=='Amazon','Amazon pricing and history are disabled pending separate approval')
   requireThat(row.authorized===true&&amount>0&&['available','sold out'].includes(row.stock),'Authorized data, positive INR price and stock required')
   const [old]=await q('SELECT price,prior FROM mm_products WHERE id=?',[p.key])
   const prior=old?.price===amount?old.prior:old?.price??null
   await q('INSERT INTO mm_products VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,category=excluded.category,price=excluded.price,prior=excluded.prior,stock=excluded.stock,checked=excluded.checked,expires=excluded.expires,source=excluded.source',[p.key,p.merchant,p.url,p.title,p.category,amount,row.stock,prior,now,until,now,field(row.source)])
   await q('INSERT INTO mm_prices VALUES(?,?,?,?) ON CONFLICT(product,observed) DO NOTHING',[p.key,now,amount,row.stock])
  }
  await log(q,'Authorized feed',String(rows.length)+' rows')
 })
}
function approvedDestination(url,network){
 const u=new URL(url)
 const hosts=(env.MASKMAN_LINK_HOSTS||'').split('|')
 requireThat(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&hosts.includes(u.hostname),'Authorize this tracking domain on the server first')
 if(network==='Amazon Associates')requireThat(['www.amazon.in','amazon.in'].includes(u.hostname)&&u.searchParams.get('tag')===env.AMAZON_TAG&&env.AMAZON_TAG,'Amazon tag mismatch')
 return url
}
async function destination(item,c,manual){
 if(!c)return item.url
 if(manual)return approvedDestination(field(manual,4096),c.network)
 if(c.network==='Cuelinks'&&env.CUELINKS_TOKEN){
  const response=await fetch('https://developers.cuelinks.com/pub_api/v3/links/convert',{method:'POST',headers:{Authorization:'Token '+env.CUELINKS_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({url:item.url}),redirect:'error',signal:AbortSignal.timeout(10000)})
  requireThat(response.ok,'Cuelinks declined conversion')
  const result=await response.json()
  return approvedDestination(result.tracking_url||result.data?.tracking_url,c.network)
 }
 requireThat(false,'Paste the exact link issued by the approved partner')
}
export async function batch({urls,channel='Website',mode='ordinary',manual,category}){
 requireThat(Array.isArray(urls)&&urls.length&&urls.length<=500&&channels.includes(channel),'Supply 1–500 URLs and a channel')
 requireThat(!manual||(urls.length===1&&mode!=='ordinary'&&mode!=='auto'),'Choose one campaign and one URL for manual links')
 if(mode==='ordinary')return transact(async q=>{
  const results=[]
  for(const url of urls){
   let item
   try{item=clean({url,category})}catch{results.push({status:'Invalid or tagged product URL',error:true});continue}
   const uid=id(),now=Date.now()
   await q("INSERT INTO mm_products(id,merchant,url,title,category,stock,created) VALUES(?,?,?,?,?,'unknown',?) ON CONFLICT(id) DO NOTHING",[item.key,item.merchant,item.url,item.title,item.category,now])
   const [inserted]=await q("INSERT INTO mm_links VALUES(?,?,'ordinary',?,?,'unchecked',?) ON CONFLICT(product,campaign,channel) DO NOTHING RETURNING id,destination",[uid,item.key,item.url,now,channel])
   const row=inserted||(await q("SELECT id,destination FROM mm_links WHERE product=? AND campaign='ordinary' AND channel=?",[item.key,channel]))[0]
   results.push({...row,status:inserted?'Ordinary':'Duplicate'})
  }
  await log(q,'Link batch',results.length+' rows · '+results.filter(r=>r.error).length+' failed')
  return results
 })
 const campaigns=await transact(q=>q('SELECT * FROM mm_campaigns'))
 const results=[]
 for(const url of urls){
  try{
   const item=clean({url,category})
   const [existing]=await transact(q=>q('SELECT category FROM mm_products WHERE id=?',[item.key]))
   if(existing)item.category=existing.category
   const options=eligible(campaigns,item,channel)
   const c=mode==='ordinary'?null:mode==='auto'?options[0]:options.find(x=>x.id===mode)
   requireThat(mode==='ordinary'||c,'No approved matching campaign')
   const key=c?.id||'ordinary'
   const find=async q=>(await q('SELECT id,destination,health FROM mm_links WHERE product=? AND campaign=? AND channel=?',[item.key,key,channel]))[0]
   const known=await transact(find)
   if(known){results.push({...known,status:'Duplicate'});continue}
   const output=await destination(item,c,manual)
   const result=await transact(async q=>{
    const duplicate=await find(q)
    if(duplicate)return {...duplicate,status:'Duplicate'}
    const uid=id(),now=Date.now()
    await q("INSERT INTO mm_products(id,merchant,url,title,category,stock,created) VALUES(?,?,?,?,?,'unknown',?) ON CONFLICT(id) DO NOTHING",[item.key,item.merchant,item.url,item.title,item.category,now])
    await q("INSERT INTO mm_links VALUES(?,?,?,?,?,'unchecked',?)",[uid,item.key,key,output,now,channel])
    return {id:uid,destination:output,status:c?c.network:'Ordinary'}
   })
   results.push(result)
  }catch(e){results.push({status:e.public?e.message:'Conversion unavailable',error:true})}
 }
 await transact(q=>log(q,'Link batch',results.length+' rows · '+results.filter(r=>r.error).length+' failed'))
 return results
}
const joinLinks=' FROM mm_links l JOIN mm_products p ON p.id=l.product LEFT JOIN mm_campaigns c ON l.campaign=c.id '
const projection='l.*,p.title,p.merchant,p.category,p.stock,p.price,p.prior,p.expires AS expiry,c.network,c.expires AS deadline,c.enabled,c.label,c.rate'
export function active(item){
 if(!item||item.health==='broken'||item.stock==='sold out'||(item.expiry&&Number(item.expiry)<=Date.now()))return false
 return item.campaign==='ordinary'||(item.enabled===1&&live(item.network)&&Number(item.deadline)>Date.now())
}
export async function health(id){
 const [link]=await transact(q=>q('SELECT p.url,l.campaign'+joinLinks+'WHERE l.id=?',[id]))
 requireThat(link,'Unknown link')
 const {url}=identify(link.url)
 // Never visit affiliate redirects or count health checks as clicks.
 let state='unverified'
 try{
  const r=await fetch(url,{method:'HEAD',redirect:'manual',signal:AbortSignal.timeout(6000)})
  if([404,410].includes(r.status))state='broken'
  else if(r.ok)state='reachable'
 }catch{}
 await transact(async q=>{
  await q('UPDATE mm_links SET health=? WHERE id=?',[state,id])
  await log(q,'Destination check',id+' · '+state)
 })
 return state
}
export const fullLink=async(q,id)=>(await q('SELECT '+projection+joinLinks+'WHERE l.id=?',[id]))[0]
export async function queue(x){
 return transact(async q=>{
  const p=await fullLink(q,x.link)
  requireThat(active(p),'Link inactive')
  const when=x.when?Date.parse(x.when):Date.now(),until=date(x.expires)
  requireThat(Number.isFinite(when)&&until>when&&when>=Date.now()-60000,'Invalid schedule')
  const body=field(x.body,700)
  requireThat(body.includes('{url}')&&!/https?:\/\//i.test(body),'Include {url} and no additional URLs')
  const disclosure=p.network==='Amazon Associates'?'Ad · As an Amazon Associate I earn from qualifying purchases. ':p.network?'Ad · Affiliate link. MaskMan may earn a commission. ':''
  const copy=disclosure+body.replace(/\{(title|url)\}/g,(_,key)=>key==='title'?p.title:p.destination)
  const [collision]=await q("SELECT id FROM mm_jobs WHERE channel=? AND state NOT IN ('cancelled','expired','failed') AND (ABS(scheduled-?)<1800000 OR (link=? AND ABS(scheduled-?)<86400000)) LIMIT 1",[p.channel,when,p.id,when])
  requireThat(!collision,'Allow 30 min per channel and 24 h between repeats')
  await q("INSERT INTO mm_jobs VALUES(?,?,?,?,?,'waiting',?,NULL)",[id(),p.id,p.channel,when,until,copy])
  await log(q,'Scheduled',p.channel+' · '+p.id)
 })
}
export async function tick(){
 const sends=await transact(async q=>{
  const now=Date.now()
  await q("UPDATE mm_jobs SET state='expired' WHERE state IN ('waiting','ready','published') AND expires<=?",[now])
  const jobs=await q("SELECT * FROM mm_jobs WHERE state='waiting' AND scheduled<=? ORDER BY scheduled LIMIT 100",[now])
  const sends=[]
  for(const job of jobs){
   const item=await fullLink(q,job.link)
   let state='expired'
   if(active(item)){
    state=job.channel==='Website'?'published':'ready'
    if(job.channel==='Telegram'&&env.MASKMAN_TELEGRAM_OPT_IN==='yes'&&env.TELEGRAM_BOT_TOKEN&&/^@[a-z0-9_]{5,}$/i.test(env.TELEGRAM_CHANNEL||'')){
     state='sending';sends.push(job)
    }
   }
   await q('UPDATE mm_jobs SET state=? WHERE id=?',[state,job.id])
   await log(q,state,job.id)
  }
  return sends
 })
 for(const job of sends){
  let state='failed'
  try{
   const r=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:env.TELEGRAM_CHANNEL,text:job.body,link_preview_options:{is_disabled:true}}),redirect:'error',signal:AbortSignal.timeout(12000)})
   if(r.ok&&(await r.json()).ok)state='sent'
  }catch{}
  await transact(async q=>{
   await q('UPDATE mm_jobs SET state=? WHERE id=?',[state,job.id])
   await log(q,state,job.id)
  })
 }
}
export async function offers(q){
 const list=await q("SELECT "+projection+",j.body FROM mm_jobs j JOIN mm_links l ON j.link=l.id JOIN mm_products p ON p.id=l.product LEFT JOIN mm_campaigns c ON l.campaign=c.id WHERE j.state='published' AND j.expires>? AND j.channel='Website' ORDER BY j.scheduled DESC LIMIT 100",[Date.now()])
 return list.filter(active).map(p=>({id:p.id,title:p.title,url:p.destination,text:p.body,affiliate:Boolean(p.network)}))
}
export async function reconcile(q,rows){
 requireThat(Array.isArray(rows)&&rows.length&&rows.length<=1000,'Import 1–1,000 network records')
 for(const row of rows){
  const p=await fullLink(q,field(row.link))
  requireThat(p?.network&&live(p.network),'Only approved affiliate links accept commission records')
  requireThat(['estimated','pending','approved','rejected','paid'].includes(row.state),'Invalid commission status')
  const ref=p.network+':'+field(row.reference)
  const [prior]=await q('SELECT * FROM mm_commissions WHERE id=?',[ref])
  const amount=cents(row.amount)
  requireThat(!prior||prior.link===p.id,'Reference belongs to another link')
  requireThat(!prior||prior.state!=='paid'||(row.state==='paid'&&amount===prior.amount),'Paid records require separate review')
  await q('INSERT INTO mm_commissions VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET amount=excluded.amount,state=excluded.state,updated=excluded.updated',[ref,p.id,amount,row.state,Date.now()])
  await log(q,'Commission '+row.state,ref+' · '+(prior?.amount??0)+' → '+amount+' paise')
 }
}
export async function dashboard(page){
 return transact(async q=>{
  const links=await q('SELECT '+projection+joinLinks+'ORDER BY l.created DESC, l.id LIMIT 50 OFFSET ?',[page*50])
  const stats=await q(`WITH clicks AS (SELECT link,COUNT(*) AS clicks FROM mm_clicks GROUP BY link),
   sales AS (SELECT link,COUNT(CASE WHEN state IN ('approved','paid') THEN 1 END) AS sales,
   SUM(CASE WHEN state='paid' THEN amount ELSE 0 END) AS paid,
   SUM(CASE WHEN state='approved' THEN amount ELSE 0 END) AS approved,
   SUM(CASE WHEN state='pending' THEN amount ELSE 0 END) AS pending,
   SUM(CASE WHEN state='rejected' THEN amount ELSE 0 END) AS rejected,
   SUM(CASE WHEN state='estimated' THEN amount ELSE 0 END) AS estimated FROM mm_commissions GROUP BY link)
   SELECT p.title,p.merchant,l.channel,c.label,cl.clicks,s.sales,s.paid,s.approved,s.pending,s.rejected,s.estimated
   `+joinLinks+'LEFT JOIN clicks cl ON cl.link=l.id LEFT JOIN sales s ON s.link=l.id WHERE cl.clicks IS NOT NULL OR s.sales IS NOT NULL')
  return {networks:networks.map(name=>({name,approved:live(name)})),channels,links:links.map(p=>({...p,active:active(p)})),stats,
   campaigns:await q('SELECT * FROM mm_campaigns ORDER BY expires DESC LIMIT 500'),
   products:await q('SELECT * FROM mm_products ORDER BY created DESC,id LIMIT 50 OFFSET ?',[page*50]),
   jobs:await q('SELECT * FROM mm_jobs ORDER BY scheduled DESC LIMIT 100'),
   events:await q('SELECT * FROM mm_events ORDER BY occurred DESC LIMIT 100'),
   counts:(await q('SELECT (SELECT COUNT(*) FROM mm_links) AS links,(SELECT COUNT(*) FROM mm_products) AS products'))[0]}
 })
}
