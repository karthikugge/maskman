import { DatabaseSync } from 'node:sqlite'
import { PGlite } from '@electric-sql/pglite'
import { existsSync,mkdirSync,readFileSync,writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { once } from 'node:events'

const folder=join(homedir(),'.maskman')
mkdirSync(folder,{recursive:true,mode:0o700})
const marker=join(folder,'postgres.enabled'),dir=join(folder,'partners-pg')
if(process.env.MASKMAN_DATABASE_URL||existsSync(marker)||existsSync(dir))throw Error('Migration requires an unused local destination.')
const guard=createServer(socket=>socket.destroy())
guard.listen(Number(process.env.PORT||7870),'127.0.0.1')
await once(guard,'listening')
const source=join(folder,'partners.sqlite')
const sqlite=existsSync(source)?new DatabaseSync(source,{readOnly:true}):null
const dest=new PGlite(dir)
try{
 const ddl=readFileSync(new URL('schema.sql',import.meta.url),'utf8')
 await dest.exec(ddl)
 if(sqlite)await dest.transaction(async tx=>{
  for(const [,table] of ddl.matchAll(/CREATE TABLE IF NOT EXISTS (mm_\w+)/g)){
   const fields=sqlite.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name)
   if(!fields.length)continue
   const count=sqlite.prepare('SELECT count(*) as n FROM '+table).get().n
   for(let offset=0;offset<count;offset+=500){
    const rows=sqlite.prepare('SELECT * FROM '+table+' ORDER BY rowid LIMIT 500 OFFSET ?').all(offset)
    const values=rows.flatMap(r=>fields.map(f=>r[f]))
    let n=0
    const blocks=rows.map(()=>'('+fields.map(()=>'$'+(++n)).join(',')+')')
    await tx.query('INSERT INTO '+table+' ('+fields.join(',')+') VALUES '+blocks.join(','),values)
   }
   const stored=(await tx.query('SELECT COUNT(*) AS n FROM '+table)).rows[0].n
   if(Number(stored)!==count)throw Error('Count mismatch: '+table)
   console.log(table,count)
  }
 })
 await dest.exec('ANALYZE')
}finally{sqlite?.close();await dest.close();guard.close()}
writeFileSync(marker,'PGlite\n',{flag:'wx',mode:0o600})
console.log('PostgreSQL enabled. Original SQLite file preserved.')
