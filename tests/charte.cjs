// Séances, Progrès, Exercices et note d'exercice, sur une fausse base.
// SUPABASE_JS=/chemin/sb.mjs node tests/charte.cjs
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'..'),PORT=8131,U='00000000-0000-4000-8000-000000000001';
const jour=n=>{const d=new Date();d.setDate(d.getDate()-n);return d.toLocaleDateString('sv')};
const T={profils:[{user_id:U,prenom:'A',frequence:3,poids_kg:80}],historique_poids:[{user_id:U,date:jour(20),poids_kg:82},{user_id:U,date:jour(1),poids_kg:80.5}],seances:[],series:[]};
// Trois séances de poussée récentes : le haut du corps et la poussée dominent.
[0,1,2].forEach(n=>{T.seances.push({id:'s'+n,user_id:U,nom:'Push '+n,date:jour(n),duree_minutes:50,muscles_travailles:['Pectoraux','Triceps']});
 for(let i=1;i<=4;i++)T.series.push({id:`${n}${i}`,user_id:U,seance_id:'s'+n,exercice_nom:i<3?'Développé couché':'Planche',numero_serie:i<3?i:i-2,poids_kg:i<3?80:null,repetitions:i<3?8:null,duree_s:i<3?null:60,type_serie:i==1?'echauffement':'normale',temps_repos_s:120,created_at:new Date(Date.now()-n*864e5-(10-i)*1000).toISOString()})});
