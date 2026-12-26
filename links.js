async function fromLink(raw){
 const link=new URL(raw)
 const match=stores.find(([,host])=>host===link.hostname||host.slice(4)===link.hostname)
 const handle=link.pathname.match(/\/products\/([a-zA-Z0-9_-]+)\/?$/)?.[1]
 if(!match||!handle||link.protocol!=='https:')throw Error('Unsupported link')
 const [store,host]=match
 const url='https://'+host+'/products/'+handle
 const response=await fetch(url+'.js',{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(12000)})
 if(!response.ok)throw Error('Store request failed')
 const product=await response.json()
 const variant=link.searchParams.get('variant')
 const v=product.variants.find(row=>variant?String(row.id)===variant:row.available&&row.price>0)
 if(!v?.available||!Number.isSafeInteger(v.id)||!Number.isSafeInteger(v.price)||v.price<=0)throw Error('This variant is unavailable')
 const rawImage=String(v.featured_image?.src||product.images[0]||'').replace(/^\/\//,'https://')
 const image=/^https:\/\/cdn\.shopify\.com\//.test(rawImage)?rawImage+(rawImage.includes('?')?'&':'?')+'width=480':''
 return {id:store+'-'+v.id,store,url:url+'?variant='+v.id,name:product.title.split('|')[0].slice(0,100),info:[product.type,product.title.split('|')[1],v.title==='Default Title'?'':v.title].filter(Boolean).join(' · ').slice(0,160),image,price:v.price/100,mrp:Math.max(v.price,Number.isSafeInteger(v.compare_at_price)?v.compare_at_price:0)/100,time:Date.now(),live:true}
}
$('linkForm').onsubmit=async e=>{
 e.preventDefault()
 const submit=$('linkForm').querySelector('button')
 submit.disabled=true
 $('linkStatus').textContent='Checking the store…'
 try{
  const item=await fromLink($('productUrl').value.trim())
  state.saved[item.id]=item
  state.history[item.id]=record(state.history[item.id],item.time,item.price)
  direct.set(item.id,item)
  reset();only=true;combine()
  $('linkStatus').textContent='Saved '+item.name
  $('productUrl').value=''
  showDetails(item)
 }catch{
  $('linkStatus').textContent='Couldn’t verify an available variant. Check the HTTPS product link and try again.'
 }finally{submit.disabled=false}
}
