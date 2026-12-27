import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
delete process.env.MASKMAN_DATABASE_URL
delete process.env.MASKMAN_APPROVALS
process.env.MASKMAN_TEST_DB=join(mkdtempSync(join(tmpdir(),'mm-test-')),'bench.sqlite')

const {dashboard,batch}=await import('./engine.mjs')
const start=performance.now()
for(let i=0;i<200;i++){
 const rows=await batch({urls:Array.from({length:500},(_,j)=>'https://www.myntra.com/benchmark/'+(70000000+i*500+j)+'/buy')})
 assert.ok(rows.every(r=>r.status==='Ordinary'))
}
const mid=performance.now()
const d=await dashboard(1999)
assert.equal(Number(d.counts.links),100000)
assert.equal(d.links.length,50)
console.log(JSON.stringify({db:process.env.MASKMAN_TEST_DB,count:d.counts,loadSeconds:(mid-start)/1000,lastPageMs:performance.now()-mid}))
