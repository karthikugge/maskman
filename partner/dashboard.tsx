import React,{useState,useEffect} from 'react'
import {createRoot} from 'react-dom/client'

type Row=Record<string,any>
type Data={database:string,amazon:Row,links:Row[],products:Row[],counts:Row,stats:Row[],campaigns:Row[],channels:string[],networks:Row[],events:Row[],jobs:Row[]}
const tabs=['Overview','Links','Products','Campaigns','Publishing','Earnings','Activity','Settings']
const merchants=['Amazon','Flipkart','Myntra']
const cash=(n:number)=>'₹'+(Number(n)/100).toLocaleString('en-IN',{maximumFractionDigits:2})
const date=(n:number)=>new Date(Number(n)).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})
const words=(x:string)=>x[0].toUpperCase()+x.slice(1)
const total=(rows:Row[],key:string)=>rows.reduce((n,r)=>n+Number(r[key]||0),0)
let token=''
async function call(path:string,x?:Row){
 const r=await fetch(path,{method:x?'POST':'GET',body:x?JSON.stringify(x):undefined,headers:{'Content-Type':'application/json',Authorization:'Bearer '+token}})
 const out=await r.json()
 if(!r.ok)throw Error(out.error||'Request failed')
 return out
}
function Field({name,label,options,type='text',value,required=true}:{name:string,label:string,options?:(string|string[])[],type?:string,value?:string,required?:boolean}){
 return <label>{label}{options?<select name={name} required={required}>{options.map(opt=>{const [v,t]=Array.isArray(opt)?opt:[opt,opt];return <option key={v} value={v}>{t}</option>})}</select>:type==='area'?<textarea name={name} required={required} defaultValue={value}/>:<input type={type} name={name} required={required} defaultValue={value} step={type==='number'?'0.01':undefined}/>}</label>
}
function Table({headers,rows}:{headers:string[],rows:React.ReactNode[][]}){
 return rows.length?<div className="table"><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody></table></div>:<aside>No records yet.</aside>
}
function chart(rows:Row[],key:string){
 const groups=new Map<string,Row[]>()
 for(const r of rows){const name=r[key]||'Ordinary';groups.set(name,[...(groups.get(name)||[]),r])}
 const values=Array.from(groups,([name,group])=>({name,value:total(group,'paid')+total(group,'approved'),clicks:total(group,'clicks')})).sort((a,b)=>b.value-a.value||b.clicks-a.clicks).slice(0,10)
 return <article><h3>By {({channel:'platform',label:'campaign',title:'product'} as Row)[key]||key}</h3>{!values.length?<p>No attributed activity yet.</p>:values.map(r=><div className="bar" key={r.name}><span>{r.name}</span><b>{cash(r.value)} · {r.clicks} clicks</b><progress value={r.value} max={values[0].value||1}/></div>)}</article>
}
function App(){
 const [tab,setTab]=useState('Overview'),[d,set]=useState<Data>(),[note,msg]=useState(''),[busy,lock]=useState(false),[cloud,remote]=useState(false),[page,go]=useState(0),[batch,list]=useState<Row[]>([])
 const [lookup,find]=useState('')
 async function load(n=page,term=''){find(term);set(await call('/control/dashboard?page='+n+'&find='+encodeURIComponent(term)))}
 useEffect(()=>{call('/config').then(x=>{remote(x.cloud);if(!x.cloud)return load()}).catch(e=>msg(e.message))},[])
 function run(action:string,x:Row){
  lock(true);msg('')
  return Promise.resolve().then(async()=>{
   if(action==='login'){token=(await call('/session',x)).token}
   else if(action==='import'||action==='reconcile'){await call('/control/'+action,{rows:JSON.parse(x.rows)})}
   else if(action==='batch'){list([]);list(await call('/control/batch',{...x,urls:x.urls.split(/\r?\n/).map((s:string)=>s.trim()).filter(Boolean)}))}
   else await call('/control/'+action,x)
   await load(0);go(0);msg(action==='batch'?'Batch processed. Check each result.':'Updated.')
  }).catch(e=>msg(e.message)).finally(()=>lock(false))
 }
 const form=(action:string,fields:React.ReactNode,label:string)=><form key={action} onSubmit={e=>{e.preventDefault();run(action,Object.fromEntries(new FormData(e.currentTarget)))}}>{fields}<button disabled={busy}>{busy?'Working…':label}</button></form>
 const brand=<strong><img src="/maskmannn.png" alt=""/>MaskMan</strong>
 if(!d)return <main>{brand}<h1>Partner desk</h1>{cloud?form('login',<><Field name="email" label="Owner email" type="email"/><Field name="password" label="Password" type="password"/></>,'Sign in'):'Opening your local workspace…'}<p role="status">{note}</p></main>
 const stats=d.stats,paid=total(stats,'paid'),approved=total(stats,'approved'),clicks=total(stats,'clicks'),sales=total(stats,'sales')
 const cards=(values:Row)=><div className="cards">{Object.entries(values).map(([k,v])=><article key={k}><small>{k}</small><b>{v}</b></article>)}</div>
 const pager=(count:number)=><div className="pager"><button disabled={!page} onClick={()=>{go(page-1);load(page-1)}}>Previous</button>Page {page+1}<button disabled={(page+1)*50>=count} onClick={()=>{go(page+1);load(page+1)}}>Next</button></div>
 const linkTable=<Table headers={['Product','Type','Channel','Health','Tracking ID','Destination','']} rows={d.links.map(l=>[l.title,l.network||'Ordinary',l.channel,l.active?l.health:'Inactive',<code>{l.id}</code>,!l.destination?'Refresh via API':<a href={l.destination} target="_blank" rel="noreferrer">Open ↗</a>,<button onClick={()=>run('check',{id:l.id})}>Check</button>])}/>
 const metrics=<> {cards({'Clicks':clicks,'Confirmed sales':sales,'Conversion':clicks?(sales*100/clicks).toFixed(2)+'%':'—','Paid':cash(paid),'Approved, unpaid':cash(approved),'Pending':cash(total(stats,'pending')),'Estimated':cash(total(stats,'estimated')),'Rejected':cash(total(stats,'rejected')),'Confirmed / click':clicks?cash((paid+approved)/clicks):'—','Confirmed / sale':sales?cash((paid+approved)/sales):'—'})}<p>Confirmed earnings include paid and approved commissions. Clicks count visits from this server’s published offers.</p><div className="pair">{['merchant','channel','title','label'].map(k=><React.Fragment key={k}>{chart(stats,k)}</React.Fragment>)}</div></>
 return <><header>{brand}<span>{d.database}</span><a href="/">Shop ↗</a>{cloud&&<button onClick={()=>location.reload()}>Sign out</button>}</header>
 <nav>{tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>{setTab(t);go(0);load(0).catch(e=>msg(e.message));msg('')}}>{t}</button>)}</nav>
 <main><small>MASKMAN　/　PARTNER DESK</small><h1>{tab}</h1>
  {['Overview','Settings','Links'].includes(tab)&&d.amazon.confirmed&&<p><strong>Amazon Creators API � {d.amazon.api?'Credentials configured':'Credentials missing'}</strong> {d.amazon.api?'Access is checked during conversion.':'Affiliate conversion is paused. Ordinary links still work.'}</p>}
 <p aria-live="polite"  className="note">{note}</p>
 {tab==='Overview'&&<><section className="hero"><h2>{d.amazon.confirmed?'Amazon.in Associates':d.networks.some(n=>n.approved)?'Manage campaigns':'Ordinary links only'}</h2>{d.amazon.confirmed&&<p>Tracking ID · {d.amazon.tag}</p>}<p>{d.counts.links} links · {d.counts.products} products · {d.networks.filter(n=>n.approved).length} networks enabled</p><button onClick={()=>setTab('Links')}>Create links ↗</button> <button onClick={()=>setTab('Settings')}>Amazon settings</button></section>{metrics}</>}
 {tab==='Links'&&<><p>Paste full Amazon.in, Flipkart or Myntra product URLs, one per line. Up to 500 at a time. Amazon.in uses the Creators API in groups of 10. Reprocess links within 24 hours to keep them active. Use Ordinary for mixed stores or untagged links.</p>
 {form('batch',<><Field label="Product URLs" name="urls" type="area"/><Field label="Channel" name="channel" options={d.channels}/><Field name="mode" label="Link type" options={[...(d.amazon.confirmed&&d.campaigns.some(c=>c.id==='amazon-in:'+d.amazon.tag&&c.enabled)?[['amazon','Amazon.in · affiliate product links']]:[]),['ordinary','Ordinary links'],['auto','Highest approved percentage'],...d.campaigns.filter(c=>c.enabled&&!c.id.startsWith("amazon-in:")).map(c=>[c.id,c.label])]}/><Field name="category" label="Category for new products" value="General"/><Field name="manual" label="Partner-issued URL (non-Amazon campaigns only)" required={false}/></>,'Process links')}
 {!!batch.length&&<><h3>Latest batch</h3><button onClick={()=>navigator.clipboard.writeText(Array.from(new Set(batch.filter(b=>b.destination).map(b=>b.destination))).join('\n')).then(()=>msg('Copied links.'),()=>msg('Clipboard unavailable. Select links below.'))}>Copy valid links</button><Table headers={['Line','Result','URL']} rows={batch.map((r,i)=>[i+1,r.status,r.destination])}/></>}
 <h3>Link library</h3><form onSubmit={e=>{e.preventDefault();go(0);load(0,String(new FormData(e.currentTarget).get('find')||''))}}><Field name="find" label="Find by product ID, original URL or tracking UUID" required={false}/><button>Find links</button></form>{lookup&&<button onClick={()=>load(0)}>Clear search</button>}{linkTable}{!lookup&&pager(+d.counts.links)}</>}
 {tab==='Products'&&<><p>Import an authorized JSON feed with url, title, category, price in INR, stock (available or sold out), expires (ISO date), source and authorized set to true. Amazon price history is disabled.</p>
 {form('import',<Field name="rows" label="Authorized feed · JSON array" type="area"/>,'Import products')}
 <Table headers={['Name','Store','Category','Price','Change','Status','Expires']} rows={d.products.map(p=>[p.title,p.merchant,p.category,p.price?cash(p.price):'—',p.prior?cash(p.price-p.prior):'—',p.expires&&+p.expires<=Date.now()?'Expired':p.stock,p.expires?date(p.expires):'—'])}/>{pager(+d.counts.products)}</>}
 {tab==='Campaigns'&&<><p>Create drafts using actual contract rates. Activation requires an approved network in server settings. Use * for all authorized categories.</p>
 {form('campaign',<><Field name="label" label="Campaign name"/><Field name="merchant" label="Merchant" options={merchants}/><Field name="network" label="Network" options={d.networks.map(n=>n.name)}/><Field name="channel" label="Permitted channel" options={d.channels}/><Field name="category" label="Eligible category" value="General"/><Field name="rate" label="Commission %" type="number"/><Field name="expires" label="Ends" type="datetime-local"/></>,'Save draft')}
 <Table headers={['Name','Merchant','Network','Channel','Category','Rate','Ends','Status']} rows={d.campaigns.map(c=>[c.label,c.merchant,c.network,c.channel,c.category,c.id.startsWith('amazon-in:')?'Per statement':c.rate/100+'%',c.id.startsWith('amazon-in:')?'Until disabled':date(c.expires),+c.expires<=Date.now()?'Expired':<button disabled={!c.enabled&&!d.networks.find(n=>n.name===c.network)?.approved} onClick={()=>run('toggle',{id:c.id})}>{c.enabled?'Pause':'Activate'}</button>])}/></>}
 {tab==='Publishing'&&<><p>Website posts appear on this server’s shop. Other channels prepare copy for manual review unless an authorized Telegram channel is configured. Share only with consenting audiences.</p>
 {form('queue',<><Field name="link" label="Select active link" options={d.links.filter(l=>l.active).map(l=>[l.id,l.title+' · '+l.channel+' · '+(l.network||'ordinary')])}/><Field name="when" label="Scheduled time (blank for now)" type="datetime-local" required={false}/><Field name="expires" label="Remove at" type="datetime-local"/><Field name="body" label="Template · disclosure added automatically" value="{title} — {url}"/></>,'Schedule')}
 {pager(+d.counts.links)}<Table headers={['Due','Channel','State','Copy','']} rows={d.jobs.map(j=>[date(j.scheduled),j.channel,j.state,j.body,['waiting','published','ready'].includes(j.state)&&<button onClick={()=>run('cancel',{id:j.id})}>Cancel</button>])}/></>}
 {tab==='Earnings'&&<>{metrics}<h3>Reconcile a partner report</h3><p>Use a JSON array containing reference, link (tracking ID), amount in INR and state (estimated, pending, approved, rejected or paid). Only authorized campaigns accept reports.</p>{form('reconcile',<Field name="rows" type="area" label="Commission records"/>,'Reconcile')}</>}
 {tab==='Activity'&&<Table headers={['Time','Action','Details']} rows={d.events.map(e=>[date(e.occurred),e.action,e.message])}/>}
 {tab==='Settings'&&<><h2>Amazon.in Associates</h2><p>{d.amazon.confirmed?'Enabled by owner':'Inactive'} · {d.amazon.website}</p>
 {form('amazon',<><Field label="Public tracking ID or full SiteStripe product URL" name="tag" value={d.amazon.tag}/><Field name="confirm" label="Website authorization" options={d.amazon.confirmed?[['yes','I confirm MaskMan may use this ID'],['no','Disable affiliate campaigns']]:[['no','Save without enabling'],['yes','I confirm MaskMan may use this ID']]}/></>,'Save Amazon settings')}
 <p>Changing the tracking ID pauses previous campaigns. This controls the private desk. Search and bookmarks use ordinary links.</p><p>For India, obtain credentials in <a href="https://affiliate-program.amazon.in/creatorsapi/docs/en-us/introduction" target="_blank" rel="noreferrer">Amazon Associates</a>. Set AMAZON_CLIENT_ID, AMAZON_CLIENT_SECRET and AMAZON_CREDENTIAL_VERSION in ~/.maskman/amazon.env on your laptop, then restart the desk. Keep secrets out of GitHub and chat.</p><h3>{d.database}</h3><p>Credentials stay on the server. Enable a network only after receiving its authorization. Publisher accounts and withdrawals are disabled.</p>
 <Table headers={['Network','Access','Link method']} rows={d.networks.map(n=>[n.name,n.approved?'Configured':'Approval required',n.name==='Amazon Associates'?'Creators API only':n.name==='Cuelinks'?'API or manual':'Partner-issued link'])}/><p><a href="https://github.com/karthikugge/maskman/tree/main/partner">Configuration and research ↗</a></p></>}
 </main></>
}
createRoot(document.getElementById('root')!).render(<App/>)
