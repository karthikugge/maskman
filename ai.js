let encoder
const cache=new Map()
onmessage=async({data:{query,docs,request,vectors}})=>{
 try{
  if(!encoder){
   postMessage({request,message:'Loading MiniLM for on-device search…'})
   const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1')
   env.allowLocalModels=false
   env.backends.onnx.wasm.numThreads=1
   encoder=await pipeline('feature-extraction','Xenova/all-MiniLM-L6-v2',{revision:'751bff37182d3f1213fa05d7196b954e230abad9',dtype:'q8',device:'wasm'})
  }
  let indexed=0
  for(const doc of docs){
   const packed=vectors[doc]
   if(typeof packed!=='string'||packed.length!==512)continue
   const bytes=Int8Array.from(atob(packed),c=>c.charCodeAt(0))
   const size=Math.hypot(...bytes)
   if(!size)continue
   cache.set(doc,Float32Array.from(bytes,n=>n/size))
   indexed++
  }
  const missing=[...new Set([query,...docs].filter(d=>!cache.has(d)))]
  for(let i=0;i<missing.length;i+=8){
   postMessage({request,message:'Reading product descriptions… '+i+' / '+missing.length})
   const batch=missing.slice(i,i+8)
   const result=await encoder(batch,{pooling:'mean',normalize:true})
   result.tolist().forEach((v,j)=>cache.set(batch[j],v))
   result.dispose?.()
  }
  const vector=cache.get(query)
  postMessage({request,indexed,scores:docs.map(d=>cache.get(d).reduce((s,v,i)=>s+v*vector[i],0))})
 }catch(e){postMessage({request,error:String(e)})}
}
