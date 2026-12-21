import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
const db=new DatabaseSync(':memory:');
db.exec(readFileSync('cloudflare/reader/schema.sql','utf8'));
const bucket=new Map();
const env={OWNER:'a'.repeat(64),BOOKS:{
  put:async(k,v)=>bucket.set(k,v),delete:async k=>bucket.delete(k),
  get:async k=>bucket.has(k)?{json:()=>JSON.parse(bucket.get(k)),body:bucket.get(k)}:null
},DB:{batch:statements=>statements.map(s=>s.run()),prepare:q=>({run:()=>db.prepare(q).run(),all:()=>({results:db.prepare(q).all()}),bind:(...args)=>({
  first:()=>db.prepare(q).get(...args),all:()=>({results:db.prepare(q).all(...args)}),
  run:()=>({meta:db.prepare(q).run(...args)})
})})}};
const worker=(await import(process.argv[2])).default;
const server=createServer(async(req,res)=>{
  const parts=[];
  for await(const data of req)parts.push(data);
  const request=new Request('http://'+req.headers.host+req.url,{method:req.method,headers:req.headers,body:parts.length?Buffer.concat(parts):undefined});
  const reply=await worker.fetch(request,env);
  res.writeHead(reply.status,Object.fromEntries(reply.headers));
  res.end(Buffer.from(await reply.arrayBuffer()));
});
server.listen(0,'127.0.0.1',()=>console.log(server.address().port));
