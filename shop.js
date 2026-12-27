const $=id=>document.getElementById(id)
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const money=n=>'₹'+n.toLocaleString('en-IN')
const stamp=t=>new Date(t).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})
const key='maskman-track-v2'
let state={saved:{},targets:{},history:{}}
try{state=JSON.parse(localStorage.getItem(key))||state}catch{}
function persist(){
 try{localStorage.setItem(key,JSON.stringify(state))}catch{$('storage').textContent='Cannot save changes. Session only.'}
}
let feeds={},shared={},data=[],category='All',only=false,chosen=new Set(),rank=null,job=0,worker
if(location.hostname==='127.0.0.1'||location.hostname==='localhost'){
 for(const a of document.querySelectorAll('footer nav a'))a.href='https://karthikugge.github.io/maskman/'+a.getAttribute('href')
}
const direct=new Map()
const hosted=location.hostname==='karthikugge.github.io'
let useAPI=false,vectors={}
async function json(url,timeout=12000){
 const response=await fetch(url,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(timeout)})
 if(!response.ok)throw Error('Unavailable')
 return response.json()
}
function snapshotState(s){
 if(!s?.feeds||!s.history)throw Error('Invalid snapshot')
 feeds=s.feeds; shared=s.history; vectors=s.vectors||{}
}
async function checkPrices(){
 if(!hosted&&location.protocol!=='file:'){
  try{
   const snapshot=await json('api/tracker/prices',22000)
   snapshotState(snapshot)
   useAPI=snapshot.checked?.length===stores.length
   if(useAPI){
    for(const f of Object.values(feeds))f.live=true
    return
   }
  }catch{useAPI=false}
 }else if(hosted){
  // Scheduled commits can reach GitHub before the Pages build.
  try{
   const latest=await json('https://raw.githubusercontent.com/karthikugge/maskman/main/prices.json',5000)
   snapshotState(latest)
  }catch{}
 }
 for(const f of Object.values(feeds))f.live=false
 for(const result of await pollStores()){
  if(result.status==='fulfilled')feeds[result.value.store]={...result.value,live:true}
 }
}
const cats=['All',...stores.map(s=>s[0])]
const discount=p=>Math.round(100*(p.mrp-p.price)/p.mrp)
const reached=p=>p.live&&p.price<=state.targets[p.id]
const docs=p=>[p.name.toLowerCase().startsWith(p.store.toLowerCase())?'':p.store,p.name,p.info].join(' ').trim()
function combine(){
 data=[]
 for(const f of Object.values(feeds)){
  for(const item of f.items){
   const p={...item,time:f.time,live:!!f.live}
   if(state.saved[p.id])state.saved[p.id]=p
   state.history[p.id]=record(state.history[p.id],p.time,p.price)
   data.push(p)
  }
 }
 for(const [id,p] of Object.entries(state.saved))if(!data.some(x=>x.id===id))data.push(direct.get(id)||{...p,live:false,missing:true})
 persist()
 render()
}
async function refresh(){
 if($('refresh').disabled)return
 $('sync').classList.remove('fresh')
 $('refresh').disabled=true
 $('sync').textContent='Checking prices…'
 await checkPrices()
 direct.clear()
 const outside=Object.values(state.saved).filter(p=>!feeds[p.store]?.items.some(item=>item.id===p.id))
 for(let i=0;i<outside.length;i+=3){
  await Promise.allSettled(outside.slice(i,i+3).map(async p=>{
   const item=await fromLink(p.url)
   if(item.id!==p.id||!state.saved[item.id])return
   direct.set(item.id,item)
   state.saved[item.id]=item
   state.history[item.id]=record(state.history[item.id],item.time,item.price)
  }))
 }
 const fresh=Object.values(feeds).filter(f=>f.live).length
 $('sync').classList.toggle('fresh',fresh===3)
 combine()
 $('sync').textContent=(fresh===3?'3 stores checked':fresh+' of 3 stores checked')+' · '+new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})+(fresh<3?' · Other stores may show earlier prices or be unavailable.':'')
 $('refresh').disabled=false
}
async function init(){
 try{snapshotState(await json('prices.json',5000))}catch{}
 combine()
 await refresh()
 setInterval(()=>{if(!document.hidden)refresh()},15*60*1000)
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Object.values(feeds).some(f=>Date.now()-f.time>900000))refresh()})
}
function points(p){
 let series=shared[p.id]||[]
 for(const [time,price] of state.history[p.id]||[])series=record(series,time,price)
 return series
}
function render(){
 const terms=$('search').value.toLowerCase().trim().split(/\s+/)
 const max=$('budget').value===''?Infinity:Math.max(0,Number($('budget').value))
 const items=data.filter(p=>(only?state.saved[p.id]:!p.missing&&!direct.has(p.id))&&(category==='All'||category===p.store)&&p.price<=max&&(rank?rank.has(p.id):terms.every(t=>docs(p).toLowerCase().includes(t))))
 const sort={low:(a,b)=>a.price-b.price,high:(a,b)=>b.price-a.price,discount:(a,b)=>discount(b)-discount(a),save:(a,b)=>(b.mrp-b.price)-(a.mrp-a.price)}[$('sort').value]
 if(sort)items.sort(sort)
 else if(rank)items.sort((a,b)=>rank.get(b.id)-rank.get(a.id))
 else items.sort((a,b)=>Number(!!reached(b))-Number(!!reached(a))||Number(b.live)-Number(a.live))
 $('saved').textContent=(only?'♥':'♡')+' Saved ('+Object.keys(state.saved).length+')'
 $('saved').setAttribute('aria-pressed',only)
 $('allItems').hidden=!only
 for(const el of $('categories').children)el.setAttribute('aria-pressed',el.textContent===category)
 const hits=items.filter(reached).length
 $('count').textContent=items.length+(only?' saved':'')+(items.length===1?' product':' products')+(hits?' · '+hits+' at target':'')
 $('results').innerHTML=items.map(p=>`<article>
 <div class="art"><img src="${esc(p.image||'maskmannn.png')}" alt="" loading="lazy" referrerpolicy="no-referrer"><small>${p.store}</small>${discount(p)>0?'<b>−'+discount(p)+'%</b>':''}</div>
 <h3>${esc(p.name)}<span>${esc(p.info)}</span></h3>
 <div class="price">${money(p.price)} ${p.mrp>p.price?'<s>'+money(p.mrp)+'</s>':''}</div>
 <p>${p.live?p.store+' · '+new Date(p.time).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}):'Last seen · '+stamp(p.time)}${reached(p)?' · Target met!':state.targets[p.id]?' · Target '+money(state.targets[p.id]):''}</p>
 <div class="row"><button data-add="${p.id}" aria-label="Compare ${esc(p.name)}" aria-pressed="${chosen.has(p.id)}" ${p.missing?'disabled':''}>${chosen.has(p.id)?'✓ Added':'+ Compare'}</button><button data-save="${p.id}" aria-label="Save ${esc(p.name)}" aria-pressed="${!!state.saved[p.id]}">${state.saved[p.id]?'♥':'♡'}</button></div>
 <div class="row actions"><button data-track="${p.id}">History & alert</button><a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Store ↗</a></div></article>`).join('')||'<p>'+(only&&!Object.keys(state.saved).length?'Tap a heart to track a product.':data.length?'No matches. Try resetting the filters.':'No store data yet. Try refreshing.')+'</p>'
 chosen=new Set([...chosen].filter(id=>data.some(p=>p.id===id&&!p.missing)))
 $('tray').hidden=!chosen.size
 $('status').textContent=chosen.size===1?'Pick one more':chosen.size+' of 3 selected'
 $('compare').disabled=chosen.size<2
}
function reset(){
 category='All';only=false
 $('search').value=$('budget').value=''
 $('sort').value='default'
 cancelAI()
 render()
}
$('categories').innerHTML=cats.map(c=>`<button>${c}</button>`).join('')
$('categories').onclick=e=>{if(e.target.matches('button')){category=e.target.textContent;render()}}
$('saved').onclick=()=>{const next=!only;reset();only=next;render();$('categories').scrollIntoView()}
$('search').oninput=()=>{cancelAI();render()}
$('budget').oninput=()=>{if(rank||$('smart').disabled)cancelAI();render()}
$('sort').onchange=render
$('reset').onclick=reset
$('allItems').onclick=reset
$('refresh').onclick=refresh
$('clear').onclick=()=>{chosen.clear();render();$('count').tabIndex=-1;$('count').focus({preventScroll:true})}
$('results').onclick=e=>{
 const b=e.target.closest('button')
 if(!b)return
 if(b.dataset.track){showDetails(data.find(p=>p.id===b.dataset.track));return}
 const saving=b.hasAttribute('data-save'),id=b.dataset.save??b.dataset.add
 if(saving){
  if(state.saved[id]){delete state.saved[id];delete state.targets[id];direct.delete(id)}
  else state.saved[id]=data.find(p=>p.id===id)
  persist()
 }else if(chosen.has(id))chosen.delete(id)
 else if(chosen.size===3){$('status').textContent='Limit 3 · Remove one';return}
 else chosen.add(id)
 render()
 const next=document.querySelector('[data-'+(saving?'save':'add')+'="'+id+'"]')
 ;(next||$('saved')).focus({preventScroll:true})
}
$('compare').onclick=()=>{
 const list=data.filter(p=>chosen.has(p.id)).sort((a,b)=>a.price-b.price)
 $('comparison').innerHTML=list.map(p=>`<section><small>${p.store} · ${p.live?'Checked':'Last seen'} ${stamp(p.time)}</small><h3>${esc(p.name)}<span>${esc(p.info)}</span></h3><div class="price">${money(p.price)}</div><p>${p.price===list[0].price?'Lowest price':money(p.price-list[0].price)+' more'}</p><hr><div>Discount　${discount(p)}%<br>Save　${money(p.mrp-p.price)}<br><a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Visit store ↗</a></div><button data-remove="${p.id}">Remove</button></section>`).join('')
 if(!$('versus').open)$('versus').showModal()
}
$('comparison').onclick=e=>{
 if(!e.target.matches('button'))return
 chosen.delete(e.target.dataset.remove);render()
 if(chosen.size<2)$('versus').close()
 else{$('compare').click();$('versus').querySelector('button').focus()}
}
function showDetails(p){
 const a=points(p),values=a.map(x=>x[1])
 $('detail').innerHTML=`<small>${p.store} · ${p.live?'Checked':'Last seen'} ${stamp(p.time)}</small><h2 id="detailTitle">${esc(p.name)}</h2>
 <p>${esc(p.info)}</p>
 <div class="price">${money(p.price)} · <a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Visit store ↗</a></div>
 <h3>Price history</h3>
 <p>Lowest ${money(Math.min(...values))} · Highest ${money(Math.max(...values))}</p>
 <div class="points">${a.slice().reverse().map(([t,v])=>`<div class="row"><time>${stamp(t)}</time><b>${money(v)}</b></div>`).join('')}</div>
 <p>First check of each day and observed changes · Up to 90 entries</p>
 <form id="alert"><label for="goal">Target price (₹)</label><div class="row"><input type="number" min="1" step="0.01" required id="goal" value="${state.targets[p.id]||''}" placeholder="Enter amount"><button>Save alert</button></div></form>
 <p id="notice" role="status">${reached(p)?'Target met!':'Check Saved for alerts when you visit.'}</p>
 <button id="similar">✦ Find similar products with AI</button>`
 $('history').showModal()
 $('alert').onsubmit=e=>{
  e.preventDefault()
  state.saved[p.id]=p;state.targets[p.id]=Number($('goal').value)
  persist();render()
  $('notice').textContent=reached(p)?'Target met!':'Alert saved. Open Saved to check the price.'
 }
 $('similar').onclick=()=>{$('history').close();reset();searchAI(docs(p),p.id)}
}
const hint=$('message').textContent
function cancelAI(){
 job++;rank=null;$('message').textContent=hint;$('smart').disabled=false
}
async function searchAI(query,exclude){
 const limit=query.match(/(?:under|below|less than|up to|within|max)\s*(?:₹|rs\.?|inr)?\s*([0-9,]+(?:\.\d+)?)\s*(k)?\b/i)
 if(limit){
  $('budget').value=Number(limit[1].replaceAll(',',''))*(limit[2]?1000:1)
  query=query.replace(limit[0],'').trim()
 }
 if(!query||!data.length){$('message').textContent='Enter a product or use case once listings load.';return}
 if(limit)$('search').value=query
 const request=++job
 const cap=$('budget').value===''?Infinity:Number($('budget').value)
 const source=data.filter(p=>!p.missing&&p.id!==exclude&&(!only||state.saved[p.id]))
 if(!source.length){rank=new Map();$('message').textContent='No products match these filters.';$('smart').disabled=false;render();return}
 $('sort').value='default'
 $('smart').disabled=true
 $('message').textContent='Starting AI search…'
 $('message').scrollIntoView({block:'nearest'})
 const failed=()=>{
  if(request!==job)return
  $('message').textContent='AI couldn’t load. Check your connection or use keyword search.'
  $('smart').disabled=false
  worker?.terminate();worker=null
 }
 function finish(matches,mode){
  if(request!==job)return
  rank=matches
  $('smart').disabled=false
  $('message').textContent=(exclude?'Similar to '+query.split(' · ')[0]:'AI matches for “'+query+'”')+' · '+mode+' · Verify specifications with the store.'
  render()
 }
 if(useAPI&&!source.some(p=>direct.has(p.id))){
  try{
   const params=new URLSearchParams({q:query})
   if(Number.isFinite(cap))params.set('budget',cap)
   if(exclude)params.set('exclude',exclude)
   const result=await json('api/tracker/search?'+params,18000)
   finish(new Map(result.items.map(p=>[p.id,p.score])),'Server search')
   return
  }catch{if(request!==job)return}
 }
 try{
  worker??=new Worker('ai.js?v=2',{type:'module'})
  worker.onerror=failed
  worker.onmessage=({data:r})=>{
   if(request!==job||r.request!==request)return
   if(r.error)return failed()
   if(r.message){$('message').textContent=r.message;return}
   const best=Math.max(...r.scores.filter((_,i)=>source[i].price<=cap))
   const matches=new Map(source.map((p,i)=>[p.id,r.scores[i]]).filter(([,score])=>score>=Math.max(0.18,best-0.19)))
   finish(matches,r.indexed?'MiniLM · '+r.indexed+' pre-indexed listings':'MiniLM on device')
  }
  worker.postMessage({request,query,docs:source.map(docs),vectors})
 }catch{failed()}
}
$('smart').onclick=()=>searchAI($('search').value.trim())
$('search').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('smart').click()}
init()
