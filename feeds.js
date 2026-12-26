const stores=[['boAt','www.boat-lifestyle.com'],['Noise','www.gonoise.com'],['Portronics','www.portronics.com']]
async function readStore([store,host]){
 const response=await fetch('https://'+host+'/products.json?limit=50',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)})
 if(!response.ok)throw Error(store+' '+response.status)
 const {products}=await response.json()
 const items=[]
 for(const p of products){
  if(!/^[a-z0-9_-]+$/i.test(p.handle)||/free gift|gift card|🎁|test product/i.test(p.title))continue
  const v=p.variants.find(v=>v.available===true&&Number(v.price)>0&&Number.isFinite(Number(v.price)))
  if(!v||!Number.isSafeInteger(v.id))continue
  const price=Number(v.price),ref=Number(v.compare_at_price)
  const mrp=Number.isFinite(ref)&&ref>price?ref:price
  const photo=v.featured_image?.src||p.images.find(x=>x.variant_ids?.includes(v.id))?.src||p.images[0]?.src
  const image=/^https:\/\/cdn\.shopify\.com\//.test(photo)?photo+(photo.includes('?')?'&':'?')+'width=480':''
  const name=p.title.split('|')[0].trim().slice(0,100)
  const variant=v.title==='Default Title'?'':v.title
  const info=[p.product_type,p.title.split('|')[1],variant].filter(Boolean).join(' · ').slice(0,160)
  const id=store+'-'+v.id
  items.push({id,name,info,store,price,mrp,image,url:'https://'+host+'/products/'+p.handle+'?variant='+v.id})
 }
 if(!items.length)throw Error(store+' empty')
 return {store,time:Date.now(),items}
}
async function pollStores(){
 return Promise.allSettled(stores.map(readStore))
}
function record(series,time,price){
 const a=new Map(series||[])
 a.set(time,price)
 const sorted=[...a].sort((x,y)=>x[0]-y[0])
 return sorted.filter(([t,p],i)=>!i||p!==sorted[i-1][1]||Math.floor(t/86400000)!==Math.floor(sorted[i-1][0]/86400000)).slice(-90)
}
if(typeof module!=='undefined')module.exports={stores,pollStores,record}
