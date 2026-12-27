const marketBox=document.getElementById('marketBox')
const marketList=document.getElementById('marketList')
const marketState='maskman-ordinary-links-v1'
function shoppingLink(anchor,url){
 anchor.href=url
 anchor.target='_blank'
 anchor.rel='noopener noreferrer'
}
let bookmarks={}
try{bookmarks=JSON.parse(localStorage.getItem(marketState))||{}}catch{}
function updateMarket(){
 const q=$('search').value.trim()
 marketBox.replaceChildren()
 for(const m of MaskMarkets.names){
  const a=document.createElement('a')
  shoppingLink(a,MaskMarkets.search(m,q))
  a.textContent=m+' ↗'
  a.setAttribute('aria-label',(q?'Search '+m+' for '+q:'Visit '+m))
  marketBox.append(a)
 }
 marketList.replaceChildren()
 for(const item of Object.values(bookmarks)){
  let link
  try{link=MaskMarkets.identify(item.url)}catch{continue}
  const row=document.createElement('div'),a=document.createElement('a'),b=document.createElement('button')
  row.className='row'
  shoppingLink(a,link.url)
  a.textContent=link.merchant+' · '+link.id+' ↗'
  b.textContent='Remove';b.onclick=()=>{delete bookmarks[link.key];saveBookmarks();updateMarket()}
  row.append(a,b);marketList.append(row)
 }
 $('marketTotal').textContent=Object.keys(bookmarks).length?' · '+Object.keys(bookmarks).length+' bookmarked':''
}
function saveBookmarks(){
 try{localStorage.setItem(marketState,JSON.stringify(bookmarks))}catch{$('marketNotice').textContent='Bookmarks are available for this session only.'}
}
$('marketForm').onsubmit=e=>{
 e.preventDefault()
 try{
  const item=MaskMarkets.identify($('marketURL').value.trim())
  $('marketNotice').textContent=bookmarks[item.key]?'Already bookmarked.':'Saved in this browser.'
  bookmarks[item.key]=item;saveBookmarks();updateMarket();$('marketURL').value=''
 }catch{$('marketNotice').textContent='Use a full, untagged Amazon.in, Flipkart or Myntra product URL.'}
}
$('search').addEventListener('input',updateMarket)
$('smart').addEventListener('click',updateMarket)
$('reset').addEventListener('click',updateMarket)
$('saved').addEventListener('click',updateMarket)
$('allItems').addEventListener('click',updateMarket)
updateMarket()
if(document.body.hasAttribute('data-partner')){
 fetch('/offers.json').then(r=>r.ok?r.json():[]).then(offers=>{
  if(!offers.length)return
  const section=document.createElement('section'),title=document.createElement('h2')
  section.className='market';title.textContent='From the partner desk';section.append(title)
  for(const p of offers){
   const a=document.createElement('a'),line=document.createElement('p')
   if(new URL(p.url).protocol!=='https:')continue
   a.href=p.url;a.rel='noopener noreferrer'+(p.affiliate?' sponsored':'');a.target='_blank'
   a.textContent=p.title+' ↗'
   a.onclick=()=>navigator.sendBeacon('/click',JSON.stringify({id:p.id}))
   line.textContent=p.text.replace(p.url,'');line.append(' ',a);section.append(line)
  }
  marketBox.closest('section').after(section)
 }).catch(()=>{})
}
