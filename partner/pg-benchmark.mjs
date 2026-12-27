import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
delete process.env.MASKMAN_DATABASE_URL
delete process.env.MASKMAN_TEST_DB
process.env.MASKMAN_PG_DIR=mkdtempSync(join(tmpdir(),'maskman-pg-'))
const e=await import('./engine.mjs')
const db=await import('./db.mjs')
console.log(db.database,process.env.MASKMAN_PG_DIR)
await e.saveAccount({tag:'test-only-21',confirm:'yes'})
let start=performance.now()
for(let batch=0;batch<200;batch++){
 const urls=Array.from({length:500},(_,i)=>'https://www.amazon.in/dp/B'+String(batch*500+i).padStart(9,'0'))
 const rows=await e.batch({urls,mode:'amazon'})
 assert.equal(rows.filter(r=>r.status==='Amazon Associates').length,500)
 if(batch%50===0)console.log('Inserted',(batch+1)*500)
}
const mid=performance.now()
const d=await e.dashboard(1999)
assert.equal(+d.counts.links,100000)
assert.equal(d.links.length,50)
const last=performance.now()
const hit=await e.dashboard(0,'B000005001')
assert.equal(hit.links.length,1)
assert.equal(hit.links[0].destination,'https://www.amazon.in/dp/B000005001?tag=test-only-21')
const found=performance.now()
const [dup]=await e.batch({urls:['https://www.amazon.in/dp/B000005001'],mode:'amazon'})
assert.equal(dup.status,'Duplicate')
console.log({seconds:(mid-start)/1000,pageMs:last-mid,lookupMs:found-last})
await db.closeDB()
