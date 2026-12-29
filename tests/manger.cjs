const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path');
const PART=process.argv[2],PORT=+(process.env.P||8141);const ROOT=path.join(__dirname,'..'),X='<img src=x onerror=window.__xss=1>',U='00000000-0000-4000-8000-000000000001';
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
 if(M=='POST'){let b=rq.postDataJSON();b=Array.isArray(b)?b:[b];const out=b.map(x=>{const ex=rows.find(y=>(x.id&&y.id==x.id)||(['profils','objectifs_nutrition'].includes(t)&&y.user_id==x.user_id));if(ex){if((rq.headers().prefer||'').includes('merge'))return Object.assign(ex,x);return ex}const n={id:x.id||'r'+Math.random(),created_at:new Date().toISOString(),type_serie:'normale',duree_minutes:null,...x};rows.push(n);return n});
  if(lose)return rt.abort();return ok(one?out[0]:out,201)}
 if(M=='PATCH'){const r=rows.filter(m);r.forEach(x=>Object.assign(x,rq.postDataJSON()));return ok(one?r[0]:r)}
 if(M=='DELETE'){T[t]=rows.filter(x=>!m(x));return ok([])}}
let ko=0;const ck=(n,c,d='')=>{if(!c)ko++;console.log((c?'OK ':'KO ')+n,c?'':d)};
(async()=>{const br=await chromium.launch();
 async function ouvre(hash='',logged=true){const c=await br.newContext({viewport:{width:+(process.env.W||390),height:+(process.env.H||844)},serviceWorkers:'block'});await c.route('**/*',route);
  if(logged)await c.addInitScript(([k,s,U])=>{localStorage.setItem(k,s);localStorage.setItem('onboarding_done_'+U,'true')},['sb-ytkrjraoqmroankhidip-auth-token',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:4e9,expires_in:1e9,token_type:'bearer',user}),U]);
  const p=await c.newPage();p.setDefaultTimeout(4000);p.errs=[];p.on('pageerror',e=>p.errs.push(String(e)));p.on('console',m=>{if(m.type()=='error'&&!/Failed to load|push\]/.test(m.text()))p.errs.push(m.text())});await p.goto('http://127.0.0.1:'+PORT+'/'+hash);await p.waitForTimeout(1200);return p}

 T.profils[0]={id:1,user_id:U,prenom:'Axel',frequence:3,poids_kg:80,taille_cm:180,age:30,sexe:'homme',objectif:'hypertrophie'};user.user_metadata.prenom='Axel';T.exercices_custom=[];
 T.programmes=[{id:'p',user_id:U,nom:'Push Pull Legs',structure:[{nom:'Push',exercices:[{nom:'Développé couché',type_metrique:'kg_reps',repos_inter:90,uid:'x',series:[{uid:'a',poids:80,reps:8,repos:90},{uid:'b',poids:80,reps:8,repos:90},{uid:'c',poids:80,reps:8,repos:90}]}]}]}];
 const now=Date.now();[1,3,5,8,10,13,15,17,20,24].forEach((d,i)=>{const t=new Date(now-d*864e5),id='s'+i;T.seances.push({id,user_id:U,nom:['Push','Pull','Legs'][i%3],date:t.toISOString().slice(0,10),duree_minutes:62-i,calories_estimees:320,muscles_travailles:[['Pectoraux','Triceps'],['Dorsaux','Biceps'],['Quadriceps','Fessiers']][i%3],records:i==1?[{exercice:'Tractions',poids:90,reps:5,type:'charge'}]:null});['Développé couché','Tirage vertical','Squat'].slice(i%3,i%3+1).forEach(n=>[1,2,3,4].forEach(k=>T.series.push({id:id+k,user_id:U,seance_id:id,exercice_nom:n,numero_serie:k,poids_kg:85-i,repetitions:8,type_serie:'normale',created_at:new Date(+t+k*2e5).toISOString()})))});

 const J=new Date().toISOString().slice(0,10),M=(id,nom,c,p,g,l,h)=>({id,user_id:U,date:J,nom,calories:c,proteines:p,glucides:g,lipides:l,heure:h+':00',created_at:J+'T'+h+':00Z'});
 T.nutrition=process.argv[3]=='vide'?[]:[M('n1','Petit-déjeuner',560,32,70,17,'08:15'),M('n2','Café',5,0,1,0,'10:00'),M('n3','Poulet riz brocolis',860,58,90,30,'12:45'),M('n4','Collation',200,20,15,6,'16:30'),M('n5','Collation',180,20,15,4,'18:10')];
 T.objectifs_nutrition=[{user_id:U,calories:2300,proteines:170,glucides:235,lipides:75}];
 T.programmes[0].structure[0].exercices=[{nom:'Squat',type_metrique:'kg_reps',repos_inter:90,uid:'x',series:[1,2,3].map(k=>({uid:'a'+k,poids:102.5,reps:8,repos:90}))},{nom:'Leg extension',type_metrique:'kg_reps',repos_inter:90,uid:'y',series:[1,2].map(k=>({uid:'b'+k,poids:55,reps:12,repos:90}))}];

 let sansCol=false;const p=await ouvre('#nutrition');
 await p.route('**/rest/v1/nutrition**',async r=>{const q=r.request();if(sansCol&&['POST','PATCH'].includes(q.method())&&'heure' in [q.postDataJSON()].flat()[0])return r.fulfill({status:400,headers:{'access-control-allow-origin':'*'},contentType:'application/json',body:JSON.stringify({code:'PGRST204',message:"Could not find the 'heure' column"})});return r.fallback()});
 const add=async(nom,cal,h,m=[])=>{await p.click('[data-ajout]');await p.fill('#prise-nom',nom);if(cal!=='')await p.fill('#prise-cal',cal);await p.fill('#prise-heure',h);if(m.length){await p.fill('#prise-prot',m[0]);await p.fill('#prise-gluc',m[1]);await p.fill('#prise-lip',m[2])}await p.click('#prise-ok');await p.waitForTimeout(500)};
 const noms=()=>p.$$eval('[data-prise] b',x=>x.map(e=>e.textContent));
 ck('5 prises, dont 2 collations',(await noms()).filter(x=>x=='Collation').length==2);
 await add('Collation','150','21:00');await add('Carré de chocolat','','07:00',['1','6','4']);
 const n=await noms();ck('troisième collation ajoutée',n.filter(x=>x=='Collation').length==3&&n[0]=='Collation');
 ck('rangé par heure',n.at(-1)=='Carré de chocolat',n+'');ck('calories calculées',T.nutrition.at(-1).calories==64,T.nutrition.at(-1).calories);
 await add(X,'10','22:00');ck('nom échappé',!(await p.evaluate(()=>window.__xss)));
 await p.click('[data-prise]');ck('pas de suppr. par erreur',(await p.inputValue('#prise-nom'))==X);await p.fill('#prise-nom','Tisane');await p.click('#prise-ok');await p.waitForTimeout(500);ck('corrigé sans doublon',(await noms())[0]=='Tisane'&&T.nutrition.length==8);
 await p.click('[data-prise]');await p.click('#prise-suppr');await p.click('#confirm-ok');await p.waitForTimeout(500);ck('supprimé',T.nutrition.length==7&&!(await noms()).includes('Tisane'));
 sansCol=true;await add('Sans colonne','100','15:00');ck('colonne absente : gardé quand même',T.nutrition.length==8&&!('heure' in T.nutrition.at(-1)));
 await p.click('[data-ajout]');await p.click('#prise-recentes [data-i="0"]');ck('remettre la même chose',(await p.inputValue('#prise-nom'))!='');await p.click('#prise-ok');await p.waitForTimeout(500);ck('remis',T.nutrition.length==9);
 await add('Gros repas','2500','20:00');ck('dépassement annoncé',/au-dessus/.test(await p.textContent('.manger-tete')));
 await p.click('[data-jour="-1"]');await p.waitForTimeout(500);ck('jour précédent vide',/Rien/.test(await p.textContent('.manger-tete')));await add('Oubli','300','12:00');const hier=new Date(Date.now()-864e5).toISOString().slice(0,10);ck('ajout sur la veille',T.nutrition.at(-1).date==hier,T.nutrition.at(-1).date);
 // Recherche d'aliments : table embarquée, puis Open Food Facts (réponse au format réel).
 let off=0,offUrl='',panne=false;await p.route('**/search.openfoodfacts.org/**',r=>{off++;offUrl=decodeURIComponent(r.request().url());if(panne)return r.abort();const n=(c,a,b,d)=>({'energy-kcal_100g':c,'proteins_100g':a,'carbohydrates_100g':b,'fat_100g':d});return r.fulfill({headers:{'access-control-allow-origin':'*'},contentType:'application/json',body:JSON.stringify({hits:[{brands:['xx:Yoplait'],product_name:'Skyr nature 0%',nutriments:n(57,9.5,3.6,.5)},{brands:['xx:Yoplait'],product_name:'SKYR nature 0% 4x100g',nutriments:n(57,9.5,3.6,.5)},{product_name:X,brands:[X],nutriments:n(100,1,1,1)},{product_name:'Sans valeurs',nutriments:{}},{product_name:'Impossible',nutriments:n(5000,1,1,1)}]})})});
 const val=()=>p.$$eval('#prise-cal,#prise-prot,#prise-gluc,#prise-lip',x=>x.map(e=>+e.value).join()),cherche=async q=>{await p.fill('#alim-q',q);await p.waitForTimeout(250)},prends=t=>p.click(`.alim-ligne:has-text("${t}")`),lignes=()=>p.$$eval('.alim-ligne span',x=>x.map(e=>e.textContent));
 await p.click('[data-ajout]');await cherche('pates');ck('pâtes sans pâtés',(await lignes()).length>3&&(await lignes()).every(x=>/^Pâtes/.test(x)),await lignes()+'');
 await cherche('blanc de poulet');await prends('filet sans peau grillé/poêlé');ck('100 g repris',await val()=='141,30.1,0,2',await val());
 const q0=p.locator('.alim-choisi input').first();await q0.fill('');await q0.pressSequentially('150');ck('quantité',await val()=='212,45.2,0,3',await val());
 await cherche('riz blanc cuit');await prends('Riz blanc, cuit');await p.locator('.alim-choisi input').last().fill('200');ck('total du repas',await val()=='522,51.4,66.4,4.4',await val());ck('total affiché',await p.innerText('.alim-total')=='En tout : 522 kcal, 51 g de protéines');ck('nom proposé',await p.inputValue('#prise-nom')=='Poulet, riz blanc',await p.inputValue('#prise-nom'));
 await p.locator('[data-retirer]').first().click();ck('retiré',await val()=='310,6.2,66.4,1.4',await val());ck('aucun envoi à la frappe',off==0);
 await cherche('skyr "x" OR a:b');await p.click('[data-marques]');await p.waitForTimeout(300);ck('mot nettoyé',/q=skyr\+x\+or\+a\+b\+countries:"en:france"/.test(offUrl),offUrl);const pr=await lignes();ck('produits triés et échappés',pr.length==2&&pr[0]=='Skyr nature 0%Yoplait'&&!(await p.evaluate(()=>window.__xss)),pr+'');
 await prends('Skyr nature');await p.click('#prise-ok');await p.waitForTimeout(500);const s=T.nutrition.at(-1);ck('repas enregistré',s.nom=='Riz blanc, skyr nature 0%'&&s.calories==367,JSON.stringify(s));
 await p.click('[data-prise]:has-text("skyr")');const av=await val();await cherche('oeuf dur');await prends('Œuf dur');ck('corriger : ajoute à la prise',+(await val()).split(',')[0]==+av.split(',')[0]+134,av+' / '+await val());ck('corriger : nom gardé',await p.inputValue('#prise-nom')=='Riz blanc, skyr nature 0%');
 await p.locator('[data-retirer]').click();ck('corriger : retour exact',await val()==av,await val());
 panne=true;await cherche('zzzz');ck('rien trouvé',/Rien dans les aliments/.test(await p.innerText('#alim-resultats')));await p.click('[data-marques]');await p.waitForTimeout(300);ck('panne annoncée',/ne répond pas/.test(await p.innerText('#alim-resultats'))&&await p.isVisible('[data-marques]'));p.errs=p.errs.filter(e=>!/ERR_FAILED/.test(e));
 await p.click('#modal-close');await p.waitForTimeout(200);
 await p.click('[data-tab=objectifs]');await p.waitForTimeout(500);ck('objectifs intacts',!!(await p.$('#btn-save-objectifs')));
 // Objectif calé sur le poids réel. Corps simulé : dépense vraie 2 700, formule 2 500, pesées bruitées.
 const sim=await p.evaluate(async()=>{const {depenseReelle:f}=await import('/js/adaptatif.js');const j=n=>new Date(Date.parse('2026-06-30')-n*864e5).toISOString().slice(0,10);
  const br=[.4,-.3,.1,-.5,.3,.2,-.4,.5,-.1,-.2];const cas=(mange,pas,{trous=0,sup=0,jours=28}={})=>{const pesees=[],prises=[];for(let n=jours;n>=0;n--){if(n%pas==0)pesees.push({date:j(n),poids_kg:80+(jours-n)*(mange-2700)/7700+br[n%10]});if(!(trous&&n%trous==0))prises.push({date:j(n),calories:mange/2},{date:j(n),calories:mange/2-sup});else prises.push({date:j(n),calories:5})}return f({pesees,prises,aujourdhui:j(0),bmr:1780,formule:2500})};
  return {seche:cas(2200,2),masse:cas(3000,2),rare:cas(2200,7),trous:cas(2200,2,{trous:3}),oublis:cas(2200,2,{sup:1000}),court:cas(2200,2,{jours:8}),vide:f({pesees:[],prises:[],aujourdhui:j(0),bmr:1780,formule:2500}),memeJour:f({pesees:[{date:j(0),poids_kg:80}],prises:[],aujourdhui:j(0),bmr:1780,formule:2500})}});
 const pres=(x,a,b)=>x.etat=='ok'&&x.depense>=a&&x.depense<=b;
 ck('perte : dépense retrouvée',pres(sim.seche,2600,2780)&&sim.seche.parSemaine<0,JSON.stringify(sim.seche));ck('prise : dépense retrouvée',pres(sim.masse,2600,2780)&&sim.masse.parSemaine>0,JSON.stringify(sim.masse));
 ck('peu de pesées : entre formule et mesure',pres(sim.rare,2480,2760),JSON.stringify(sim.rare));ck('jours oubliés écartés',pres(sim.trous,2580,2800)&&sim.trous.jours<20,JSON.stringify(sim.trous));
 ck('repas oubliés : pas de conseil',sim.oublis.etat=='incoherent',JSON.stringify(sim.oublis));ck('trop court',sim.court.etat=='manque'&&sim.court.etendue==6,JSON.stringify(sim.court));ck('rien',sim.vide.pesees==4&&sim.vide.jours==10&&sim.memeJour.etat=='manque',JSON.stringify(sim.vide));
 const reco=await p.evaluate(async()=>{const c=await import('/js/calories.js');return [c.calcCaloriesRecommandees(2000,'seche',{bmr:1700,imc:22}),c.calcCaloriesRecommandees(2000,'seche',{bmr:1400,imc:18}),c.calcCaloriesRecommandees(2704,'hypertrophie',{bmr:1700,imc:24}),c.calcDepenseTotale(1000,6)]+''});ck('garde-fous',reco=='1700,2000,3000,1725',reco);
 ck('ce qui manque est dit',/il faut encore 4 pesées et .* au moins deux semaines/.test(await p.innerText('#conseil-texte')),await p.innerText('#conseil-texte'));
 const il=n=>new Date(Date.now()-n*864e5).toISOString().slice(0,10);T.historique_poids=[27,22,17,12,7,2,0].map(n=>({user_id:U,date:il(n),poids_kg:80-(27-n)*.05}));for(let n=27;n>0;n--)T.nutrition.push({id:'h'+n,user_id:U,date:il(n),nom:'Repas',calories:2200,proteines:0,glucides:0,lipides:0,created_at:il(n)+'T12:00:00Z'});
 await p.click('[data-tab=journal]');await p.waitForTimeout(700);if(!/Aujourd/.test(await p.innerText('.jour-nav'))){await p.click('[data-jour="1"]');await p.waitForTimeout(700)}
 ck('conseil sur la journée',/vise plutôt/.test(await p.innerText('.manger-conseil')));if(process.env.CAP)await p.screenshot({path:process.env.CAP+'-1.png',fullPage:true});await p.click('.manger-conseil button');await p.waitForTimeout(700);
 ck('explication',/baissé de 0,\d kg par semaine/.test(await p.innerText('#conseil-texte')),await p.innerText('#conseil-texte'));if(process.env.CAP)await p.screenshot({path:process.env.CAP+'-2.png',fullPage:true});
 const cible=+(await p.innerText('#btn-apply-reco')).replace(/\D/g,'');await p.click('#btn-apply-reco');await p.waitForTimeout(700);ck('objectif changé d’un appui',T.objectifs_nutrition.length==1&&T.objectifs_nutrition[0].calories==cible&&T.objectifs_nutrition[0].proteines==160,JSON.stringify(T.objectifs_nutrition));
 ck('plus rien à changer',!await p.$('#btn-apply-reco')&&await p.inputValue('#obj-cal')==cible+'');await p.fill('#obj-cal','2500');await p.click('#btn-save-objectifs');await p.waitForTimeout(600);ck('saisie à la main',T.objectifs_nutrition[0].calories==2500);
 const r=await p.evaluate(async()=>{const c=await import('/js/charge.js');const b={nom:'Squat',materiel:'Barre'},m={nom:'M',materiel:'Machine'};const o=[c.chargeSuivante(b,102.5,1),c.chargeSuivante(b,103,1),c.chargeSuivante(b,20,-1),c.chargeSuivante(b,0,1),c.chargeSuivante(m,55,-1),c.chargeSuivante(m,52,1),c.chargeSuivante({nom:'h',materiel:'Haltères'},10,1),c.disquesParCote(110).disques.join('+'),c.disquesParCote(108.5).reste];c.saveMachine('M',{min:7,pas:7});c.saveSalle({...c.getSalle(),disques:[20,10,5]});o.push(c.chargeSuivante(m,14,1),c.chargeSuivante(b,60,1),c.disquesParCote(110).disques.join('+'),c.chargeHTML(b,320).length>0,c.typeCharge({nom:'Presse à cuisses',materiel:'Machine'}));return JSON.stringify(o)});
 console.log(r);ck('charge',r==JSON.stringify([105,105,20,20,50,55,null,'25+20',0.5,21,70,'20+20+5',true,'disques']));
 // Dessin de la charge en séance, sur des exercices de tous types.
 const S=(nom,poids,k,repos=90)=>({nom,type_metrique:'kg_reps',repos_inter:repos,uid:k,series:[1,2].map(i=>({uid:k+i,poids,reps:8,repos:90}))});
 T.exercices_custom=[{id:'c9',user_id:U,nom:'Poulie cheville',groupe:'Jambes',materiel:'Aucun',muscles:[],type_metrique:'kg_reps'}];
 T.programmes[0].structure[0].exercices=[S('Squat',15,'a'),S('Rowing haltère unilatéral',10,'b'),S('Développé incliné haltères',6,'c'),S('Poulie cheville',20,'d'),S('Russian twist',5,'e'),S('Hack squat',60,'f'),S('Leg extension',null,'g'),S('Élévations latérales',2.5,'h',null),S('Face pull',25,'i')];
 await p.evaluate(()=>{for(const k in localStorage)if(/salle/.test(k))localStorage.removeItem(k)});
 await p.goto('http://127.0.0.1:'+PORT+'/#programmes');await p.reload();await p.waitForTimeout(1000);await p.click('[data-action=launch-day]');await p.waitForTimeout(1200);
 const cache=async()=>{const b=await p.locator('.charge-txt').first().boundingBox(),d=await p.locator('.focus-dock').boundingBox();return b.y+b.height>d.y};ck('charge visible sans défiler',!await cache());const vu=[];for(let i=0;i<9;i++){vu.push((await p.$$eval('.charge-txt',x=>x.map(e=>e.textContent))).join(' / '));if(process.env.CAP)await p.screenshot({path:process.env.CAP+'-s'+i+'.png'});const n=await p.$('.focus-nav-btn.is-next');if(!n)break;await n.click();await p.waitForTimeout(250)}
 ck('charge dessinée partout',JSON.stringify(vu)==JSON.stringify(['Moins que la barre (20 kg)','Un poids de 10 kg','6 kg dans chaque main','Goupille sur 20','Un poids de 5 kg','25 + 5 de chaque côté','Indique la charge pour placer la goupille','2,5 kg dans chaque main / Goupille sur 25']),JSON.stringify(vu));
 await p.click('[data-action=regler-charge]');await p.click('[data-type=barre]');await p.fill('#charge-vide','2.5');if(process.env.CAP)await p.screenshot({path:process.env.CAP+'-regler.png'});await p.click('#btn-salle-ok');await p.waitForTimeout(300);ck('type choisi à la main',(await p.$$eval('.charge-txt',x=>x.map(e=>e.textContent)))[0]=='Barre seule');
 ck('pas d’erreur JS',!p.errs.length,p.errs+'');await br.close();process.exit()})()
