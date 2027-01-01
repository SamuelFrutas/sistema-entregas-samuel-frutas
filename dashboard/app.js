let db=null;
let auth=null;
let currentUser=null;
let entregasUnsub=null;
let currentDocs=[];

let googleContactsCache=[];
let googleContactsToken=null;
let googleContactsTokenClient=null;
let googleContactsDbLoaded=false;
const GOOGLE_CONTACTS_CLIENT_ID = window.FIREBASE_CONFIG?.googleContactsClientId || "";
const GOOGLE_CONTACTS_SCOPE = "https://www.googleapis.com/auth/contacts.readonly";

function normalizeAddressKey(value){return String(value||"").toUpperCase().replace(/\s+/g,"").replace(/-/g,"/");}
function deliveryAddressKey(e){
  if(!e || e.semEndereco || !e.predio || !e.apartamento) return "";
  const predio=normalizeAddressKey(e.predio);
  const bloco=normalizeAddressKey(e.bloco||"");
  const apartamento=normalizeAddressKey(e.apartamento);
  return bloco ? predio+"/"+bloco+"/"+apartamento : predio+"/"+apartamento;
}
function contactPhone(person){
  return (person.phoneNumbers||[]).map(p=>p.value||"").find(Boolean)
    || String(person.telefone||person.phone||"").trim();
}
function normalizeWhatsapp(phone){
  let n=String(phone||"").replace(/\D/g,"");
  if(n.startsWith("00")) n=n.slice(2);
  if(n.length===10 || n.length===11) n="55"+n;
  return n;
}
// O endereço precisa aparecer inteiro: 10/2/30 não pode casar com 110/2/305
// nem com 10/2/30/4, senão a cobrança vai para o cliente errado.
function nameHasAddress(name,key){
  const text=String(name||"").toUpperCase();
  const parts=normalizeAddressKey(key).split("/").filter(Boolean);
  if(!parts.length)return false;
  const source=parts.map(part=>[...part].map((c,i)=>
    (i&&!(/\d/.test(c)&&/\d/.test(part[i-1]))?"\\s*":"")+c.replace(/[^\p{L}\p{N}]/gu,"\\$&")
  ).join("")).join("\\s*[/-]\\s*");
  const finder=new RegExp(source,"g");
  let m;
  while((m=finder.exec(text))){
    const before=text.slice(0,m.index),after=text.slice(m.index+m[0].length);
    const cutBefore=/\d$|\d\s*[/-]\s*$/.test(before)||(/^\p{L}/u.test(m[0])&&/\p{L}$/u.test(before));
    const cutAfter=/^\d|^\s*[/-]\s*\d|^[/-]?\p{L}(?!\p{L})/u.test(after);
    if(!cutBefore&&!cutAfter)return true;
    finder.lastIndex=m.index+1;
  }
  return false;
}
function contactMatches(person,key){
  return nameHasAddress(person.names?.[0]?.displayName||"",key);
}
function googleContactName(person){
  return String(person.names?.[0]?.displayName||person.nome||person.name||"Contato sem nome").trim();
}
async function openWhatsappCharge(e,person){
  const phone=normalizeWhatsapp(contactPhone(person));
  if(!phone){alert("Este contato não possui telefone cadastrado.");return;}
  const config=await getConfig();
  const template=config.mensagemCobranca||"Total do investimento na sua saúde : {{valor}}";
  const message=template.replace(/\{\{\s*valor\s*\}\}/gi,money(e.valorCompraCentavos));
  window.open("https://wa.me/"+phone+"?text="+encodeURIComponent(message),"_blank","noopener,noreferrer");
}
function contactSearchText(person){
  const names=(person.names||[]).map(n=>n?.displayName||n?.value||"").join(" ");
  return [
    names,
    person.nome||"",
    person.name||"",
    contactPhone(person),
    person.telefone||"",
    person.phone||""
  ].join(" ");
}
function normalizeSearch(v){
  return String(v??"").trim().toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\s+/g," ");
}
function contactNameMatches(person,term){
  const q=normalizeSearch(term);
  const name=normalizeSearch(googleContactName(person));
  if(!q)return false;
  return name===q || name.startsWith(q+" ") || name.includes(" "+q) || name.includes(q);
}
async function openChargeContactPicker(e,initialTerm=""){
  const overlay=document.createElement("div");
  overlay.className="modal-overlay";
  overlay.innerHTML='<div class="modal-card charge-modal"><div class="modal-head"><div><small>COBRANÇA</small><h2>Selecionar cliente</h2><p>Escolha o contato desta entrega. Essa escolha será usada somente nesta cobrança.</p></div><button class="modal-close" id="closeChargeContact">×</button></div><input id="chargeContactSearch" class="charge-contact-search" type="search" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" placeholder="Pesquisar nome ou telefone"><div class="contact-options" id="chargeContactOptions"></div></div>';
  document.body.appendChild(overlay);
  const search=overlay.querySelector("#chargeContactSearch");
  const options=overlay.querySelector("#chargeContactOptions");

  // O nome da referência é apenas o valor inicial. Depois que o modal abre,
  // o campo é uma pesquisa completamente independente e pode ser apagado/trocado.
  search.value=String(initialTerm||"");

  const render=()=>{
    const q=normalizeSearch(search.value);
    const list=googleContactsCache.filter(p=>!q||normalizeSearch(contactSearchText(p)).includes(q)).slice(0,80);
    options.innerHTML=list.length
      ?list.map((p,i)=>'<button class="contact-option" data-contact="'+i+'"><strong>'+esc(googleContactName(p))+'</strong><span>'+esc(contactPhone(p)||"Sem telefone")+'</span></button>').join("")
      :'<p style="padding:16px;color:#9aa6b2">Nenhum contato encontrado.</p>';
    options.querySelectorAll(".contact-option").forEach(btn=>btn.onclick=()=>{
      const person=list[Number(btn.dataset.contact)];
      overlay.remove();
      if(!contactPhone(person)){alert("Este contato não possui telefone cadastrado.");return;}
      openWhatsappCharge(e,person);
    });
  };

  // Escuta input + teclado para garantir que apagar/trocar o texto sempre atualize a lista.
  search.addEventListener("input",render);
  search.addEventListener("keyup",render);
  search.addEventListener("change",render);
  overlay.querySelector("#closeChargeContact").onclick=()=>overlay.remove();

  // Recarrega do Firestore para a pesquisa manual não depender de uma lista antiga.
  try{
    const snap=await db.collection("contatosGoogle").get();
    googleContactsCache=snap.docs.map(d=>d.data());
    googleContactsDbLoaded=true;
  }catch(err){}

  render();
  setTimeout(()=>{search.focus();search.setSelectionRange(search.value.length,search.value.length);},50);
}

