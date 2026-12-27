import test from 'node:test'
import assert from 'node:assert/strict'
process.env.MASKMAN_TEST_DB=':memory:'
delete process.env.MASKMAN_DATABASE_URL
delete process.env.MASKMAN_TELEGRAM_OPT_IN
delete process.env.MASKMAN_APPROVALS
delete process.env.AMAZON_CLIENT_ID
delete process.env.AMAZON_CLIENT_SECRET
const {amazon,creators}=await import('./amazon.mjs')
const e=await import('./engine.mjs')
const {transact}=await import('./db.mjs')
const urls=['https://www.amazon.in/dp/B000000001','https://www.flipkart.com/test/p/itm12345?pid=TEST00001','https://www.myntra.com/shirt/test/1234567/buy']
const until=new Date(Date.now()+86400000).toISOString()
test('ordinary links, identity and duplicate handling',async()=>{
 const items=await e.batch({urls})
 assert.deepEqual(items.map(x=>x.destination),urls)
 const dup=await e.batch({urls:[urls[0]+'?ref=abc',urls[2]]})
 assert.ok(dup.every(x=>x.status==='Duplicate'))
 assert.equal(dup[0].id,items[0].id)
})
test('malformed, lookalike, tagged, redirect and foreign domains blocked',async()=>{
 for(const url of ['javascript:alert(1)',urls[0]+'?tag=abc','https://amazon.in.evil.org/dp/B000000001','https://amazon.in@localhost/dp/B000000001','https://flipkart.com/url?pid=ABC111','https://amzn.to/abc'])assert.throws(()=>e.identify(url))
})
test('campaigns disabled and earnings blocked by default',async()=>{
 await e.campaign({label:'test',category:'General',merchant:'Myntra',rate:5,expires:until,network:'Cuelinks',channel:'Website'})
 const d=await e.dashboard(0)
 await assert.rejects(e.toggle(d.campaigns[0]))
 await assert.rejects(transact(q=>e.reconcile(q,[{link:d.links[0].id,state:'paid',amount:50,reference:'t'}])))
 assert.equal((await e.batch({urls,mode:'auto'})).filter(r=>r.error).length,3)
 assert.deepEqual(d.stats,[])
})
test('rate selection filters unapproved, expired and category mismatches',()=>{
 process.env.MASKMAN_APPROVALS='Cuelinks'
 const base={id:'a',network:'Cuelinks',merchant:'Myntra',channel:'Website',category:'General',rate:100,enabled:1,expires:Date.now()+50000}
 const r=e.eligible([base,{...base,rate:700},{...base,expires:1,rate:1200},{...base,rate:2000,category:'wrong'},{...base,network:'Impact',rate:1500}],base,'Website')
 assert.deepEqual(r.map(x=>x.rate),[700,100])
 delete process.env.MASKMAN_APPROVALS
})
test('verified imports require authorization and retain prior observations',async()=>{
 const row={url:urls[2],price:500,source:'unit test',stock:'available',expires:until}
 await assert.rejects(e.importFeed([row]))
 await e.importFeed([{...row,authorized:true}])
 await e.importFeed([{...row,authorized:true,price:420}])
 const p=(await e.dashboard(0)).products.find(p=>p.merchant==='Myntra')
 assert.equal(p.prior-p.price,8000)
 assert.ok(!e.active({campaign:'ordinary',expiry:1}))
})
test('duplicate slots denied and out-of-stock offers hidden',async()=>{
 const [link]=await e.batch({urls:[urls[2]]})
 const job={link:link.id,body:'Visit {url}',expires:until}
 await e.queue(job);await assert.rejects(e.queue(job));await e.tick()
 assert.equal((await transact(e.offers)).length,1)
 await e.importFeed([{url:urls[2],price:420,stock:'sold out',expires:until,authorized:true,source:'unit test'}])
 assert.equal((await transact(e.offers)).length,0)
})
test('500-row batch and pagination',async()=>{
 const rows=await e.batch({urls:Array.from({length:500},(_,i)=>'https://www.myntra.com/test/'+(900000+i)+'/buy')})
 assert.equal(new Set(rows.map(x=>x.id)).size,500)
 assert.equal((await e.dashboard(1)).links.length,50)
})
test('Amazon API only, authorization and URL integrity',async t=>{
 const tag='test-only-21'
 const issued=urls[0]+'?tag='+tag+'&linkCode=abc'
 assert.equal(e.readTag(issued),tag)
 assert.throws(()=>e.readTag(issued+'&tag=other-21'))
 assert.throws(()=>e.amazonDestination(e.identify(urls[0]),tag,issued.replace('000001','000002')))
 assert.equal(e.amazonDestination(e.identify(urls[0]),tag,issued),issued)
 await assert.rejects(e.batch({urls,mode:'amazon'}))
 await e.saveAccount({tag,confirm:'yes'})
 await assert.rejects(e.batch({urls,mode:'amazon'}),/credentials required/)
 await assert.rejects(e.batch({urls:[urls[0]],mode:'amazon',manual:issued}))
 let returned=issued
 t.mock.method(amazon,'resolve',async(ids,partnerTag)=>{
  assert.equal(partnerTag,tag)
  return new Map([[ids[0],returned]])
 })
 const results=await e.batch({urls:[...urls,urls[0]],mode:'amazon'})
 assert.equal(results[0].destination,issued)
 returned=issued.replace(tag,'wrong-21')
 assert.ok((await e.batch({urls:[urls[0]],mode:'amazon'}))[0].error)
 await transact(q=>q('UPDATE mm_amazon_api SET verified=1'))
 assert.equal((await e.dashboard(0,results[0].id)).links[0].destination,null)
 returned=issued+'&th=1'
 assert.equal((await e.batch({urls:[urls[0]],mode:'amazon'}))[0].destination,returned)
 assert.equal((await e.dashboard(0,results[0].id)).links[0].active,true)
 assert.ok(results[1].error&&results[2].error)
 assert.equal(results[3].status,'Duplicate')
 await assert.rejects(e.batch({urls,mode:'amazon',channel:'Telegram'}))
 assert.equal((await e.dashboard(0,'B000000001')).links.length,2)
 await e.saveAccount({tag,confirm:'no'})
 await assert.rejects(e.batch({urls,mode:'amazon'}))
})
test('Creators API uses regional OAuth, batches distinct IDs and matches unordered partial results',async()=>{
 const calls=[]
 const request=async(url,opts)=>{
  const body=JSON.parse(opts.body)
  calls.push({url,body,headers:opts.headers})
  if(url.endsWith('/token'))return Response.json({access_token:'fixture',expires_in:3600})
  return Response.json({itemsResult:{items:body.itemIds.filter(id=>id!=='B000000005').reverse().map(asin=>({asin,detailPageURL:'https://www.amazon.in/dp/'+asin+'?tag=test-21&linkCode=ogi'}))}})
 }
 const api=creators({clientId:'fixture',secret:'fixture',request,interval:0})
 const ids=Array.from({length:11},(_,i)=>'B'+String(i).padStart(9,'0'))
 const map=await api.resolve([...ids,ids[0]],'test-21')
 assert.equal(calls[0].url,'https://api.amazon.co.uk/auth/o2/token')
 assert.equal(calls[0].body.scope,'creatorsapi::default')
 assert.deepEqual(calls.slice(1).map(c=>c.body.itemIds.length),[10,1])
 assert.equal(calls[1].url,'https://creatorsapi.amazon/catalog/v1/getItems')
 assert.equal(calls[1].headers.Authorization,'Bearer fixture')
 assert.equal(calls[1].headers['x-marketplace'],'www.amazon.in')
 assert.equal(calls[1].body.partnerTag,'test-21')
 assert.equal(map.size,10)
 assert.equal(map.get(ids[0]),urls[0].replace('000001','000000')+'?tag=test-21&linkCode=ogi')
 assert.ok(!map.has(ids[5]))
})
test('API access errors never fall back to constructed tags',async()=>{
 const api=creators({clientId:'fixture',secret:'fixture',request:async()=>new Response(null,{status:403})})
 await assert.rejects(api.resolve(['B000000001'],'test-21'),/denied access/)
})
