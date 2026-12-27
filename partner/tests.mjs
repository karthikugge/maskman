import test from 'node:test'
import assert from 'node:assert/strict'
process.env.MASKMAN_TEST_DB=':memory:'
delete process.env.MASKMAN_DATABASE_URL
delete process.env.MASKMAN_TELEGRAM_OPT_IN
delete process.env.MASKMAN_APPROVALS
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
test('Amazon tagging, authorization and URL integrity',async()=>{
 const tag='test-only-21'
 const issued=urls[0]+'?tag='+tag+'&linkCode=abc'
 assert.equal(e.readTag(issued),tag)
 assert.throws(()=>e.readTag(issued+'&tag=other-21'))
 assert.throws(()=>e.amazonDestination(e.identify(urls[0]),tag,issued.replace('000001','000002')))
 assert.equal(e.amazonDestination(e.identify(urls[0]),tag,issued),issued)
 await assert.rejects(e.batch({urls,mode:'amazon'}))
 await e.saveAccount({tag,confirm:'yes'})
 const results=await e.batch({urls:[...urls,urls[0]],mode:'amazon'})
 assert.equal(results[0].destination,urls[0]+'?tag='+tag)
 assert.ok(results[1].error&&results[2].error)
 assert.equal(results[3].status,'Duplicate')
 await assert.rejects(e.batch({urls,mode:'amazon',channel:'Telegram'}))
 assert.equal((await e.dashboard(0,'B000000001')).links.length,2)
 await e.saveAccount({tag,confirm:'no'})
 await assert.rejects(e.batch({urls,mode:'amazon'}))
})