function googleContactsStatusText(){
  return googleContactsCache.length ? googleContactsCache.length+" contatos no banco" : "Contatos ainda não sincronizados";
}
function setGoogleContactsMessage(msg){
  const el=document.querySelector("#googleContactsMsg");
  if(el)el.textContent=msg;
}
function googleContactDocId(person,index){
  const raw=String(person.resourceName||((person.names?.[0]?.displayName||"")+"|"+(person.phoneNumbers?.[0]?.value||""))||("contato-"+index));
  try{
    return "g_"+btoa(unescape(encodeURIComponent(raw))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"").slice(0,140);
  }catch(e){
    return "g_"+encodeURIComponent(raw).slice(0,140);
  }
}
async function loadGoogleContactsFromDb(){
  if(googleContactsDbLoaded) return googleContactsCache;
  try{
    const snap=await db.collection("contatosGoogle").get();
    googleContactsCache=snap.docs.map(d=>d.data());
    googleContactsDbLoaded=true;
    return googleContactsCache;
  }catch(err){
    googleContactsDbLoaded=true;
    setGoogleContactsMessage("Não foi possível carregar os contatos salvos.");
    return [];
  }
}
async function saveGoogleContactsToDb(people){
  const incomingIds=new Set();
  const existingSnap=await db.collection("contatosGoogle").get();
  const operations=[];
  people.forEach((person,index)=>{
    const id=googleContactDocId(person,index);
    incomingIds.add(id);
    operations.push({
      type:"set",
      id,
      data:{
        resourceName:person.resourceName||"",
        names:person.names||[],
        phoneNumbers:person.phoneNumbers||[],
        nome:googleContactName(person),
        telefone:contactPhone(person),
        atualizadoEm:firebase.firestore.FieldValue.serverTimestamp()
      }
    });
  });
  existingSnap.docs.forEach(doc=>{
    if(!incomingIds.has(doc.id)) operations.push({type:"delete",ref:doc.ref});
  });
  for(let i=0;i<operations.length;i+=400){
    const batch=db.batch();
    operations.slice(i,i+400).forEach(op=>{
      if(op.type==="delete") batch.delete(op.ref);
      else batch.set(db.collection("contatosGoogle").doc(op.id),op.data,{merge:true});
    });
    await batch.commit();
  }
  googleContactsCache=people;
  googleContactsDbLoaded=true;
}
async function fetchGoogleContactsFromGoogle(token){
  const people=[];
  let pageToken="";
  do{
    const params=new URLSearchParams({personFields:"names,phoneNumbers,metadata",pageSize:"500"});
    if(pageToken)params.set("pageToken",pageToken);
    const res=await fetch("https://people.googleapis.com/v1/people/me/connections?"+params.toString(),{
      headers:{Authorization:"Bearer "+token}
    });
    if(res.status===401)throw new Error("AUTH_EXPIRED");
    if(!res.ok)throw new Error("Google Contacts: HTTP "+res.status);
    const data=await res.json();
    people.push(...(data.connections||[]));
    pageToken=data.nextPageToken||"";
  }while(pageToken);
  return people;
}
function initGoogleContactsClient(){
  if(!GOOGLE_CONTACTS_CLIENT_ID || !window.google?.accounts?.oauth2)return false;
  if(googleContactsTokenClient)return true;
  googleContactsTokenClient=google.accounts.oauth2.initTokenClient({
    client_id:GOOGLE_CONTACTS_CLIENT_ID,
    scope:GOOGLE_CONTACTS_SCOPE,
    callback:async response=>{
      if(response.error){
        setGoogleContactsMessage("Autorização cancelada.");
        return;
      }
      try{
        setGoogleContactsMessage("Baixando contatos do Google...");
        const people=await fetchGoogleContactsFromGoogle(response.access_token);
        setGoogleContactsMessage("Salvando "+people.length+" contatos no banco...");
        await saveGoogleContactsToDb(people);
        googleContactsToken=response.access_token;
        showCharges();
        setGoogleContactsMessage(people.length+" contatos atualizados no banco.");
      }catch(err){
        setGoogleContactsMessage(err.message==="AUTH_EXPIRED"?"A autorização expirou. Tente atualizar novamente.":"Não foi possível carregar os contatos do Google.");
      }
    }
  });
  return true;
}
function updateGoogleContacts(){
  if(!initGoogleContactsClient()){
    if(!GOOGLE_CONTACTS_CLIENT_ID)alert("Falta cadastrar o OAuth Client ID do Google Cloud.");
    else alert("O componente do Google ainda está carregando. Tente novamente.");
    return;
  }
  const prompt=googleContactsCache.length?"":"consent";
  googleContactsTokenClient.requestAccessToken({prompt});
}
function findContactsForDelivery(e){
  const key=deliveryAddressKey(e);
  if(!key)return [];
  return googleContactsCache.filter(p=>contactMatches(p,key)&&contactPhone(p));
}
function findContactsForName(e){
  const nome=String(e.enderecoReferencia||"").trim();
  if(!nome)return [];
  return googleContactsCache.filter(p=>contactPhone(p)&&contactNameMatches(p,nome));
}
function openChargeMatchesPicker(e,matches,titleText){
  const overlay=document.createElement("div");
  overlay.className="modal-overlay";
  overlay.innerHTML='<div class="modal-card charge-modal"><div class="modal-head"><div><small>COBRANÇA</small><h2>Escolha o cliente</h2><p>'+esc(titleText)+'</p></div><button class="modal-close" id="closeCharge">×</button></div><div class="contact-options">'+matches.map((p,i)=>'<button class="contact-option" data-contact="'+i+'"><strong>'+esc(googleContactName(p))+'</strong><span>'+esc(contactPhone(p))+'</span></button>').join("")+'</div></div>';
  document.body.appendChild(overlay);
  overlay.querySelector("#closeCharge").onclick=()=>overlay.remove();
  overlay.querySelectorAll(".contact-option").forEach(btn=>btn.onclick=()=>{
    const person=matches[Number(btn.dataset.contact)];
    overlay.remove();
    openWhatsappCharge(e,person);
  });
}
async function startCharge(id){
  const e=currentDocs.find(x=>x.id===id);if(!e)return;
  if(!googleContactsDbLoaded)await loadGoogleContactsFromDb();

  // SEM ENDEREÇO: a referência é o nome do cliente. Não procura pela chave de endereço.
  if(e.semEndereco){
    const nome=String(e.enderecoReferencia||"").trim();
    if(nome){
      const matches=findContactsForName(e);
      if(matches.length>=1){
        // Para referência/nome, sempre usamos o seletor com campo de pesquisa.
        // O nome informado pelo entregador entra apenas como busca inicial;
        // o usuário pode apagar e pesquisar qualquer outro contato.
        openChargeContactPicker(e,nome);
        return;
      }
    }
    openChargeContactPicker(e,nome);
    return;
  }

  // COM ENDEREÇO: procura exclusivamente pela chave formada por prédio/bloco/apartamento.
  const matches=findContactsForDelivery(e);
  if(matches.length===1){openWhatsappCharge(e,matches[0]);return;}
  if(matches.length>1){
    openChargeMatchesPicker(e,matches,"Encontramos "+matches.length+" contatos para "+deliveryAddressKey(e)+".");
    return;
  }

  // Endereço informado, mas nenhum contato localizado.
  openChargeContactPicker(e,"");
}
async function markCharged(id){
  const e=currentDocs.find(x=>x.id===id);if(!e)return;
  if(!confirm("Confirmar que este cliente já foi cobrado?"))return;
  try{
    await db.collection("entregas").doc(e.id).update({
      cobrancaFeita:true,
      cobradoEm:firebase.firestore.FieldValue.serverTimestamp()
    });
  }catch(err){
    alert("Não foi possível registrar a cobrança.");
  }
}
function chargeAction(e){
  if(!e.realizada || e.resultadoPagamento==="PAGO" || e.cobrancaFeita || (e.pagamentoInicial!=="NAO_PAGO" && e.resultadoPagamento!=="NAO_PAGO"))return "";
  return '<div class="charge-actions"><button class="row-action charge-btn" onclick="startCharge(\''+esc(e.id)+'\')">COBRAR NO WHATSAPP</button><button class="row-action charged-btn" onclick="markCharged(\''+esc(e.id)+'\')">JÁ COBREI</button></div>';
}
function renderChargeRow(e){
  const key=deliveryAddressKey(e);
  return '<div class="delivery-row charge-row"><div class="row-main"><strong>'+esc(formatEndereco(e))+'</strong><small>'+esc((e.dia?historyDateLabel(e.dia):"Sem data")+(key?" • "+key:""))+'</small></div><div class="row-end">'+valueText(e)+chargeAction(e)+'</div></div>';
}
function isPendingCharge(e){
  return !!e.realizada&&!e.cobrancaFeita&&e.resultadoPagamento!=="PAGO"&&(e.pagamentoInicial==="NAO_PAGO"||e.resultadoPagamento==="NAO_PAGO");
}
function showCharges(){
  setActive("charges");setTitle("Cobranças");
  const unpaid=currentDocs.filter(isPendingCharge);
  const total=unpaid.reduce((sum,e)=>sum+Number(e.valorCompraCentavos||0),0);
  document.querySelector("#content").innerHTML='<div class="page-head"><p>Clientes que ainda não pagaram. Ficam aqui até você tocar em “Já cobrei”.</p></div><article class="panel"><div class="panel-head"><div><h3>'+plural(unpaid.length,"cliente para cobrar","clientes para cobrar")+'</h3></div><strong class="charge-total">'+money(total)+'</strong></div><div class="delivery-list">'+(unpaid.length?unpaid.map(renderChargeRow).join(""):renderEmpty("Nenhuma cobrança pendente."))+'</div></article><div class="panel charge-connection"><div><h3>Contatos do Google</h3><p id="googleContactsMsg">'+esc(googleContactsStatusText())+'. Cadastrou cliente novo no Google? Atualize aqui.</p></div><button class="modal-secondary" id="googleContactsButton">'+(googleContactsCache.length?"ATUALIZAR CONTATOS":"CONECTAR CONTATOS")+'</button></div>';
  document.getElementById("googleContactsButton").onclick=updateGoogleContacts;
  if(!googleContactsDbLoaded){
    loadGoogleContactsFromDb().then(()=>showCharges());
  }
}

