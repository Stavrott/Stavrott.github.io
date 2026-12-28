const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path');
const PART=process.argv[2],PORT=8120+'ABCD'.indexOf(PART);const ROOT=path.join(__dirname,'..'),X='<img src=x onerror=window.__xss=1>',U='00000000-0000-4000-8000-000000000001';
const T={profils:[{id:1,user_id:U,prenom:X,frequence:3,poids_kg:80}],seances:[],series:[],programmes:[],nutrition:[],objectifs_nutrition:[],exercices_custom:[{id:'c1',user_id:U,nom:X,groupe:X,materiel:X,muscles:[X],type_metrique:'kg_reps',description:X}],historique_poids:[],routines:[],programmes_assignes:[],push_subscriptions:[]};
const P={id:'p1',user_id:U,nom:X,description:X,structure:[{nom:X,exercices:[{nom:'Squat',type_metrique:'kg_reps',repos_inter:90,uid:'"><img src=x onerror=window.__xss=1>',series:[{uid:'a',poids:20,reps:10,repos:X,type:'echauffement'},{uid:'b',poids:X,reps:5,repos:90}]}]}]};
T.programmes.push(P);
let slow=0,down=false,lose=false,reject=false,log=[],pw=null,push=[];
const srv=http.createServer((q,r)=>{let p=q.url.split('?')[0];if(p=='/')p='/index.html';const f=path.join(ROOT,p);if(!fs.existsSync(f)){r.writeHead(404);return r.end()}
 r.writeHead(200,{'content-type':{'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.json':'application/json'}[path.extname(f)]||'application/octet-stream'});r.end(fs.readFileSync(f))}).listen(+PORT);
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:U,exp:4e9,role:'authenticated'})+'.c2ln';
const user={id:U,email:'t@t.fr',aud:'authenticated',user_metadata:{prenom:X}};
async function route(rt){const rq=rt.request(),u=new URL(rq.url());
 if(u.host=='127.0.0.1:'+PORT)return rt.continue();
 if(u.host.includes('jsdelivr'))return rt.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:fs.readFileSync(process.env.SUPABASE_JS)});
 if(!u.host.includes('supabase.co'))return rt.abort();
 const h={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
 const ok=(b,s=200)=>rt.fulfill({status:s,headers:h,contentType:'application/json',body:JSON.stringify(b)});
 if(rq.method()=='OPTIONS')return ok({});
 if(slow)await new Promise(r=>setTimeout(r,slow));if(down)return rt.abort();
 if(u.pathname.includes('/auth/')){if(rq.method()=='PUT'){pw=rq.postDataJSON().password;}if(u.pathname.endsWith('/signup'))return ok({...user,id:U});return ok(user)}
 if(u.pathname.includes('/functions/')){const id='n'+push.length;push.push(rq.method()+' '+(rq.postData()||''));return ok({ok:true,id})}
 if(u.pathname.includes('/rpc/'))return ok([]);
 const t=u.pathname.split('/').pop();const rows=T[t]||[];const m=x=>[...u.searchParams].every(([k,v])=>{if(v.startsWith('eq.'))return String(x[k])==v.slice(3);if(v.startsWith('neq.'))return x[k]!=v.slice(4);if(v.startsWith('gt.'))return Number(x[k])>Number(v.slice(3));if(v=='is.null')return x[k]==null;return true});
 const one=(rq.headers().accept||'').includes('object');const M=rq.method();
 if(M!='GET')log.push(M+' '+t);
 if(M=='GET'||M=='HEAD'){let r=rows.filter(m);if(one)return r.length?ok(r[0]):ok({code:'PGRST116',message:'0'},406);return rt.fulfill({status:200,headers:{...h,'content-range':'0-0/'+r.length,'access-control-expose-headers':'content-range'},contentType:'application/json',body:JSON.stringify(r)})}
 if(reject&&t=='series'&&M=='POST')return ok({code:'23514',message:'refus test'},400);
 if(M=='POST'){let b=rq.postDataJSON();b=Array.isArray(b)?b:[b];const out=b.map(x=>{const ex=rows.find(y=>(x.id&&y.id==x.id)||(t=='profils'&&y.user_id==x.user_id));if(ex){if((rq.headers().prefer||'').includes('merge'))return Object.assign(ex,x);return ex}const n={id:x.id||'r'+Math.random(),created_at:new Date().toISOString(),type_serie:'normale',duree_minutes:null,...x};rows.push(n);return n});
  if(lose)return rt.abort();return ok(one?out[0]:out,201)}
 if(M=='PATCH'){const r=rows.filter(m);r.forEach(x=>Object.assign(x,rq.postDataJSON()));return ok(one?r[0]:r)}
 if(M=='DELETE'){T[t]=rows.filter(x=>!m(x));return ok([])}}
