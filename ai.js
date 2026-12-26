let encoder
const cache=new Map()
onmessage=async({data:{query,docs,request}})=>{
 try{
  if(!encoder){
   postMessage({request,message:'Loading MiniLM for on-device search…'})
   const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1')
   env.allowLocalModels=false
   env.backends.onnx.wasm.numThreads=1
   encoder=await pipeline('feature-extraction','Xenova/all-MiniLM-L6-v2',{dtype:'q8',device:'wasm'})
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
  postMessage({request,scores:docs.map(d=>cache.get(d).reduce((s,v,i)=>s+v*vector[i],0))})
 }catch(e){postMessage({request,error:String(e)})}
}