function icon(name){return '<svg class="icon" aria-hidden="true"><use href="#i-'+name+'"></use></svg>';}
function plural(n,one,many){return n+" "+(n===1?one:many);}
function setSyncStatus(ok,text){
  const status=document.querySelector(".status");
  if(status){status.classList.toggle("off",!ok);status.innerHTML='● '+(ok?"Conectado":"Sem conexão")+'<br><small>'+esc(text)+'</small>';}
  const badge=document.querySelector(".sync-badge");
  if(badge){badge.classList.toggle("off",!ok);badge.innerHTML='<i></i> '+(ok?"Sincronizado":"Sem conexão");}
}
window.addEventListener("offline",()=>setSyncStatus(false,"Verifique a internet"));
window.addEventListener("online",()=>setSyncStatus(true,"Sincronizado em tempo real"));
function money(c){return (Number(c||0)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});}
// Centavos, ou null se vazio/inválido. Aceita 12,50  12.50  1.250  1.250,00
function parseMoney(v){
  const s=String(v||"").replace(/R\$/g,"").replace(/\s/g,"");
  let n;
  if(/^(\d+|\d{1,3}(\.\d{3})+)(,\d{0,2})?$/.test(s))n=Number(s.replace(/\./g,"").replace(",","."));
  else if(/^\d+\.\d{1,2}$/.test(s))n=Number(s);
  else return null;
  return Math.round(n*100);
}
function moneyIsInvalid(v){return String(v||"").trim()!==""&&parseMoney(v)===null;}
function todayKey(){const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
function formatEndereco(e){
  if(e.semEndereco) return e.enderecoReferencia?"Sem endereço • "+e.enderecoReferencia:"Sem endereço";
  const parts=[e.predio&&"Prédio\u00a0"+e.predio,e.bloco&&"Bloco\u00a0"+e.bloco,e.apartamento&&"Apto\u00a0"+e.apartamento].filter(Boolean);
  return parts.join(" • ")||(e.enderecoReferencia||"Endereço não informado");
}
function paymentLabel(e){return e.pagamentoInicial==="PAGO_ADIANTADO"?"Pago adiantado":e.pagamentoInicial==="NAO_PAGO"?"Não pago":e.pagamentoInicial==="NAO_INFORMADO"?"Não informado":"—";}

function initFirebase(){
  try{
    if(!window.FIREBASE_CONFIG?.projectId) throw new Error("Configuração Firebase ausente.");
    firebase.initializeApp(window.FIREBASE_CONFIG);
    auth=firebase.auth(); db=firebase.firestore();
    auth.onAuthStateChanged(user=>{
      currentUser=user||null;
      if(user){hideLogin();startListener();showHome();}
      else {stopListener();showLogin();}
    });
  }catch(e){showFatal("Falha ao iniciar o Firebase: "+e.message);}
}
function showFatal(msg){document.body.innerHTML='<div class="fatal"><h2>Firebase</h2><p>'+msg+'</p></div>';}
function showLogin(){
  let el=document.getElementById("loginOverlay"); if(el)return;
  el=document.createElement("div");el.id="loginOverlay";el.className="login-overlay";
  el.innerHTML='<div class="login-card"><img class="logo" src="./icon-192.png?v=2" alt="" width="46" height="46"><small>PAINEL DO RESPONSÁVEL</small><h1>Entrar no sistema</h1><p>Use o seu e-mail e a sua senha.</p><label>E-mail<input id="loginEmail" type="email" autocomplete="username" placeholder="seu@email.com"></label><label>Senha<input id="loginPassword" type="password" autocomplete="current-password" placeholder="Senha"></label><button class="primary" id="loginButton">ENTRAR</button><div id="loginMsg" class="save-msg"></div></div>';
  document.body.appendChild(el);
  document.getElementById("loginButton").onclick=login;
  ["loginEmail","loginPassword"].forEach(id=>document.getElementById(id).addEventListener("keydown",e=>{if(e.key==="Enter")login();}));
}
function hideLogin(){document.getElementById("loginOverlay")?.remove();}
async function login(){
  const email=document.getElementById("loginEmail")?.value.trim(),password=document.getElementById("loginPassword")?.value||"",msg=document.getElementById("loginMsg");
  if(!email||!password){msg.textContent="Informe e-mail e senha.";msg.className="save-msg error";return;}
  try{await auth.signInWithEmailAndPassword(email,password);}
  catch(e){msg.textContent="Não foi possível entrar. Confira os dados.";msg.className="save-msg error";}
}
async function logout(){try{await auth.signOut();}catch(e){}}

function stopListener(){if(entregasUnsub){entregasUnsub();entregasUnsub=null;}currentDocs=[];}
function startListener(){
  if(entregasUnsub)return;
  entregasUnsub=db.collection("entregas").onSnapshot(snap=>{
    currentDocs=snap.docs.filter(d=>d.data().tipoDocumento!=="exclusao_entrega"&& !["config_entregador_publico","config_repasse_entregador"].includes(d.id)&&!["configuracao_entregador","configuracao_repasse_entregador"].includes(d.data().tipoDocumento)).map(d=>Object.assign({id:d.id},d.data()));
    setSyncStatus(true,"Sincronizado em tempo real");
    renderCurrentPage();
    backfillDeliveryPayout();
    cleanOldDeliveries(snap);
  },e=>{
    setSyncStatus(false,"Erro: "+(e.code||"leitura"));
    currentDocs=[];
    renderCurrentPage();
  });
}
// Toda exclusão deixa o registro "__excluida__"; sem ele a entrega pode voltar
// pela sincronização atrasada do celular.
function addDeletionToBatch(batch,e){
  const col=db.collection("entregas");
  const tombstoneData={tipoDocumento:"exclusao_entrega",firestoreId:String(e.id),pwaLocalId:e.pwaLocalId||null,excluidaEm:firebase.firestore.FieldValue.serverTimestamp()};
  batch.set(col.doc("__excluida__"+String(e.id)),tombstoneData);
  if(e.pwaLocalId)batch.set(col.doc("__excluida_pwa__"+encodeURIComponent(String(e.pwaLocalId))),tombstoneData);
  batch.delete(col.doc(String(e.id)));
}
// Guarda só os 3 últimos dias trabalhados. Ficam de fora da limpeza as cobranças
// em aberto (até marcar "JÁ COBREI") e as entregas que nunca foram finalizadas.
const WORKED_DAYS_KEPT=3;
let lastCleanupCutoff=null;
function expiredDeliveries(docs,today){
  const validDay=e=>/^\d{4}-\d{2}-\d{2}$/.test(e.dia||"")&&e.dia<=today;
  const done=docs.filter(e=>!!e.realizada&&validDay(e));
  const cutoff=[...new Set(done.map(e=>e.dia))].sort().reverse()[WORKED_DAYS_KEPT-1];
  return {cutoff,items:cutoff?done.filter(e=>e.dia<cutoff&&!isPendingCharge(e)):[]};
}
async function cleanOldDeliveries(snap){
  // Só decide com a lista completa confirmada pelo servidor.
  if(snap.metadata.fromCache)return;
  const {cutoff,items}=expiredDeliveries(currentDocs,todayKey());
  if(!cutoff||cutoff===lastCleanupCutoff)return;
  lastCleanupCutoff=cutoff;
  try{
    for(let i=0;i<items.length;i+=150){
      const batch=db.batch();
      items.slice(i,i+150).forEach(e=>addDeletionToBatch(batch,e));
      await batch.commit();
    }
  }catch(err){
    lastCleanupCutoff=null;
    console.error("Falha ao limpar entregas antigas:",err);
  }
}
async function backfillDeliveryPayout(){
  try{
    const config=await getConfig();
    const cents=Number(config.valorEntregaCentavos||0);
    if(!Number.isFinite(cents)||cents<0)return;

    // Publica somente a taxa (sem a mensagem privada de cobrança) no documento
    // que o Modo Entregador já acompanha dentro da coleção entregas.
    // A configuração original continua protegida em configuracoes/entregador.
    const configRef=db.collection("entregas").doc("config_entregador_publico");
    const configSnap=await configRef.get();
    const published=configSnap.exists?configSnap.data():null;
    if(!published||published.tipoDocumento!=="configuracao_entregador"||Number(published.valorEntregaCentavos)!==cents){
      await configRef.set({
        tipoDocumento:"configuracao_entregador",
        valorEntregaCentavos:cents,
        atualizadoEm:firebase.firestore.FieldValue.serverTimestamp()
      },{merge:true});
    }

    if(cents<=0)return;
    const missing=currentDocs.filter(e=>e.dia===todayKey()&&Number(e.valorEntregaCentavos||0)!==cents);
    for(let i=0;i<missing.length;i+=450){
      const batch=db.batch();
      missing.slice(i,i+450).forEach(e=>{
        batch.set(db.collection("entregas").doc(String(e.id)),{valorEntregaCentavos:cents},{merge:true});
      });
      await batch.commit();
    }
  }catch(e){
    console.error("Falha ao publicar a taxa do entregador:",e);
  }
}
function setActive(page){document.querySelectorAll("[data-page]").forEach(b=>b.classList.toggle("active",b.dataset.page===page));}
function setTitle(title){document.querySelector("#pageTitle").textContent=title;}
function renderEmpty(msg="Nenhuma entrega encontrada."){return '<div class="empty">'+icon("box")+'<strong>'+msg+'</strong></div>';}
function chip(text,kind){return '<span class="chip '+kind+'">'+esc(text)+'</span>';}
function paymentMethodLabel(v){const f=String(v||"").toUpperCase();return f.includes("CART")?"Cartão":f.includes("DINHE")?"Dinheiro":v||"";}
function paymentChip(e){
  if(!e.realizada)return e.pagamentoInicial==="PAGO_ADIANTADO"?chip("Pago adiantado","ok"):e.pagamentoInicial==="NAO_PAGO"?chip("Não pago","warn"):chip("Pagamento não informado","mute");
  if(e.resultadoPagamento==="PAGO"){
    const method=paymentMethodLabel(e.formaPagamento);
    return chip(method?"Pago • "+method:e.pagamentoInicial==="PAGO_ADIANTADO"?"Pago adiantado":"Pago","ok");
  }
  return e.cobrancaFeita?chip("Cobrado","info"):chip("Não pago","bad");
}
function valueText(e){return e.valorCompraCentavos==null?'<b class="no-value">Sem valor</b>':'<b>'+money(e.valorCompraCentavos)+'</b>';}
function deliveryRow(e){
  const obs=e.realizada?String(e.observacao||"").trim():"";
  return '<div class="delivery-row"><div class="row-main"><strong>'+esc(formatEndereco(e))+'</strong><div class="row-tags">'+paymentChip(e)+'</div>'+(obs?'<p class="row-note">'+esc(obs)+'</p>':'')+'</div><div class="row-end">'+valueText(e)+deliveryActions(e)+'</div></div>';
}
function renderHomeData(){
  const today=currentDocs.filter(e=>e.dia===todayKey()),pending=today.filter(e=>!e.realizada),done=today.filter(e=>!!e.realizada),tips=done.reduce((s,e)=>s+Number(e.caixinhaCentavos||0),0);
  const set=(sel,val)=>{const el=document.querySelector(sel);if(el)el.textContent=val;};
  set("#homeTotal",today.length);
  set("#homePending",pending.length);
  set("#homeDone",done.length);
  const list=document.querySelector("#homePendingList");
  if(list)list.innerHTML=pending.length?pending.map(deliveryRow).join(""):renderEmpty("Nenhuma entrega pendente hoje.");

  getConfig().then(c=>{
    const ganhoEntregas=Number(c.valorEntregaCentavos||0)*done.length;
    set("#homePay",money(ganhoEntregas+tips));
    const rows=document.querySelector(".home-summary-rows");
    if(rows)rows.innerHTML=
      '<div>'+plural(done.length,"entrega realizada","entregas realizadas")+' <b>'+money(ganhoEntregas)+'</b></div>'+
      '<div>Caixinhas <b>'+money(tips)+'</b></div>';
  });
}
function showHome(){
  setActive("home");setTitle("Início");
  const date=new Date().toLocaleDateString("pt-BR",{weekday:"long",day:"numeric",month:"long"});
  document.querySelector("#content").innerHTML=
    '<p class="page-date">'+date+'</p>'+
    '<div class="stats home-stats"><article><small>Entregas hoje</small><strong id="homeTotal">0</strong></article>'+
    '<article class="warn"><small>Pendentes</small><strong id="homePending">0</strong></article>'+
    '<article class="ok"><small>Realizadas</small><strong id="homeDone">0</strong></article></div>'+
    '<div class="columns"><article class="panel"><div class="panel-head"><h3>Pendentes agora</h3><span class="live-dot">Ao vivo</span></div><div class="delivery-list" id="homePendingList"></div></article>'+
    '<article class="panel home-summary"><h3>Pagar ao entregador hoje</h3><strong class="big-value" id="homePay">R$ 0,00</strong><div class="rows home-summary-rows"></div></article></div>';
  renderHomeData();
}
function esc(v){return String(v??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[m]));}
function openDelivery(id){
  const e=currentDocs.find(x=>x.id===id); if(!e)return;
  const overlay=document.createElement("div"); overlay.className="modal-overlay"; overlay.id="deliveryModal";
  overlay.innerHTML='<div class="modal-card"><div class="modal-head"><div><small>ENTREGA</small><h2>'+esc(formatEndereco(e))+'</h2></div><button class="modal-close" id="closeDelivery">×</button></div>'+
    '<div class="form-grid"><label>Prédio<input id="editPredio" type="text" inputmode="numeric" pattern="[0-9]*" oninput="this.value=this.value.replace(/[^0-9]/g,&quot;&quot;)" value="'+esc(e.predio||"")+'"></label><label>Bloco<input id="editBloco" value="'+esc(e.bloco||"")+'"></label><label>Apartamento<input id="editApto" type="text" inputmode="numeric" pattern="[0-9]*" oninput="this.value=this.value.replace(/[^0-9]/g,&quot;&quot;)" value="'+esc(e.apartamento||"")+'"></label><label>Valor da compra<input id="editValor" inputmode="decimal" value="'+(e.valorCompraCentavos==null?"":(Number(e.valorCompraCentavos)/100).toLocaleString("pt-BR",{minimumFractionDigits:2}))+'"></label></div>'+
    '<label class="check-line"><input id="editSemEndereco" type="checkbox" '+(e.semEndereco?"checked":"")+'> Entrega sem endereço</label>'+
    '<label class="full-field">Endereço / referência<textarea id="editReferencia">'+esc(e.enderecoReferencia||"")+'</textarea></label>'+
    '<label class="full-field">Pagamento inicial<select id="editPagamento"><option value="PAGO_ADIANTADO">Pago adiantado</option><option value="NAO_PAGO">Não pago</option><option value="NAO_INFORMADO">Não informado</option></select></label>'+
    '<div class="modal-actions"><button class="danger" id="deleteDelivery">EXCLUIR ENTREGA</button><button class="primary" id="saveDelivery">SALVAR ALTERAÇÕES</button></div><div id="editMsg" class="save-msg"></div></div>';
  document.body.appendChild(overlay);
  document.getElementById("editPagamento").value=e.pagamentoInicial||"NAO_INFORMADO";
  document.getElementById("closeDelivery").onclick=()=>overlay.remove();
  document.getElementById("saveDelivery").onclick=async()=>{
    const msg=document.getElementById("editMsg");
    const valor=parseMoney(document.getElementById("editValor").value);
    if(moneyIsInvalid(document.getElementById("editValor").value)){msg.textContent="Confira o valor da compra.";msg.className="save-msg error";return;}
    const form={predio:document.getElementById("editPredio").value.trim(),bloco:document.getElementById("editBloco").value.trim(),apartamento:document.getElementById("editApto").value.trim(),semEndereco:document.getElementById("editSemEndereco").checked,enderecoReferencia:document.getElementById("editReferencia").value.trim(),valorCompraCentavos:valor,pagamentoInicial:document.getElementById("editPagamento").value};
    // Grava só o que foi mudado nesta janela, para não desfazer o que o
    // entregador registrou (pagamento, finalização) enquanto ela estava aberta.
    const before={predio:e.predio||"",bloco:e.bloco||"",apartamento:e.apartamento||"",semEndereco:!!e.semEndereco,enderecoReferencia:e.enderecoReferencia||"",valorCompraCentavos:e.valorCompraCentavos??null,pagamentoInicial:e.pagamentoInicial||"NAO_INFORMADO"};
    const updated=Object.fromEntries(Object.entries(form).filter(([k,v])=>v!==before[k]));
    try{if(Object.keys(updated).length)await db.collection("entregas").doc(e.id).update(updated);msg.textContent="Alterações salvas.";msg.className="save-msg ok";setTimeout(()=>overlay.remove(),500);}
    catch(err){msg.textContent="Não foi possível salvar.";msg.className="save-msg error";}
  };
  document.getElementById("deleteDelivery").onclick=async()=>{
    if(!confirm("Excluir esta entrega? Essa ação não poderá ser desfeita."))return;
    try{
      const batch=db.batch();
      addDeletionToBatch(batch,e);
      await batch.commit();
      overlay.remove();
    }
    catch(err){const msg=document.getElementById("editMsg");msg.textContent="Não foi possível excluir.";msg.className="save-msg error";}
  };
}
async function nextDashboardDeliveryId(){
  const ref=db.collection("configuracoes").doc("entregador");
  return db.runTransaction(async transaction=>{
    const snap=await transaction.get(ref);
    const current=Number(snap.exists?snap.data().proximoIdDashboard:null);
    const next=Number.isInteger(current)&&current<0 ? current-1 : -1;
    transaction.set(ref,{proximoIdDashboard:next},{merge:true});
    return next;
  });
}
function openNewDelivery(){
  const overlay=document.createElement("div"); overlay.className="modal-overlay"; overlay.id="deliveryModal";
  overlay.innerHTML='<div class="modal-card"><div class="modal-head"><div><small>NOVA ENTREGA</small><h2>Registrar entrega</h2></div><button class="modal-close" id="closeDelivery">×</button></div>'+
    '<div class="form-grid"><label>Prédio<input id="newPredio" type="text" inputmode="numeric" pattern="[0-9]*" oninput="this.value=this.value.replace(/[^0-9]/g,&quot;&quot;)"></label><label>Bloco<input id="newBloco"></label><label>Apartamento<input id="newApto" type="text" inputmode="numeric" pattern="[0-9]*" oninput="this.value=this.value.replace(/[^0-9]/g,&quot;&quot;)"></label><label>Valor da compra<input id="newValor" inputmode="decimal" placeholder="0,00"></label></div>'+
    '<label class="check-line"><input id="newSemEndereco" type="checkbox"> Entrega sem endereço</label>'+
    '<label class="full-field">Endereço / referência<textarea id="newReferencia"></textarea></label>'+
    '<label class="full-field">Pagamento inicial<select id="newPagamento"><option value="PAGO_ADIANTADO">Pago adiantado</option><option value="NAO_PAGO">Não pago</option><option value="NAO_INFORMADO">Não informado</option></select></label>'+
    '<div class="modal-actions"><button class="modal-secondary" id="cancelNew">CANCELAR</button><button class="primary" id="createDelivery">ADICIONAR ENTREGA</button></div><div id="newMsg" class="save-msg"></div></div>';
  document.body.appendChild(overlay);
  document.getElementById("closeDelivery").onclick=()=>overlay.remove();
  document.getElementById("cancelNew").onclick=()=>overlay.remove();
  document.getElementById("createDelivery").onclick=async()=>{
    const valor=parseMoney(document.getElementById("newValor").value);
    const msg=document.getElementById("newMsg");
    if(moneyIsInvalid(document.getElementById("newValor").value)){msg.textContent="Confira o valor da compra.";msg.className="save-msg error";return;}
    const data={dia:todayKey(),predio:document.getElementById("newPredio").value.trim(),bloco:document.getElementById("newBloco").value.trim(),apartamento:document.getElementById("newApto").value.trim(),semEndereco:document.getElementById("newSemEndereco").checked,enderecoReferencia:document.getElementById("newReferencia").value.trim(),valorCompraCentavos:valor,pagamentoInicial:document.getElementById("newPagamento").value,resultadoPagamento:"",formaPagamento:"",caixinhaCentavos:0,observacao:"",realizada:false,cobrancaFeita:false,sincronizacao:"SINCRONIZADA"};
    try{
      const idNumber=await nextDashboardDeliveryId();
      const id=String(idNumber);
      await db.collection("entregas").doc(id).set({...data,id:idNumber,
        // Sem este campo o Modo Entregador não consegue enviar a finalização.
        pwaLocalId:"firestore:"+id,
        atualizadoEm:firebase.firestore.FieldValue.serverTimestamp()});
      overlay.remove();
    }catch(err){msg.textContent="Não foi possível adicionar.";msg.className="save-msg error";}
  };
}
function deliveryActions(e){return '<button class="row-action" onclick="openDelivery(\''+esc(e.id)+'\')">EDITAR</button>';}