let ko=0;const ck=(n,c,d='')=>{if(!c)ko++;console.log((c?'OK ':'KO ')+n,c?'':d)};
(async()=>{const br=await chromium.launch();
 async function ouvre(hash='',logged=true){const c=await br.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});await c.route('**/*',route);
  if(logged)await c.addInitScript(([k,s,U])=>{localStorage.setItem(k,s);localStorage.setItem('onboarding_done_'+U,'true')},['sb-ytkrjraoqmroankhidip-auth-token',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:4e9,expires_in:1e9,token_type:'bearer',user}),U]);
  const p=await c.newPage();p.setDefaultTimeout(4000);p.errs=[];p.on('pageerror',e=>p.errs.push(String(e)));p.on('console',m=>{if(m.type()=='error'&&!/Failed to load|push\]/.test(m.text()))p.errs.push(m.text())});await p.goto('http://127.0.0.1:'+PORT+'/'+hash);await p.waitForTimeout(1200);return p}
 let p;if(PART=='A'){
 // 1 inscription + récupération
 p=await ouvre('',false);await p.click('[data-tab=register]');await p.fill('#register-name','A');await p.fill('#register-email','a@b.fr');await p.fill('#register-password','secret1');await p.click('#register-form button[type=submit]');await p.waitForTimeout(500);
 ck('message inscription visible',await p.isVisible('#auth-success'));
 p=await ouvre('#error=access_denied&error_code=otp_expired',false);ck('lien expiré signalé',/expiré/.test(await p.textContent('#auth-error'))&&await p.isVisible('#auth-error'));
 const c2=await br.newContext({viewport:{width:390,height:844}});await c2.route('**/*',route);await c2.addInitScript(U=>localStorage.setItem('onboarding_done_'+U,'true'),U);p=await c2.newPage();p.setDefaultTimeout(4000);
 await p.goto(`http://127.0.0.1:${PORT}/#access_token=${jwt}&refresh_token=r&expires_in=3600&token_type=bearer&type=recovery`);await p.waitForTimeout(1200);
 ck('écran nouveau mot de passe',await p.isVisible('#newpass-form')&&!await p.isVisible('#main-app'));await p.screenshot({path:__dirname+'/newpass.png'});
 await p.fill('#newpass-password','nouveau1');await p.fill('#newpass-confirm','autre123');await p.click('#newpass-form button');ck('mots de passe différents',/différents/.test(await p.textContent('#auth-error')));
 await p.fill('#newpass-confirm','nouveau1');await p.click('#newpass-form button');await p.waitForTimeout(800);ck('mot de passe envoyé puis appli ouverte',pw=='nouveau1'&&await p.isVisible('#main-app'),pw);
 // 2 parcours XSS
 T.seances.push({id:'s0',user_id:U,nom:X,date:'2026-12-01',duree_minutes:40,muscles_travailles:[X],notes:X});T.nutrition.push({id:'n0',user_id:U,nom:X,date:new Date().toLocaleDateString('sv'),calories:1});T.series.push({id:'z0',seance_id:'s0',user_id:U,exercice_nom:X,numero_serie:1,poids_kg:10,repetitions:10,type_serie:'normale',created_at:'2026-12-01T10:00:00Z'});
 p=await ouvre();for(const h of ['seances','programmes','stats','nutrition','exercices','profil','home']){await p.evaluate(h=>location.hash=h,h);await p.waitForTimeout(500)}
 await p.evaluate(()=>location.hash='stats');await p.waitForTimeout(300);await p.click('[data-tab=records]');await p.waitForTimeout(500);
 await p.evaluate(()=>location.hash='seances');await p.waitForTimeout(500);await p.click('[data-seance-id=s0]');await p.waitForTimeout(500);await p.click('#modal-close');await p.click('[data-tab=calendrier]');await p.waitForTimeout(300);
 await p.evaluate(()=>location.hash='exercices');await p.waitForTimeout(400);await p.click('[data-tab=mes]');await p.waitForTimeout(300);await p.click('#custom-exo-list [data-exo-idx]');await p.waitForTimeout(500);await p.click('#modal-close');
 await p.evaluate(()=>location.hash='programmes');await p.waitForTimeout(500);await p.click('[data-action=view-day]');await p.waitForTimeout(500);await p.click('#rv-edit');await p.waitForTimeout(400);await p.click('#rb-add-exo');await p.waitForTimeout(400);
 ck('structure piégée neutralisée',(await p.evaluate(async X=>{const m=await import('/pages/programmes.js');const j=m.normalizeStructure([{nom:{a:1},exercices:[{nom:5,series:{length:X},repos_inter:null},{nom:'a',type_metrique:'__proto__',series:[{poids:X,reps:'8',type:'echauffement'}]}]},7,null]);return JSON.stringify([m.normalizeStructure({length:X}),j])},X)).includes('<img')===false);ck('aucune exécution XSS',!await p.evaluate(()=>window.__xss));await p.click('#rp-close');
 // 3 échauffement conservé
 P.structure[0].nom='Jambes';P.structure[0].exercices[0].series[1].poids=100;await p.click('#rb-save');await p.waitForTimeout(500);ck('type échauffement conservé',T.programmes[0].structure[0].exercices[0].series[0].type=='echauffement');
 ck('pas d’erreur JS (écrans)',!p.errs.length,p.errs.join('|'));
 }if(PART=='D'){
  const X2='Développé couché',S=(id,se,n,kg,r,at,ty='normale',nom='Squat')=>({id,user_id:U,seance_id:se,exercice_nom:nom,numero_serie:n,poids_kg:kg,repetitions:r,duree_s:null,vitesse_kmh:null,inclinaison_pct:null,resistance:null,type_serie:ty,created_at:at});
  T.seances=[['A','2026-12-01',null],['B','2026-12-08',[{exercice:'Squat',poids:800,reps:5,type:'charge'}]],['C','2026-12-15',null]].map(([id,date,records])=>({id,user_id:U,nom:id=='B'?'Jambes':'Autre',date,duree_minutes:60,notes:null,calories_estimees:300,muscles_travailles:['Quadriceps'],records}));
  T.series=[S('a1','A',1,70,5,'2026-12-01T17:00:00Z'),S('b0','B',1,40,10,'2026-12-08T17:00:00Z','echauffement'),S('b1','B',2,800,5,'2026-12-08T17:05:00Z'),S('b2','B',3,80,5,'2026-12-08T17:10:00Z'),S('b3','B',4,60,8,'2026-12-08T17:20:00Z','normale',X2),S('c1','C',1,85,5,'2026-12-15T17:00:00Z','normale','Presse')];
  T.series.push({...S('b4','B',5,null,null,'2026-12-08T17:30:00Z','normale','Planche'),duree_s:90});
  T.programmes=[{id:'p2',user_id:U,nom:'P',structure:[{nom:'Jambes',exercices:[{nom:'Squat',series:[{poids:40,reps:10},{poids:800,reps:5},{poids:80,reps:5}]}]},{nom:'Autre',exercices:[{nom:'Squat',series:[{poids:1},{poids:800}]}]}]}];
  p=await ouvre('#seances');const se=id=>T.series.find(x=>x.id==id),sc=id=>T.seances.find(x=>x.id==id);
  const ouvrir=async()=>{await p.click('[data-seance-id=B]');await p.waitForTimeout(400);await p.click('#btn-edit-seance-detail');await p.waitForTimeout(500)};
  const champ=(e,i,f)=>p.locator(`#sedit-exos [data-exo="${e}"][data-set="${i}"][data-field="${f}"]`);
  await p.click('[data-seance-id=B]');await p.waitForTimeout(400);await p.screenshot({path:'d1.png'});await p.click('#btn-edit-seance-detail');await p.waitForTimeout(500);await p.screenshot({path:'d2.png'});
  ck('type et durée repris',await champ(2,0,'duree').inputValue()=='1min30s',await champ(2,0,'duree').inputValue());
  log.length=0;await p.click('#btn-edit-save');await p.waitForTimeout(300);ck('rien changé : rien écrit',!log.length,log.join());
  await ouvrir();await champ(0,1,'poids').fill('80');await champ(0,2,'reps').fill('');await p.click('#btn-edit-save');await p.waitForTimeout(200);ck('valeur vide refusée, rien écrit',!log.length&&await p.isVisible('.sedit-erreur'));await p.screenshot({path:'d3.png'});
  await p.click('#modal-overlay',{position:{x:5,y:5}});ck('appui à côté sans perte',await p.isVisible('.sedit'));
  await champ(0,2,'reps').fill('5');await p.fill('#sedit-notes','Bonne <b>séance</b>');await p.click('#btn-edit-save');await p.waitForTimeout(900);
  ck('charge corrigée',se('b1').poids_kg==80&&se('b2').poids_kg==80&&se('b0').type_serie=='echauffement');
  ck('record corrigé',JSON.stringify(sc('B').records)==JSON.stringify([{exercice:'Squat',poids:80,reps:5,type:'charge'}]),JSON.stringify(sc('B').records));
  ck('programme corrigé, l’autre séance intacte',T.programmes[0].structure[0].exercices[0].series[1].poids==80&&T.programmes[0].structure[1].exercices[0].series[1].poids==800);
  ck('seules les lignes touchées écrites',log.filter(x=>x=='PATCH series').length==1,log.join());ck('calories inchangées, notes gardées',sc('B').calories_estimees==300&&sc('B').notes=='Bonne <b>séance</b>');
  await p.click('[data-seance-id=B]');await p.waitForTimeout(400);ck('notes visibles et échappées',(await p.innerText('#modal-body')).includes('<b>séance</b>'));await p.click('#btn-edit-seance-detail');await p.waitForTimeout(500);
  // suppression, ajout, durée, date, exercice oublié
  await p.click('#sedit-exos [data-sedit=del][data-exo="0"][data-set="1"]');await p.click('#sedit-exos [data-sedit=add][data-exo="1"]');await champ(1,1,'poids').fill('62.5');await p.fill('#sedit-duree','90');await p.fill('#sedit-date','2026-12-10');
  await p.fill('#sedit-ajout','n’existe pas');await p.click('#btn-sedit-ajout');ck('exercice inconnu refusé',await p.locator('.sedit-exo').count()==3);
  await p.fill('#sedit-ajout',await p.evaluate(()=>[...document.querySelectorAll('#sedit-biblio option')].map(o=>o.value).find(v=>/curl/i.test(v)).toUpperCase()));await p.click('#btn-sedit-ajout');await p.waitForTimeout(100);const n=await p.locator('.sedit-exo').count();ck('exercice ajouté',n==4,n);await champ(3,0,'poids').fill('120');
  await p.selectOption('#sedit-exos select[data-exo="0"][data-set="1"]','echec');await p.click('#btn-edit-save');await p.waitForTimeout(1000);
  ck('série supprimée et renumérotée',!se('b1')&&se('b2').numero_serie==2&&se('b2').type_serie=='echec',JSON.stringify(se('b2')));
  const nv=T.series.filter(x=>x.seance_id=='B'&&!/^b\d/.test(x.id));ck('séries ajoutées',nv.length==2&&nv.some(x=>x.poids_kg==62.5&&x.numero_serie==2)&&nv.some(x=>x.poids_kg==120),JSON.stringify(nv));
  ck('date déplacée avec les séries',sc('B').date=='2026-12-10'&&T.series.filter(x=>x.seance_id=='B').every(x=>x.created_at.startsWith('2026-12-10')));
  ck('calories suivent la durée',sc('B').duree_minutes==90&&sc('B').calories_estimees>400&&sc('B').calories_estimees<500,sc('B').calories_estimees);ck('muscles recalculés',sc('B').muscles_travailles.length>1,JSON.stringify(sc('B').muscles_travailles));
  // hors ligne pendant la correction
  await ouvrir();down=true;await champ(0,1,'poids').fill('90');await p.click('#btn-edit-save');await p.waitForTimeout(4600);ck('hors ligne : gardé',se('b2').poids_kg==80&&/gardées/.test(await p.innerText('body')));
  down=false;await p.reload();await p.waitForTimeout(1800);ck('envoyé au retour du réseau, records compris',se('b2').poids_kg==90&&sc('B').records?.some(r=>r.exercice=='Squat'&&r.poids==90),JSON.stringify(sc('B').records));
  ck('pas d’erreur JS (D)',!p.errs.length,p.errs.join('|'));await br.close();console.log('D',ko?ko+' échec(s)':'tout passe');process.exit()
 }if(PART!='A'){
 // 4 séance de programme
 const st=T.programmes[0].structure[0];st.nom='Jambes';st.exercices[0].series[0].repos=60;st.exercices[0].series[1].poids=100;T.series.length=0;T.series.push({id:'old',user_id:U,seance_id:'s0',exercice_nom:'Squat',poids_kg:50,repetitions:5,type_serie:'normale',created_at:'2026-12-01T10:00:00Z'});
 p=await ouvre('#programmes');await p.click('[data-action=launch-day]');await p.waitForTimeout(1200);
 const val=async()=>{const b='.focus-dock-main[data-action=toggle-done]';await p.click(b);await p.waitForTimeout(700)};
 const skip=async()=>{if(await p.isVisible('#timer-skip'))await p.click('#timer-skip');await p.waitForTimeout(200)};

 if(PART=='C'){
  // appui double et correction pendant un envoi lent
  slow=1500;await val();await skip();ck('série visible sans attendre',/Jambes|Squat/.test(await p.innerText('#focus-root')));
  await p.click('[data-action=view-list]');await p.waitForTimeout(200);await p.fill('.set-input[data-field=poids][data-set="0"]','33');await p.locator('.set-input[data-field=poids][data-set="0"]').blur();await p.waitForTimeout(4200);
  let r=T.series.filter(x=>x.id!='old');ck('correction pendant envoi conservée',r.length==1&&r[0].poids_kg==33,JSON.stringify(r));
  await p.click('.set-check[data-set="1"]');await p.waitForTimeout(150);if(await p.isVisible('#timer-skip'))await p.click('#timer-skip');await p.click('.set-check[data-set="1"]');await p.waitForTimeout(4200);r=T.series.filter(x=>x.id!='old');ck('dévalidée pendant envoi : pas de fantôme',r.length==1,JSON.stringify(r));slow=0;
  // rechargement hors ligne avec série en attente, puis correction
  down=true;await p.click('.set-check[data-set="1"]');await p.waitForTimeout(300);await p.reload();await p.evaluate(()=>location.hash='seances');await p.waitForTimeout(3300);ck('séance reprise hors ligne',await p.isVisible('.seance-active-title'));
  await p.fill('.set-input[data-field=poids][data-set="1"]','77');await p.locator('.set-input[data-field=poids][data-set="1"]').blur();down=false;await p.evaluate(()=>window.dispatchEvent(new Event('online')));await p.waitForTimeout(700);
  r=T.series.filter(x=>x.id!='old');ck('correction après reprise',r.length==2&&r.some(x=>x.poids_kg==77),JSON.stringify(r));
  // jeton expiré : rien ne part en anonyme
  const K='sb-ytkrjraoqmroankhidip-auth-token';await p.evaluate(K=>{const s=JSON.parse(localStorage[K]);window.__s=localStorage[K];s.user.id='autre';localStorage[K]=JSON.stringify(s)},K);log.length=0;
  await p.fill('.set-input[data-field=poids][data-set="1"]','78');await p.locator('.set-input[data-field=poids][data-set="1"]').blur();await p.waitForTimeout(500);ck('session invalide : rien envoyé',log.length==0&&JSON.parse(await p.evaluate(()=>localStorage.forme_sync_queue)).length==1,log.join());
  await p.evaluate(K=>{localStorage[K]=window.__s},K);
  // durée : 75 min hors ligne
  await p.evaluate(()=>{const k=Object.keys(localStorage).find(k=>k.startsWith('forme_active_seance_'));const s=JSON.parse(localStorage[k]);s.startTime-=75*6e4;s.exercices[0].sets[0].doneAt-=70*6e4;localStorage[k]=JSON.stringify(s)});await p.reload();await p.evaluate(()=>location.hash='seances');await p.waitForTimeout(900);down=true;
  await p.click('#btn-finish-seance');await p.click('#confirm-ok');await p.waitForTimeout(2900);await p.click('#btn-confirm-finish');await p.waitForTimeout(2900);down=false;await p.evaluate(()=>window.dispatchEvent(new Event('online')));await p.waitForTimeout(800);ck('durée réelle hors ligne',T.seances.at(-1).duree_minutes>=74&&T.seances.at(-1).duree_minutes<=76,T.seances.at(-1).duree_minutes);ck('pas d’erreur JS (C)',!p.errs.length,p.errs.join('|'));await br.close();console.log('C',ko?ko+' échec(s)':'tout passe');process.exit()}
 lose=true;await val();await skip();lose=false;await p.evaluate(()=>window.dispatchEvent(new Event('online')));await p.waitForTimeout(600);
 let sq=T.series.filter(x=>x.id!='old');ck('réponse perdue : pas de doublon',sq.length==1&&sq[0].type_serie=='echauffement',JSON.stringify(sq));
 down=true;await p.fill('.focus-step-input[data-field=poids]','110');await val();await skip();await p.waitForTimeout(2800);ck('hors ligne : en attente',/1 en attente/.test(await p.textContent('#sync-pill')));
 await p.click('#btn-finish-seance');await p.waitForTimeout(300);await p.click('#confirm-ok');await p.waitForTimeout(3200);ck('récap sans échauffement',/550/.test(await p.textContent('.recap-grid')),await p.textContent('.recap-grid'));await p.click('#btn-confirm-finish');await p.waitForTimeout(700);
 down=false;await p.evaluate(()=>window.dispatchEvent(new Event('online')));await p.waitForTimeout(900);
 const se=T.seances.at(-1);ck('records synchronisés',se.records?.[0]?.poids==110&&se.duree_minutes>0,JSON.stringify(se));ck('charge du programme synchronisée',T.programmes[0].structure[0].exercices[0].series[1].poids==110);ck('file vide',await p.evaluate(()=>localStorage.forme_sync_queue)=='[]');
 ck('série hors ligne enregistrée une fois',T.series.filter(x=>x.poids_kg==110).length==1);
 // 5 séance libre datée, refus base, pause
 await p.evaluate(()=>location.hash='home');await p.waitForTimeout(300);await p.evaluate(()=>location.hash='seances');await p.waitForTimeout(700);await p.click('#btn-new-seance');await p.fill('#new-seance-date','2026-12-20');await p.fill('#new-seance-nom','Libre');await p.click('#btn-start-new');await p.waitForTimeout(700);ck('date choisie',T.seances.at(-1).date=='2026-12-20',T.seances.at(-1).date);
 await p.click('#btn-add-exo');await p.fill('#picker-search','squat');await p.click('.picker-exo-btn >> nth=0');await p.waitForTimeout(700);await p.fill('.focus-step-input[data-field=poids]','60');await p.fill('.focus-step-input[data-field=reps]','5');
 reject=true;await val();await p.waitForTimeout(100);await skip();await p.evaluate(()=>window.dispatchEvent(new Event('online')));await p.waitForTimeout(600);ck('refus annoncé',/refusé/.test(await p.textContent('#toast-container')));
 await p.click('#user-menu-btn');await p.waitForTimeout(300);await p.screenshot({path:__dirname+'/menu.png'});await p.click('#btn-sync-failed');await p.waitForTimeout(400);await p.screenshot({path:__dirname+'/echec.png'});reject=false;await p.click('#sf-retry');await p.waitForTimeout(700);ck('réessai réussi',T.series.some(x=>x.poids_kg==60)&&!await p.evaluate(()=>JSON.parse(localStorage.forme_sync_failed).length));
 await p.click('#modal-close').catch(()=>{});ck('pas d’erreur JS (séance)',!p.errs.length,p.errs.join('|'));
 }
 console.log(PART,ko?ko+' échec(s)':'tout passe');await br.close();srv.close();process.exit()})().catch(e=>{console.log('ARRET',e.message.slice(0,900));process.exit(1)});
