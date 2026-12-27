import {amazon} from './amazon.mjs'
import '../markets.js'
import {randomUUID} from 'node:crypto'
import {database,transact} from './db.mjs'
export const {identify,names}=globalThis.MaskMarkets
export const networks=['Amazon Associates','Flipkart Affiliate','Cuelinks','Admitad','vCommission','Impact','EarnKaro']
export const channels=['Website','Telegram','WhatsApp Business','Instagram','Facebook']
export const id=()=>randomUUID()
export const env=process.env
const amazonName='Amazon Associates'
const defaultAmazon=tag=>'amazon-in:'+tag
const website='https://karthikugge.github.io/maskman/'
let [account]=await transact(q=>q('SELECT * FROM mm_accounts WHERE network=?',[amazonName]))
export const live=n=>n===amazonName?account?.confirmed===1:networks.includes(n)&&(env.MASKMAN_APPROVALS||'').split('|').includes(n)
export function requireThat(ok,reason){if(!ok)throw Object.assign(Error(reason),{public:true})}
export function field(v,max=120){
 requireThat(typeof v==='string'&&v.trim()&&v.length<=max&&!/[\u0000-\u001f]/.test(v),'Missing or invalid text field')
 return v.trim()
}
function date(v){const t=Date.parse(v);requireThat(t>Date.now(),'Choose a future expiry');return t}
function cents(v){const amount=Math.round(Number(v)*100);requireThat(v!==''&&v!=null&&Number.isFinite(amount)&&amount>=0&&amount<2147483647,'Invalid amount');return amount}
export const log=(q,a,m)=>q('INSERT INTO mm_events VALUES(?,?,?,?)',[id(),Date.now(),a,m])
export function readTag(input){
 const value=field(input,4096)
 let tag=value
 if(value.startsWith('https://')){
  const u=new URL(value)
  requireThat(['www.amazon.in','amazon.in'].includes(u.hostname)&&!u.username&&!u.password&&!u.port&&u.searchParams.getAll('tag').length===1,'Paste a full Amazon.in SiteStripe link containing one tracking tag')
  tag=u.searchParams.get('tag')
 }
 requireThat(/^[a-z0-9][a-z0-9-]{0,80}-21$/i.test(tag||''),'Enter the public Amazon.in tracking ID ending in -21. Do not enter credentials.')
 return tag
}
export async function saveAccount(x){
 const tag=readTag(x.tag),confirmed=x.confirm==='yes'?1:0
 await transact(async q=>{
  const [old]=await q('SELECT * FROM mm_accounts WHERE network=?',[amazonName])
  await q('INSERT INTO mm_accounts VALUES(?,?,?,?,?,?) ON CONFLICT(network) DO UPDATE SET tracking_id=excluded.tracking_id,confirmed=excluded.confirmed,updated=excluded.updated',[amazonName,'Amazon.in',tag,website,confirmed,Date.now()])
  if(!confirmed||old?.tracking_id!==tag){
   await q('UPDATE mm_campaigns SET enabled=0 WHERE network=?',[amazonName])
   await q("UPDATE mm_jobs SET state='cancelled' WHERE state IN ('published','waiting','ready') AND link IN (SELECT l.id FROM mm_links l JOIN mm_campaigns c ON c.id=l.campaign WHERE c.network=?)",[amazonName])
  }
  if(confirmed){
   // Reserved, non-ranking campaign. INR fees are learned only from Amazon statements.
   await q("INSERT INTO mm_campaigns VALUES(?,?,?,?,?,0,?,1,'Website') ON CONFLICT(id) DO UPDATE SET enabled=1",[defaultAmazon(tag),'Amazon',amazonName,'Amazon.in · website','*',Date.UTC(9999,11,31)])
  }
  await log(q,'Amazon account',confirmed?'Website eligibility confirmed by owner':'Saved inactive')
 })
 ;[account]=await transact(q=>q('SELECT * FROM mm_accounts WHERE network=?',[amazonName]))
}
export function amazonDestination(item,tag,manual){
 requireThat(item.merchant==='Amazon'&&tag&&readTag(tag)===tag,'Amazon India account required')
 requireThat(typeof manual==='string'&&manual.startsWith('https://'),'No matching Amazon API result')
 const u=new URL(manual)
 requireThat(readTag(manual)===tag,'Amazon tracking ID mismatch')
 u.searchParams.delete('tag')
 requireThat(identify(u.href).key===item.key,'Amazon returned a different ASIN')
 return manual
}
export function eligible(campaigns,item,channel){
 return campaigns.filter(c=>!c.id.startsWith('amazon-in:')&&live(c.network)&&c.enabled&&c.merchant===item.merchant&&c.channel===channel&&Number(c.expires)>Date.now()&&(c.category==='*'||c.category===item.category))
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
 return url
}
async function destination(item,c,manual){
 if(!c)return item.url
 if(c.network===amazonName){
  requireThat(false,'Use the Amazon Creators API')
 }
 if(manual)return approvedDestination(field(manual,4096),c.network)
 if(c.network==='Cuelinks'&&env.CUELINKS_TOKEN){
  const response=await fetch('https://developers.cuelinks.com/pub_api/v3/links/convert',{method:'POST',headers:{Authorization:'Token '+env.CUELINKS_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({url:item.url}),redirect:'error',signal:AbortSignal.timeout(10000)})
  requireThat(response.ok,'Cuelinks declined conversion')
  const result=await response.json()
  return approvedDestination(result.tracking_url||result.data?.tracking_url,c.network)
 }
 requireThat(false,'Paste the exact link issued by the approved partner')
}
async function resolveAmazon(urls,channel,manual){
 requireThat(!manual&&channel==='Website'&&live(amazonName),'Amazon requires API conversion for an authorized website')
 const tag=account.tracking_id,ids=[]
 for(const url of urls){
  try{const item=identify(url);if(item.merchant==='Amazon')ids.push(item.id.toUpperCase())}catch{}
 }
 const links=ids.length?await amazon.resolve(ids,tag):new Map()
 return {links,tag}
}
async function insertMany(q,urls,category,channel,api,campaign){
 const affiliate=Boolean(api)

 const results=[],unique=new Map()
 const camp=campaign|| (affiliate?defaultAmazon(api.tag):'ordinary')
 if(affiliate){
  const [enabled]=await q('SELECT enabled,expires FROM mm_campaigns WHERE id=?',[camp])
  requireThat(channel==='Website'&&live(amazonName)&&api.tag===account.tracking_id&&enabled?.enabled===1&&Number(enabled.expires)>Date.now(),'Enable Amazon.in website links in Settings')
 }
 for(const url of urls){
  try{
   const item=clean({url,category})
   let destination=item.url
   if(affiliate){
    if(item.merchant!=='Amazon')throw Error()
    try{destination=amazonDestination(item,api.tag,api.links.get(item.id.toUpperCase()))}
    catch{results.push({status:'No verified Amazon API link for this ASIN',error:true});continue}
   }
   const duplicate=unique.has(item.key)
   if(!duplicate)unique.set(item.key,{...item,uid:id(),destination})
   results.push({key:item.key,duplicate})
  }catch{results.push({status:affiliate?'Paste an untagged Amazon.in product URL':'Invalid or tagged product URL',error:true})}
 }
 const rows=[...unique.values()],outputs=new Map(),now=Date.now()
 if(rows.length){
  const placeholders=rows.map(()=>'(?,?,?,?,?,?,?)').join(',')
  const fields=rows.flatMap(p=>[p.key,p.merchant,p.url,p.title,p.category,'unknown',now])
  await q('INSERT INTO mm_products(id,merchant,url,title,category,stock,created) VALUES '+placeholders+' ON CONFLICT(id) DO NOTHING',fields)
  await q('INSERT INTO mm_links(id,product,campaign,destination,created,health,channel) VALUES '+rows.map(()=>'(?,?,?,?,?,?,?)').join(',')+' ON CONFLICT(product,campaign,channel) '+(affiliate?'DO UPDATE SET destination=excluded.destination':'DO NOTHING'),rows.flatMap(p=>[p.uid,p.key,camp,p.destination,now,'unchecked',channel]))
  const list=await q('SELECT product,id,destination FROM mm_links WHERE campaign=? AND channel=? AND product IN ('+rows.map(()=>'?').join(',')+')',[camp,channel,...unique.keys()])
  if(affiliate){
   await q('INSERT INTO mm_amazon_api(link,verified) VALUES '+list.map(()=>'(?,?)').join(',')+' ON CONFLICT(link) DO UPDATE SET verified=excluded.verified',list.flatMap(r=>[r.id,now]))
  }
  for(const row of list)outputs.set(row.product,row)
 }
 await log(q,'Link batch',results.length+' rows · '+results.filter(r=>r.error).length+' failed')
 return results.map(r=>{
  if(r.error)return r
  const row=outputs.get(r.key)
  return {id:row.id,destination:row.destination,status:r.duplicate||row.id!==unique.get(r.key).uid?'Duplicate':affiliate?amazonName:'Ordinary'}
 })
}
export async function batch({urls,channel='Website',mode='ordinary',manual,category}){
 requireThat(Array.isArray(urls)&&urls.length&&urls.length<=500&&channels.includes(channel),'Supply 1–500 URLs and a channel')
 requireThat(!manual||(urls.length===1&&mode!=='ordinary'&&mode!=='auto'),'Choose one campaign and one URL for manual links')
 if(mode==='ordinary'||mode==='amazon'){
  requireThat(!manual,'Use a specific partner campaign for manual links')
  if(mode==='amazon')requireThat(await transact(async q=>(await q('SELECT enabled FROM mm_campaigns WHERE id=?',[defaultAmazon(account?.tracking_id)]))[0]?.enabled===1),'Enable the Amazon website campaign first')
  const api=mode==='amazon'?await resolveAmazon(urls,channel,manual):null
  return transact(q=>insertMany(q,urls,category,channel,api))
 }
 const campaigns=await transact(q=>q('SELECT * FROM mm_campaigns'))
 const needsAmazon=campaigns.some(c=>c.network===amazonName&&c.enabled&&!c.id.startsWith('amazon-in:')&&(mode==='auto'||mode===c.id))
 const api=needsAmazon&&urls.some(url=>{try{return identify(url).merchant==='Amazon'}catch{return false}})?await resolveAmazon(urls,channel,manual):null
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
   if(c?.network===amazonName){
    requireThat(api,'Amazon API conversion required')
    results.push(...await transact(q=>insertMany(q,[url],item.category,channel,api,key)))
    continue
   }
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
const projection='l.*,(SELECT verified FROM mm_amazon_api WHERE link=l.id) AS verified,p.title,p.merchant,p.category,p.stock,p.price,p.prior,p.expires AS expiry,c.network,c.expires AS deadline,c.enabled,c.label,c.rate'
export function active(item){
 if(item?.network===amazonName&&(!item.verified||Number(item.verified)+86400000<=Date.now()||new URL(item.destination).searchParams.get('tag')!==account?.tracking_id))return false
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
  const copy=disclosure+body.replace(/\{(title|url)\}/g,(_,key)=>key==='title'?p.title:p.network===amazonName?'{url}':p.destination)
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
  const cutoff=now-86400000
  await q("UPDATE mm_links SET destination='' WHERE id IN (SELECT link FROM mm_amazon_api WHERE verified<=? AND verified>0)",[cutoff])
  await q("UPDATE mm_amazon_api SET verified=0 WHERE verified<=? AND verified>0",[cutoff])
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
 return list.filter(active).map(p=>({id:p.id,title:p.title,url:p.destination,text:p.network===amazonName?p.body.replaceAll('{url}',()=>p.destination):p.body,affiliate:Boolean(p.network)}))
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
export async function dashboard(page,lookup=''){
 return transact(async q=>{
  const term=lookup.trim()
  let key=term
  if(term.startsWith('https://')){try{key=identify(term).key}catch{}}
  const ids=[key,...names.map(m=>m+'-'+key.toUpperCase())]
  const links=term?await q('SELECT '+projection+joinLinks+'WHERE l.id=? OR l.product IN (?,?,?,?) ORDER BY l.created DESC LIMIT 50',[term,...ids]):
   await q('SELECT '+projection+joinLinks.replace('mm_links l','(SELECT * FROM mm_links ORDER BY created DESC,id LIMIT 50 OFFSET ?) l')+'ORDER BY l.created DESC,l.id',[page*50])
  const stats=await q(`WITH clicks AS (SELECT link,COUNT(*) AS clicks FROM mm_clicks GROUP BY link),
   sales AS (SELECT link,COUNT(CASE WHEN state IN ('approved','paid') THEN 1 END) AS sales,
   SUM(CASE WHEN state='paid' THEN amount ELSE 0 END) AS paid,
   SUM(CASE WHEN state='approved' THEN amount ELSE 0 END) AS approved,
   SUM(CASE WHEN state='pending' THEN amount ELSE 0 END) AS pending,
   SUM(CASE WHEN state='rejected' THEN amount ELSE 0 END) AS rejected,
   SUM(CASE WHEN state='estimated' THEN amount ELSE 0 END) AS estimated FROM mm_commissions GROUP BY link)
   SELECT p.title,p.merchant,l.channel,c.label,cl.clicks,s.sales,s.paid,s.approved,s.pending,s.rejected,s.estimated
   `+joinLinks+'LEFT JOIN clicks cl ON cl.link=l.id LEFT JOIN sales s ON s.link=l.id WHERE cl.clicks IS NOT NULL OR s.sales IS NOT NULL')
  return {database,amazon:{api:amazon.ready,tag:account?.tracking_id||"",website,confirmed:live(amazonName)},networks:networks.map(name=>({name,approved:live(name)})),channels,links:links.map(p=>({...p,active:active(p),destination:p.network===amazonName&&!active(p)?null:p.destination})),stats,
   campaigns:await q('SELECT * FROM mm_campaigns ORDER BY expires DESC LIMIT 500'),
   products:await q('SELECT * FROM mm_products ORDER BY created DESC,id LIMIT 50 OFFSET ?',[page*50]),
   jobs:await q('SELECT * FROM mm_jobs ORDER BY scheduled DESC LIMIT 100'),
   events:await q('SELECT * FROM mm_events ORDER BY occurred DESC LIMIT 100'),
   counts:(await q('SELECT (SELECT COUNT(*) FROM mm_links) AS links,(SELECT COUNT(*) FROM mm_products) AS products'))[0]}
 })
}
