const {pollStores,record}=require('../feeds.js')
const fs=require('node:fs')
async function collect(){
 const previous=JSON.parse(fs.readFileSync(0,'utf8'))
 const {feeds,history}=previous
 const checked=[]
 for(const result of await pollStores()){
  if(result.status==='rejected'){
   console.error(result.reason.message)
   continue
  }
  const feed=result.value
  checked.push(feed.store)
  feeds[feed.store]=feed
  for(const {id,price} of feed.items)history[id]=record(history[id],feed.time,price)
 }
 if(!checked.length)throw Error('No store responded with valid products')
 const cutoff=Date.now()-90*86400000
 for(const [id,points] of Object.entries(history)){
  if(points.at(-1)[0]<cutoff)delete history[id]
 }
 process.stdout.write(JSON.stringify({feeds,history,checked,updated:Date.now()}))
}
collect().catch(e=>{console.error(e.message);process.exitCode=1})