const srv=http.createServer((q,r)=>{let p=q.url.split('?')[0];if(p=='/')p='/index.html';const f=path.join(ROOT,p);if(!fs.existsSync(f)){r.writeHead(404);return r.end()}
 r.writeHead(200,{'content-type':{'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.json':'application/json'}[path.extname(f)]||'application/octet-stream'});r.end(fs.readFileSync(f))}).listen(PORT);
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url'),jwt=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:U,exp:4e9,role:'authenticated'})+'.c2ln';
const user={id:U,email:'t@t.fr',aud:'authenticated',user_metadata:{prenom:'A'}};
async function route(rt){const rq=rt.request(),u=new URL(rq.url()),M=rq.method();
 if(u.host=='127.0.0.1:'+PORT)return rt.continue();
 if(u.host.includes('jsdelivr')&&u.pathname.includes('supabase'))return rt.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:fs.readFileSync(process.env.SUPABASE_JS)});
 if(!u.host.includes('supabase.co'))return rt.abort();
 const ok=(b,s=200)=>rt.fulfill({status:s,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'},contentType:'application/json',body:JSON.stringify(b)});
 if(M=='OPTIONS')return ok({});if(u.pathname.includes('/auth/'))return ok(user);if(u.pathname.includes('/rpc/'))return ok([]);
 const rows=T[u.pathname.split('/').pop()]??=[],F={eq:(a,b)=>String(a)==b,neq:(a,b)=>a!=b,gt:(a,b)=>+a>+b,gte:(a,b)=>a>=b};
 const one=(rq.headers().accept||'').includes('object');
 if(M=='POST'){const b=[].concat(rq.postDataJSON()).map(x=>({id:'n'+Math.random(),created_at:new Date().toISOString(),...x}));rows.push(...b);return ok(one?b[0]:b,201)}
 if(M!='GET')return ok([]);
 let r=rows.filter(x=>[...u.searchParams].every(([k,v])=>{const m=v.match(/^(eq|neq|gt|gte)\.(.*)$/);return v=='is.null'?x[k]==null:!m||F[m[1]](x[k],m[2])}));
 const [c,sens]=(u.searchParams.get('order')||'').split(',')[0].split('.');if(c)r.sort((a,b)=>(a[c]>b[c]?1:-1)*(sens=='desc'?-1:1));
 const l=+u.searchParams.get('limit');if(l)r=r.slice(+u.searchParams.get('offset')||0,(+u.searchParams.get('offset')||0)+l);
 return one?(r.length?ok(r[0]):ok({code:'PGRST116'},406)):ok(r)}
let ko=0;const ck=(n,c,d='')=>{if(!c)ko++;console.log((c?'OK ':'KO ')+n,c?'':d)};
(async()=>{const br=await chromium.launch(),c=await br.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});await c.route('**/*',route);
 await c.addInitScript(([k,s,U])=>{localStorage.setItem(k,s);localStorage.setItem('onboarding_done_'+U,'true');localStorage.setItem('forme_stats_periode','annee')},['sb-ytkrjraoqmroankhidip-auth-token',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:4e9,expires_in:1e9,token_type:'bearer',user}),U]);
 const p=await c.newPage(),errs=[];p.setDefaultTimeout(4000);p.on('pageerror',e=>errs.push(String(e)));
 await p.goto(`http://127.0.0.1:${PORT}/`);await p.waitForTimeout(900);
 const va=async h=>{await p.evaluate(h=>location.hash=h,h);await p.waitForTimeout(600)};

 // Équilibre : règles de calcul, sans dépendre de la date du jour.
 const eq=await p.evaluate(async()=>{const m=await import('/js/equilibre.js');const b=[{nom:'DC',groupe:'Poitrine',muscles:['Pectoraux','Triceps']},{nom:'Course',groupe:'Cardio',muscles:['Jambes']},{nom:'Row',groupe:'Dos',muscles:['Grand dorsal']},{nom:'Oiseau',groupe:'Épaules',muscles:['Deltoïdes postérieurs']}];
  return {c:m.comptesParMuscle([{nom:'DC',series:4},{nom:'Course',series:9},{nom:'Inconnu',series:3}],b),eg:m.equilibres([['Pectoraux',5],['Grand dorsal',4],['Deltoïdes postérieurs',1]]).find(x=>x.a=='Pousser'),vide:m.equilibres([])}});
 ck('séries par muscle, cardio exclu',JSON.stringify(eq.c)=='[["Pectoraux",4],["Triceps",2]]',JSON.stringify(eq.c));
 ck('arrière d’épaule compté en tirage',eq.eg.part==50&&eq.eg.ecart===0&&eq.vide.length==0,JSON.stringify(eq));

 await va('exercices');const n0=await p.locator('#exo-list .list-item').count();
 for(const [zone,nom,dx] of [['b-gluteal','Fessiers',.3],['f-chest','Pectoraux',.25],['f-biceps','Biceps',-.35]]){const g=await p.locator(`.corps-touch g[data-zone=${zone}]`).boundingBox();await p.mouse.click(g.x+(dx<0?-6:g.width*dx),g.y+g.height*.5);await p.waitForTimeout(100);ck('muscle touché : '+nom,(await p.innerText('#exo-titre')).startsWith(nom+' :'),await p.innerText('#exo-titre'))}
 ck('liste filtrée',await p.locator('#exo-list .list-item').count()<n0);await p.click('#exo-tout');ck('tout voir',await p.locator('#exo-list .list-item').count()==n0);
 await p.click('.chip[data-groupe=Jambes]');ck('groupe coloré sur le corps',/color-primary/.test(await p.getAttribute('.corps-touch g[data-zone=f-quadriceps]','style')));

 await va('stats');const res=await p.innerText('#stats-content');
 const memeAnnee=jour(2).slice(0,4)==jour(0).slice(0,4);
 ck('déséquilibre annoncé',!memeAnnee||/pousses plus|prend de l’avance/.test(await p.innerText('.corps-titre >> visible=true')),res.slice(0,200));

 await va('profil');ck('écart de poids',/−1,5 kg/.test(await p.innerText('#page-profil')),await p.innerText('#page-profil'));

 await va('seances');ck('un corps par séance',await p.locator('#page-seances .mini-corps').count()==3);ck('titre daté',/aujourd’hui/.test(await p.innerText('#seances-titre')));
 await p.click('[data-seance-id=s1]');await p.waitForTimeout(400);await p.click('#btn-refaire');await p.waitForTimeout(1200);
 const ex=await p.evaluate(()=>JSON.parse(localStorage[Object.keys(localStorage).find(k=>k.startsWith('forme_active_seance'))]).exercices);
 ck('refaire : exercices et types',ex.map(e=>e.nom+e.type_metrique).join()=='Développé couchékg_reps,Plancheisometrique',JSON.stringify(ex.map(e=>[e.nom,e.type_metrique])));
 ck('refaire : séries, rien de validé',ex[0]?.sets.map(s=>s.type+s.poids+'x'+s.reps).join()=='echauffement80x8,normale80x8'&&ex[1]?.sets[0].duree==60&&!ex.some(e=>e.sets.some(s=>s.done)),JSON.stringify(ex.map(e=>e.sets)));
 ck('refaire : nouvelle séance du jour',T.seances.length==4&&T.seances[3].nom=='Push 1'&&T.seances[3].date==jour(0));

 await p.click('[data-action=note-exo]');await p.fill('#note-exo','Siège 4 <b>x</b>');await p.click('#btn-note-ok');ck('note affichée et échappée',await p.innerText('.focus-note')=='Siège 4 <b>x</b>');
 await p.reload();await p.waitForTimeout(900);await va('seances');ck('note gardée',await p.isVisible('.focus-note'));
 await p.click('.focus-note');await p.fill('#note-exo','');await p.click('#btn-note-ok');ck('note effacée',!await p.locator('.focus-note').count());
 const bas=await p.evaluate(()=>document.querySelector('.focus-dock-main').getBoundingClientRect().bottom<=innerHeight);ck('« Valider » visible sans défiler',bas);
 ck('pas d’erreur JS',!errs.length,errs.join('|'));
 console.log(ko?ko+' échec(s)':'tout passe');await br.close();srv.close();process.exit(ko?1:0)})().catch(e=>{console.log('ARRET',e.message.slice(0,900));process.exit(1)});