function showDeliveries(){
  setActive("deliveries");setTitle("Entregas");
  const pending=currentDocs.filter(e=>e.dia===todayKey()&&!e.realizada);
  document.querySelector("#content").innerHTML='<div class="page-head"><p>Entregas de hoje que ainda não foram finalizadas.</p><button class="primary add-btn" id="addDelivery">+ NOVA ENTREGA</button></div><article class="panel"><div class="panel-head"><h3>'+plural(pending.length,"pendente","pendentes")+'</h3><span class="live-dot">Ao vivo</span></div><div class="delivery-list" id="pageList">'+(pending.length?pending.map(deliveryRow).join(""):renderEmpty("Nenhuma entrega pendente hoje."))+'</div></article>';
  document.querySelector("#addDelivery").onclick=openNewDelivery;
}
function historyDateLabel(key){
  const parts=String(key||"").split("-");
  if(parts.length!==3)return key;
  return parts[2]+"/"+parts[1]+"/"+parts[0];
}
function renderDoneGroup(docs,key){
  const items=docs.filter(e=>e.dia===key);
  if(!items.length)return "";
  const unpaid=items.filter(isPendingCharge).length;
  return '<section class="panel history-day"><div class="panel-head"><div><h3>'+historyDateLabel(key)+(key===todayKey()?" • Hoje":"")+'</h3><small>'+plural(items.length,"entrega","entregas")+'</small></div>'+(unpaid?chip(plural(unpaid,"cobrança pendente","cobranças pendentes"),"bad"):chip("Sem cobranças","ok"))+'</div><div class="delivery-list">'+items.map(deliveryRow).join("")+'</div></section>';
}
function showDone(){
  setActive("done");setTitle("Realizadas");
  const workedDates=[...new Set(currentDocs.filter(e=>!!e.realizada&&e.dia).map(e=>e.dia))]
    .sort((a,b)=>String(b).localeCompare(String(a)))
    .slice(0,3);
  const recentDone=currentDocs.filter(e=>!!e.realizada&&workedDates.includes(e.dia));
  const groups=workedDates.map(key=>renderDoneGroup(recentDone,key)).join("");
  document.querySelector("#content").innerHTML='<div class="page-head"><p>Os 3 últimos dias trabalhados.</p></div><div class="history-groups">'+(groups||'<article class="panel">'+renderEmpty("Nenhuma entrega realizada registrada.")+'</article>')+'</div>';
}
async function showFinance(){
  setActive("finance");setTitle("Financeiro");
  const todayDone=currentDocs.filter(e=>e.dia===todayKey()&&!!e.realizada);
  const totalVendas=todayDone.reduce((sum,e)=>sum+Number(e.valorCompraCentavos||0),0);
  const pagoCartao=todayDone.filter(e=>e.resultadoPagamento==="PAGO"&&String(e.formaPagamento||"").toUpperCase().includes("CART")).reduce((sum,e)=>sum+Number(e.valorCompraCentavos||0),0);
  const pagoDinheiro=todayDone.filter(e=>e.resultadoPagamento==="PAGO"&&String(e.formaPagamento||"").toUpperCase().includes("DINHE")).reduce((sum,e)=>sum+Number(e.valorCompraCentavos||0),0);
  const cobrancas=todayDone.filter(e=>e.resultadoPagamento!=="PAGO"&&(
    e.pagamentoInicial==="NAO_PAGO" || e.resultadoPagamento==="NAO_PAGO"
  )).reduce((sum,e)=>sum+Number(e.valorCompraCentavos||0),0);

  const sumPaid=test=>todayDone.filter(e=>e.resultadoPagamento==="PAGO"&&test(String(e.formaPagamento||"").toUpperCase())).reduce((sum,e)=>sum+Number(e.valorCompraCentavos||0),0);
  const pagoAdiantado=sumPaid(f=>!f.includes("CART")&&!f.includes("DINHE"));
  document.querySelector("#content").innerHTML=
    '<div class="page-head"><p>Compras das entregas realizadas hoje.</p></div>'+
    '<article class="panel finance-total"><h3>Total das entregas</h3><strong class="big-value">'+money(totalVendas)+'</strong><small>'+plural(todayDone.length,"entrega realizada","entregas realizadas")+'</small></article>'+
    '<div class="stats finance-stats">'+
      '<article><small>Cartão</small><strong>'+money(pagoCartao)+'</strong></article>'+
      '<article><small>Dinheiro</small><strong>'+money(pagoDinheiro)+'</strong></article>'+
      '<article><small>Pago adiantado</small><strong>'+money(pagoAdiantado)+'</strong></article>'+
      '<article class="bad"><small>Não pago</small><strong>'+money(cobrancas)+'</strong></article>'+
    '</div>';
}
function loadConfig(){return {valorEntregaCentavos:0};}
async function getConfig(){
  try{
    const snap=await db.collection("configuracoes").doc("entregador").get();
    return snap.exists?Object.assign({valorEntregaCentavos:0,mensagemCobranca:"Total do investimento na sua saúde : {{valor}}"},snap.data()):Object.assign(loadConfig(),{mensagemCobranca:"Total do investimento na sua saúde : {{valor}}"});
  }catch(e){return Object.assign(loadConfig(),{mensagemCobranca:"Total do investimento na sua saúde : {{valor}}"});}
}
function firebaseErrorDetails(error){
  const code=error&&error.code?String(error.code):"sem-codigo";
  const message=error&&error.message?String(error.message):"Erro sem mensagem retornada pelo Firebase.";
  return code+": "+message;
}
async function getDeliveryPayoutConfig(){
  const snap=await db.collection("entregas").doc("config_repasse_entregador").get();
  return snap.exists?Number(snap.data().valorRepasseEntregadorCentavos||0):0;
}
async function saveDeliveryPayoutConfig(){
  const cents=parseMoney(document.querySelector("#valorRepasseEntregador").value),msg=document.querySelector("#savePayoutMsg");
  if(cents===null){msg.textContent="Informe um valor válido.";msg.className="save-msg error";return;}
  try{
    const ref=db.collection("entregas").doc("config_repasse_entregador");
    await ref.set({tipoDocumento:"configuracao_repasse_entregador",valorRepasseEntregadorCentavos:cents,atualizadoEm:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    const saved=await ref.get();
    if(!saved.exists||Number(saved.data().valorRepasseEntregadorCentavos)!==cents)throw new Error("O Firebase não confirmou o valor gravado.");
    document.querySelector("#currentPayoutValue").textContent=money(cents);
    msg.textContent="Repasse salvo e confirmado no Firebase.";msg.className="save-msg ok";
  }catch(e){
    console.error("Falha ao salvar repasse do entregador:",e);
    msg.textContent="Falha ao salvar repasse: "+firebaseErrorDetails(e);
    msg.className="save-msg error";
  }
}
async function saveConfig(){
  const taxa=document.querySelector("#valorEntrega").value;
  const cents=taxa.trim()===""?0:parseMoney(taxa),msg=document.querySelector("#saveMsg");
  if(cents===null){msg.textContent="Informe um valor válido.";msg.className="save-msg error";return;}
  const mensagemCobranca=(document.querySelector("#mensagemCobranca").value||"").trim();
  if(!mensagemCobranca){msg.textContent="Informe a mensagem de cobrança.";msg.className="save-msg error";return;}
  let etapa="configuracoes/entregador";
  try{
    await db.collection("configuracoes").doc("entregador").set({valorEntregaCentavos:cents,mensagemCobranca,atualizadoEm:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    etapa="entregas/config_entregador_publico";
    await db.collection("entregas").doc("config_entregador_publico").set({tipoDocumento:"configuracao_entregador",valorEntregaCentavos:cents,atualizadoEm:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    document.querySelector("#currentValue").textContent=money(cents);
    msg.textContent="Configuração salva nos dois locais do Firebase.";msg.className="save-msg ok";
    backfillDeliveryPayout().catch(e=>console.error("Falha ao atualizar entregas antigas:",e));
  }catch(e){
    console.error("Falha ao salvar configuração em "+etapa,e);
    msg.textContent="Falha em "+etapa+": "+firebaseErrorDetails(e);
    msg.className="save-msg error";
  }
}
// Instalar o painel como aplicativo (PWA)
let installPrompt=null,appInstalled=false;
window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();installPrompt=event;appInstalled=false;renderInstallCard();});
window.addEventListener("appinstalled",()=>{installPrompt=null;appInstalled=true;renderInstallCard();});
if("serviceWorker" in navigator)navigator.serviceWorker.register("./sw.js").catch(()=>{});
function installHelp(){
  const ua=navigator.userAgent;
  if(/iPhone|iPad|iPod/.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1))return "No iPhone: toque no botão Compartilhar do Safari e depois em “Adicionar à Tela de Início”.";
  if(/Android/.test(ua))return "Abra o menu do navegador (três pontinhos) e toque em “Instalar aplicativo” ou “Adicionar à tela inicial”.";
  return "Abra o painel no Chrome, Edge ou Brave e clique no ícone de instalar, no fim da barra de endereço. Se o painel já estiver instalado, abra pelo ícone dele.";
}
function renderInstallCard(){
  const card=document.querySelector("#installCard");if(!card)return;
  const inApp=window.matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;
  if(inApp||appInstalled){card.innerHTML='<div><h3>Aplicativo do painel</h3><p>'+(inApp?"Você já está usando o painel como aplicativo.":"Instalado. Abra pelo ícone “Painel SF”.")+'</p></div>';return;}
  card.innerHTML='<div><h3>Aplicativo do painel</h3><p id="installMsg">Instale o painel no celular ou no computador e abra direto pelo ícone.</p></div><button class="primary" id="installButton">BAIXAR APLICATIVO</button>';
  document.querySelector("#installButton").onclick=async()=>{
    if(!installPrompt){document.querySelector("#installMsg").textContent=installHelp();return;}
    const prompt=installPrompt;installPrompt=null;
    await prompt.prompt();
  };
}
async function showSettings(){
  setActive("settings");setTitle("Configurações");const c=await getConfig();
  document.querySelector("#content").innerHTML='<article class="panel settings-card"><label class="field"><span>Valor pago ao entregador por entrega (R$)</span><input id="valorEntrega" inputmode="decimal" placeholder="0,00" value="'+(c.valorEntregaCentavos?(c.valorEntregaCentavos/100).toLocaleString("pt-BR",{minimumFractionDigits:2}):"")+'"><em>Valor atual: <b id="currentValue">'+money(c.valorEntregaCentavos)+'</b></em></label><label class="field"><span>Mensagem de cobrança no WhatsApp</span><textarea id="mensagemCobranca" rows="4" placeholder="Total do investimento na sua saúde : {{valor}}">'+esc(c.mensagemCobranca||"Total do investimento na sua saúde : {{valor}}")+'</textarea><em>Escreva {{valor}} onde o valor da compra deve aparecer.</em></label><button class="primary" id="saveConfig">SALVAR</button><div id="saveMsg" class="save-msg"></div></article><div class="panel charge-connection install-card" id="installCard"></div><button class="modal-secondary logout" id="logoutButton">SAIR DO PAINEL</button>';
  document.querySelector("#saveConfig").onclick=saveConfig;
  document.querySelector("#logoutButton").onclick=logout;
  renderInstallCard();
}
function renderCurrentPage(){
  const page=document.querySelector("[data-page].active")?.dataset.page||"home";
  if(page==="home")renderHomeData();
  else if(page==="deliveries")showDeliveries();
  else if(page==="done")showDone();
  else if(page==="charges")showCharges();
  else if(page==="finance")showFinance();
  // Esta tela não mostra entregas; redesenhar apagaria o que está sendo digitado.
  else if(page==="settings"&&!document.querySelector("#valorEntrega"))showSettings();
}

document.querySelectorAll("[data-page]").forEach(b=>{
  b.onclick=()=>{
    const page=b.dataset.page;
    if(page==="home")showHome();
    else if(page==="deliveries")showDeliveries();
    else if(page==="done")showDone();
    else if(page==="charges")showCharges();
    else if(page==="finance")showFinance();
    else if(page==="settings")showSettings();
  };
});

initFirebase();