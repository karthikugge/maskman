import {spawn} from 'node:child_process'
import {createHmac,randomBytes} from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
test('private API, website scheduler, consent gates and signed ingestion',async t=>{
 const secret=randomBytes(32).toString('hex')
 const origin='http://127.0.0.1:17876'
 const env={PATH:process.env.PATH,USERPROFILE:process.env.USERPROFILE,HOME:process.env.HOME,SystemRoot:process.env.SystemRoot,PORT:'17876',MASKMAN_TEST_DB:':memory:',MASKMAN_HOOK_SECRET:secret}
 const child=spawn(process.execPath,['server.mjs'],{env,stdio:['ignore','pipe','inherit']})
 t.after(()=>child.kill())
 await once(child.stdout,'data')
 const config=await fetch(origin+'/manage')
 const cookie=config.headers.get('set-cookie').split(';')[0]
 const request=(url,body,headers={})=>fetch(origin+url,{method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,headers:{cookie,origin,...headers}})
 assert.equal((await fetch(origin+'/control/dashboard')).status,404)
 assert.equal((await request('/control/batch',{}, {origin:'https://invalid.example'})).status,403)
 assert.equal((await request('/callbacks',{event:'invalid'})).status,403)
 const signed={event:'unit-test',rows:[]},stamp=String(Math.floor(Date.now()/1000))
 const sig=createHmac('sha256',secret).update(stamp+'.'+JSON.stringify(signed)).digest('hex')
 assert.equal((await request('/callbacks',signed,{'x-mm-signature':sig,'x-mm-timestamp':stamp})).status,400)
 const [item]=await (await request('/control/batch',{urls:['https://www.myntra.com/test/1234567/buy']})).json()
 assert.equal(item.status,'Ordinary')
 const response=await request('/control/queue',{link:item.id,expires:new Date(Date.now()+86400000),body:'Shop {url}'})
 assert.equal(response.status,200)
 const posts=await (await request('/offers.json')).json()
 assert.equal(posts[0].url,item.destination)
 assert.equal((await request('/click',{id:item.id})).status,200)
 const stats=await (await request('/control/dashboard')).json()
 assert.equal(stats.stats[0].clicks,1)
 assert.equal(stats.stats[0].paid,null)
 await request('/control/cancel',{id:stats.jobs[0].id})
 assert.deepEqual(await (await request('/offers.json')).json(),[])
})
