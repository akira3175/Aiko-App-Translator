// The desktop deployer appends STATIC with the bundled Reader files.
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const json=(value,status=200)=>Response.json(value,{status,headers});
const fail=(error,status=400)=>json({error},status);
const random=()=>crypto.randomUUID().replaceAll('-','');
async function digest(value){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(request.method==='GET'&&Object.hasOwn(STATIC,url.pathname)){
      const [type,body]=STATIC[url.pathname];
      const content=type==='image/png'?Uint8Array.from(atob(body),c=>c.charCodeAt(0)):body;
      return new Response(content,{headers:{...headers,'Content-Type':type,
        'Content-Security-Policy':"default-src 'self'; connect-src 'self' https://raw.githubusercontent.com/akira3175/Aiko-App-Translator/main/web/assets/favicon-48.png; img-src 'self' blob: data: https:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'"}});
    }
    if(request.method!=='POST'||url.pathname!=='/sync')return fail('Không tìm thấy',404);
    if(request.headers.has('Origin')&&request.headers.get('Origin')!==url.origin)return fail('Khác nguồn',403);
    try{
      const binary=request.headers.get('Content-Type')==='application/octet-stream';
      const data=binary?{action:'upload',book:request.headers.get('X-Book'),hash:request.headers.get('X-Hash')}:await request.json();
      const {action,book,name}=data;
      const library=book==='library';
      if(typeof book!=='string'||(!library&&!/^[a-f0-9]{32}$/.test(book)))return fail('Truyện không hợp lệ');
      if(library&&!['join','pair','devices','revoke','register','library','allDevices','revokeAll','checkAccess'].includes(action))return fail('Thao tác thư viện không hợp lệ');
      const sql=(q,...args)=>args.length?env.DB.prepare(q).bind(...args):env.DB.prepare(q);
      const now=Date.now();
      if(action==='join'){
        if(typeof data.code!=='string'||data.code.length!==32)return fail('Mã không hợp lệ');
        const token=random()+random(),code=await digest(data.code);
        const [added]=await env.DB.batch([
          sql('INSERT INTO devices SELECT ?,book,?,?,? FROM invites WHERE code=? AND book=? AND expires>?',
            random(),String(data.label||'Điện thoại').slice(0,60),await digest(token),now,code,book,now),
          sql('DELETE FROM invites WHERE code=? AND book=?',code,book)
        ]);
        if(!added.meta.changes)return fail('Mã đã dùng hoặc hết hạn. Hãy tạo QR mới.',403);
        return json({token});
      }
      const token=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
      if(!token)return fail('Chưa kết nối',401);
      const owner=token===env.OWNER;
      let device;
      if(!owner){
        device=await sql('SELECT d.id,d.book,a.seen FROM devices d LEFT JOIN reader_activity a ON a.device=d.id WHERE d.token=?',await digest(token)).first();
        if(!device)return json({revoked:true,error:'Thiết bị đã bị thu hồi quyền.'},403);
        if(device.book!==book&&(device.book!=='library'||!await sql('SELECT book FROM reader_books WHERE book=? AND NOT EXISTS (SELECT 1 FROM reader_blocks WHERE device=? AND book=?)',book,device.id,book).first()))
          return json({revoked:true,error:'Quyền truy cập truyện này đã bị thu hồi.'},403);
        if(!device.seen||now-device.seen>=60000)
          await sql('INSERT OR REPLACE INTO reader_activity SELECT id,? FROM devices WHERE id=?',now,device.id).run();
      }
      if(action==='checkAccess')return json({ok:true});
      if(action==='register'){
        if(!owner||!library)return fail('Chỉ PC được thêm truyện.',403);
        if(!Array.isArray(data.items)||!data.items.length||data.items.length>40||
          data.items.some(x=>!x||typeof x.book!=='string'||!/^[a-f0-9]{32}$/.test(x.book)||typeof x.title!=='string'||x.title.length>256))
          return fail('Danh sách truyện không hợp lệ');
        const values=data.items.map(()=>'(?,?)').join(',');
        await sql('INSERT INTO reader_books(book,title) VALUES '+values+' ON CONFLICT(book) DO UPDATE SET title=excluded.title',
          ...data.items.flatMap(item=>[item.book,item.title])).run();
        return json({ok:true});
      }
      if(action==='library'){
        if(!library)return fail('Cần quyền toàn thư viện.',403);
        const items=(await sql('SELECT b.book,b.title,(SELECT count(*) FROM chapters c WHERE c.book=b.book) AS total FROM reader_books b WHERE b.book>? AND NOT EXISTS (SELECT 1 FROM reader_blocks r WHERE r.device=? AND r.book=b.book) ORDER BY b.book LIMIT 250',data.after||'',device?.id||'').all()).results;
        return json({items});
      }
      const prefix=book+'/images/';
      if(action==='upload'){
        if(!owner||!binary)return fail('Không có quyền',403);
        const length=Number(request.headers.get('Content-Length'));
        if(!length||length>32*1024*1024)return fail('Ảnh vượt giới hạn 32 MB');
        const bytes=await request.arrayBuffer();
        const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
        if(hash!==data.hash)return fail('Dữ liệu ảnh không khớp');
        await env.BOOKS.put(prefix+hash,bytes);
        return json({ok:true});
      }
      if(action==='publishImages'){
        if(!owner)return fail('Không có quyền',403);
        if(!Array.isArray(data.items))return fail('Danh sách ảnh không hợp lệ');
        await env.BOOKS.put(prefix+'index',JSON.stringify(data.items));
        return json({ok:true});
      }
      if(action==='images'||action==='image'||action==='cover'){
        const index=await env.BOOKS.get(prefix+'index');
        const items=index?await index.json():[];
        if(action==='cover'){
          const cover=items.find(x=>/(?:cover|bia|bìa)/i.test(x.name))||items[0];
          return json({cover:cover||null});
        }
        if(action==='images')return json({items});
        const item=items.find(x=>x.hash===data.hash&&x.name===name&&!x.url);
        if(!item||!/^[a-f0-9]{64}$/.test(item.hash))return fail('Không tìm thấy ảnh',404);
        const file=await env.BOOKS.get(prefix+item.hash);
        if(!file)return fail('Không tìm thấy ảnh',404);
        return new Response(file.body,{headers:{...headers,'Content-Type':item.mime,'Content-Security-Policy':"default-src 'none'; sandbox"}});
      }
      if(owner&&action==='pair'){
        const code=random();
        await sql('DELETE FROM invites WHERE book=? OR expires<=?',book,now).run();
        await sql('INSERT INTO invites VALUES(?,?,?)',await digest(code),book,now+300000).run();
        return json({code});
      }
      if(action==='allDevices'||action==='revokeAll'){
        if(!owner)return fail('Chỉ PC được quản lý thiết bị.',403);
        if(action==='allDevices'&&library)return json({items:(await sql('SELECT d.id,d.book,d.label,d.created,a.seen FROM devices d LEFT JOIN reader_activity a ON a.device=d.id ORDER BY coalesce(a.seen,d.created) DESC').all()).results});
        if(action!=='revokeAll'||data.confirm!==book)return fail('Thiếu xác nhận');
        await env.DB.batch(library?[sql('DELETE FROM invites'),sql('DELETE FROM devices')]:[
          sql("DELETE FROM invites WHERE book IN (?, 'library')",book),
          sql('DELETE FROM devices WHERE book=?',book),
          sql("INSERT OR IGNORE INTO reader_blocks SELECT id,? FROM devices WHERE book='library'",book)
        ]);
        return json({ok:true});
      }
      if(owner&&action==='devices')return json({items:(await sql('SELECT d.id,d.label,d.created,a.seen FROM devices d LEFT JOIN reader_activity a ON a.device=d.id WHERE d.book=? ORDER BY d.created DESC',book).all()).results});
      if(owner&&action==='revoke'){
        await sql('DELETE FROM devices WHERE id=? AND book=?',data.id,book).run();
        return json({ok:true});
      }
      if(action==='list'){
        const items=(await sql('SELECT name,title,rev FROM chapters WHERE book=? AND name>? ORDER BY name LIMIT 500',book,data.after||'').all()).results;
        return json({items});
      }
      if(typeof name!=='string'||!name.endsWith('.md')||/[\\/]/.test(name)||name.length>255)return fail('Tên chương không hợp lệ');
      const head=await sql('SELECT rev FROM chapters WHERE book=? AND name=?',book,name).first();
      const rev=head?.rev||'';
      const load=async()=>{
        const obj=await env.BOOKS.get(book+'/'+rev);
        if(!obj)throw Error('Missing revision');
        return obj.json();
      };
      if(action==='get'&&rev)return json({...await load(),rev});
      if(action!=='save'||(!owner&&!rev))return fail('Không có quyền',403);
      if(data.base!==rev)return fail('Chương đã thay đổi. Cần đối chiếu lại.',409);
      const text=data.text,raw=owner?data.raw:(await load()).raw;
      if(typeof text!=='string'||typeof raw!=='string'||!text.trim()||text.length+raw.length>4000000)return fail('Nội dung trống hoặc quá lớn');
      const next=random(),title=text.split('\n',1)[0].replace(/^#+\s*/,'').slice(0,160)||name;
      await env.BOOKS.put(book+'/'+next,JSON.stringify({text,raw}));
      const saved=rev?await sql('UPDATE chapters SET rev=?,title=? WHERE book=? AND name=? AND rev=?',next,title,book,name,rev).run():
        await sql('INSERT OR IGNORE INTO chapters VALUES(?,?,?,?)',book,name,next,title).run();
      if(!saved.meta.changes){
        await env.BOOKS.delete(book+'/'+next);
        return fail('Có phiên bản mới. Cần đối chiếu lại.',409);
      }
      if(rev)await env.BOOKS.delete(book+'/'+rev).catch(()=>{});
      return json({rev:next});
    }catch{return fail('Không xử lý được yêu cầu đồng bộ. Hãy thử lại.',500);}
  }
};
