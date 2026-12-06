import { materialViews } from '../mcp/library-model.mjs';

export const prefixes={pose:'POSE',depth:'DEPTH',portrait:'PORTRAIT',expr:'EXPR',hair:'HAIR',costume:'OUTFIT',anime:'ANIME',dyn:'DYNASTY',scene:'SCENE',light:'LIGHT',prop:'PROP',furn:'FURN'};
// All assignments are retained, including deleted records. Never renumber a sorted list.
export function createIdRegistry(db){
  db.exec(`CREATE TABLE IF NOT EXISTS material_ids (identity TEXT PRIMARY KEY,uid TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS image_ids (identity TEXT PRIMARY KEY,uid TEXT UNIQUE NOT NULL,material_uid TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS id_sequences (prefix TEXT PRIMARY KEY,value INTEGER NOT NULL);`);
  const next=prefix=>{db.prepare('INSERT INTO id_sequences VALUES (?,1) ON CONFLICT(prefix) DO UPDATE SET value=value+1').run(prefix);return db.prepare('SELECT value FROM id_sequences WHERE prefix=?').get(prefix).value;};
  function decorate(library,item){
    const identity=item.private?'private:'+item.id:'builtin:'+library+':'+item.id;
    let uid=db.prepare('SELECT uid FROM material_ids WHERE identity=?').get(identity)?.uid;
    if(!uid){uid=prefixes[library]+'-'+String(next(prefixes[library])).padStart(6,'0');db.prepare('INSERT INTO material_ids VALUES (?,?)').run(identity,uid);}
    const views=materialViews(library,item);const images=new Map();
    for(const view of views){
      const image=view.image;
      // File identity preserves IDs when a private view label changes. Builtin filenames
      // are stable across CDN host changes and array order changes.
      const url=image.o||image.i||image.m||image.t;
      const key=new URL(url,'https://catalog.invalid/').pathname;
      const imageIdentity=identity+':'+key;
      let imageUid=db.prepare('SELECT uid FROM image_ids WHERE identity=?').get(imageIdentity)?.uid;
      if(!imageUid){
        const suffix=view.kind==='angle'?view.view_id.toUpperCase():view.kind==='image'?'DEFAULT':'V'+String(next(uid+':variant')).padStart(3,'0');
        const base=uid+'-'+suffix;imageUid=base;
        let collision=1;while(db.prepare('SELECT uid FROM image_ids WHERE uid=?').get(imageUid))imageUid=base+'-'+(++collision);
        db.prepare('INSERT INTO image_ids VALUES (?,?,?)').run(imageIdentity,imageUid,uid);
      }
      images.set(view.index,imageUid);
    }
    if(item.angles?.length)return {...item,material_uid:uid,angles:item.angles.map((image,index)=>({...image,image_uid:images.get(index)}))};
    return {...item,material_uid:uid,image_uid:images.get(0)};
  }
  function assign(library,items){db.exec('BEGIN IMMEDIATE');try{const result=items.map(item=>decorate(library,item));db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}}
  function paired(library,item){if(!['pose','depth'].includes(library)||item.private)return null;const other=library==='pose'?'depth':'pose';const row=db.prepare('SELECT uid FROM material_ids WHERE identity=?').get('builtin:'+other+':'+item.id);return row?{library:other,material_id:row.uid}:null;}
  return {assign,paired};
}
