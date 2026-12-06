import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { initializeAppCheck, CustomProvider } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app-check.js";
import { getFirestore, collection, doc, onSnapshot, query, where, limit, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAniT2jFCHtCXfKVmBuLN2rVXMLlMQzAJI",
  authDomain: "sistema-de-entregas-bb409.firebaseapp.com",
  projectId: "sistema-de-entregas-bb409",
  storageBucket: "sistema-de-entregas-bb409.firebasestorage.app",
  messagingSenderId: "751451086790",
  appId: "1:751451086790:web:42bcb80f26758f04d95cc7"
};
let firestore, readyPromise, unsubscribe, unsubscribeConfig;

export function connectFirebase({onRemote,onStatus,onConfig}) {
  if (readyPromise) return readyPromise;
  readyPromise=(async()=>{
    try {
      const app=initializeApp(firebaseConfig,"modo-entregador");
      // O APK Android fornece tokens reais do SDK nativo Play Integrity.
      // O PWA no navegador mantém o fluxo web atual, sem ponte nativa.
      if (window.NativeAppCheck?.getToken) {
        const pending = new Map();
        window.__nativeAppCheckResolve = (id, token, expireTimeMillis, error) => {
          const entry = pending.get(id);
          if (!entry) return;
          pending.delete(id);
          if (error) entry.reject(new Error(error));
          else entry.resolve({ token, expireTimeMillis });
        };
        let sequence = 0;
        initializeAppCheck(app, {
          provider: new CustomProvider({
            getToken: () => new Promise((resolve, reject) => {
              const id = "appcheck_" + (++sequence) + "_" + Date.now();
              pending.set(id, { resolve, reject });
              window.NativeAppCheck.getToken(id);
            })
          }),
          isTokenAutoRefreshEnabled: true
        });
      }
      const auth=getAuth(app);
      firestore=getFirestore(app);
      await signInAnonymously(auth);
      onStatus?.("Conectado ao Firebase");
      const ref=collection(firestore,"entregas");
      unsubscribeConfig=onSnapshot(doc(firestore,"configuracoes","entregadorPublico"),snapshot=>{onConfig?.(snapshot.exists()?Number(snapshot.data().valorEntregaCentavos||0):0)},error=>onStatus?.("Falha ao ler configuração: "+(error.message||"erro").slice(0,90)));
      unsubscribe=onSnapshot(ref,snapshot=>{
        snapshot.docChanges().forEach(change=>{
          if(change.type==="removed")return;
          const d=change.doc, v=d.data(), id=Number(d.id);
          if(!Number.isSafeInteger(id)||id===0)return;
          onRemote?.({firestoreId:d.id,dia:v.dia||"",dataEntrega:v.dia||"",valorEntregaCentavos:v.valorEntregaCentavos??null,predio:v.predio||"",bloco:v.bloco||"",apartamento:v.apartamento||"",semEndereco:!!v.semEndereco,referencia:v.enderecoReferencia||"",valor:v.valorCompraCentavos??null,pagamentoInicial:v.pagamentoInicial||"NAO_INFORMADO",resultadoPagamento:v.resultadoPagamento||"",formaPagamento:v.formaPagamento||"",caixinha:v.caixinhaCentavos||0,observacaoEntrega:v.observacaoEntrega||"",observacaoFinal:v.observacao||"",realizada:!!v.realizada,dataConclusao:v.realizada?(v.atualizadoEm?.toDate?.().toISOString().slice(0,10)||v.dia||""):"",sincronizacao:"SINCRONIZADA",atualizadoEm:v.atualizadoEm?.toDate?.().toISOString()||"",criadoEm:v.criadoEm?.toDate?.().toISOString()||"",localId:v.pwaLocalId||"firestore:"+d.id});
        });
        onStatus?.("Firebase atualizado");
      },error=>onStatus?.("Falha ao receber: "+(error.message||"erro").slice(0,110)));
      return true;
    } catch(e) {
      readyPromise=null;
      onStatus?.("Firebase indisponível: "+(e.message||"erro").slice(0,110));
      throw e;
    }
  })();
  return readyPromise;
}

function candidateId(){return String(-1-Math.floor(Math.random()*8000000000000000))}
export async function sendDelivery(item) {
  if(!firestore)throw new Error("Firebase ainda não conectado.");
  let id=item.firestoreId||null,saved=false,lastError;
  const deliveries=collection(firestore,"entregas");
  for(let attempt=0;attempt<8&&!saved;attempt++){
    const candidate=id||candidateId();
    const data={
      dia:item.dataEntrega||item.dia||"",...(Number(item.valorEntregaCentavos)>0?{valorEntregaCentavos:Number(item.valorEntregaCentavos)}:{}),predio:item.predio||"",bloco:item.bloco||"",apartamento:item.apartamento||"",
      semEndereco:!!item.semEndereco,enderecoReferencia:item.referencia||"",valorCompraCentavos:item.valor??null,
      pagamentoInicial:item.pagamentoInicial||"NAO_INFORMADO",resultadoPagamento:item.resultadoPagamento||"",
      formaPagamento:item.formaPagamento||"",caixinhaCentavos:item.caixinha||0,observacao:item.observacaoFinal||"",
      observacaoEntrega:item.observacaoEntrega||"",realizada:!!item.realizada,sincronizacao:"SINCRONIZADA",
      pwaLocalId:item.localId,atualizadoEm:serverTimestamp()
    };
    if(!item.firestoreId)data.criadoEm=serverTimestamp();
    try{
      id=await runTransaction(firestore,async tx=>{
        // Reuse a prior remote write if the app closed before saving its ID locally.
        let targetRef=item.firestoreId?doc(firestore,"entregas",item.firestoreId):null;
        if(!targetRef){
          const identityQuery=query(deliveries,where("pwaLocalId","==",item.localId),limit(1));
          const identitySnap=await tx.get(identityQuery);
          if(!identitySnap.empty)targetRef=identitySnap.docs[0].ref;
        }
        if(!targetRef)targetRef=doc(firestore,"entregas",candidate);
        const snap=await tx.get(targetRef);
        if(snap.exists()&&snap.data().pwaLocalId!==item.localId)throw new Error("COLISAO_ID");
        tx.set(targetRef,data,{merge:true});
        return targetRef.id;
      });
      saved=true;
    }catch(e){
      lastError=e;
      if(e.message!=="COLISAO_ID"||item.firestoreId)throw e;
      id=null;
    }
  }
  if(!saved)throw lastError||new Error("Não foi possível reservar um ID.");
  return id;
}
export function disconnectFirebase(){unsubscribe?.();unsubscribe=null;unsubscribeConfig?.();unsubscribeConfig=null;firestore=null;readyPromise=null}
