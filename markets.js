(function(scope){
 const names=['Amazon','Flipkart','Myntra']
 const roots=['amazon.in','flipkart.com','myntra.com']
 function search(merchant,term){
  const q=term.trim()
  if(!q)return 'https://www.'+roots[names.indexOf(merchant)]+'/'
  const value=encodeURIComponent(q)
  return merchant==='Amazon'?'https://www.amazon.in/s?k='+value:
   merchant==='Flipkart'?'https://www.flipkart.com/search?q='+value:
   'https://www.myntra.com/'+encodeURIComponent(q.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-|-$/g,''))
 }
 function identify(input){
  const u=new URL(input)
  const host=u.hostname.replace(/^(www|m)\./,'')
  const merchant=names[roots.indexOf(host)]
  if(!merchant||u.protocol!=='https:'||u.username||u.password||u.port||u.href.length>2048)throw Error('Use a full HTTPS Amazon.in, Flipkart or Myntra product link')
  const id=merchant==='Amazon'?u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([a-z0-9]{10})(?:\/|$)/i)?.[1]:
    merchant==='Flipkart'?(u.searchParams.get('pid')||u.pathname.match(/\/p\/(itm[a-z0-9]+)/i)?.[1]):
    u.pathname.match(/\/(\d{4,})(?:\/buy)?\/?$/i)?.[1]
  if(!id||!/^[a-z0-9_-]{4,80}$/i.test(id)||(merchant==='Flipkart'&&!/\/p\/itm/i.test(u.pathname)))throw Error('Paste the full product URL, not a search or shortened link')
  if([...u.searchParams.keys()].some(k=>/^(tag|affid|affextparam\d*|affiliate.*|clickid|subid|ascsubtag|utm_source)$/i.test(k)&&(!/^utm_source$/i.test(k)||/affil/i.test(u.searchParams.get(k)))))throw Error('Use the original untagged URL. Keep network links separate.')
  return {merchant,key:merchant+'-'+id.toUpperCase(),url:u.href,id}
 }
 scope.MaskMarkets={names,identify,search}
})(globalThis)
