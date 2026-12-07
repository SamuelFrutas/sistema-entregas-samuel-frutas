package br.com.samuelfrutas.modoentregador

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Build
import android.webkit.WebChromeClient
import android.webkit.JavascriptInterface
import android.util.Log
import android.content.ContentValues
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.google.firebase.FirebaseApp
import com.google.firebase.appcheck.FirebaseAppCheck
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory
import org.json.JSONObject
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.ServiceWorkerController
import android.webkit.ServiceWorkerClient
import androidx.webkit.WebViewAssetLoader

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var assetLoader: WebViewAssetLoader
    private lateinit var nativeStorage: NativeStorageBridge
    private lateinit var nativeFirebase: NativeFirebaseBridge

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        FirebaseApp.initializeApp(this)
            ?: throw IllegalStateException("Firebase não configurado. Adicione google-services.json do app Modo Entregador.")
        FirebaseAppCheck.getInstance().installAppCheckProviderFactory(
            PlayIntegrityAppCheckProviderFactory.getInstance()
        )
        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = true
            settings.javaScriptCanOpenWindowsAutomatically = false
            webChromeClient = WebChromeClient()
            nativeStorage = NativeStorageBridge()
            nativeFirebase = NativeFirebaseBridge()
            addJavascriptInterface(nativeFirebase, "NativeFirebase")
            addJavascriptInterface(NativeAppCheckBridge(), "NativeAppCheck")
            addJavascriptInterface(NativeWhatsAppBridge(), "NativeWhatsApp")
            addJavascriptInterface(nativeStorage, "NativeStorage")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest): WebResourceResponse? {
                    return assetLoader.shouldInterceptRequest(request.url)
                }
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest): Boolean {
                    if (request.url.host == "appassets.androidplatform.net") return false
                    if (request.url.scheme == "https" || request.url.scheme == "http") {
                        return try {
                            startActivity(Intent(Intent.ACTION_VIEW, request.url))
                            true
                        } catch (error: Exception) {
                            Log.e("ModoEntregador", "Não foi possível abrir o link externo", error)
                            true
                        }
                    }
                    return true
                }
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            ServiceWorkerController.getInstance().setServiceWorkerClient(object : ServiceWorkerClient() {
                override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? {
                    return assetLoader.shouldInterceptRequest(request.url)
                }
            })
        }

        setContentView(webView)
        if (savedInstanceState == null) {
            webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
        } else {
            webView.restoreState(savedInstanceState)
        }
    }





    private inner class NativeFirebaseBridge {
        private val auth = com.google.firebase.auth.FirebaseAuth.getInstance()
        private val firestore = com.google.firebase.firestore.FirebaseFirestore.getInstance()
        @Volatile private var listener: com.google.firebase.firestore.ListenerRegistration? = null
        private fun callback(id:String,value:String?,error:String?=null){if(!id.matches(Regex("[A-Za-z0-9_-]{1,100}")))return;val v=value?.let{JSONObject.quote(it)}?:"null";val e=error?.let{JSONObject.quote(it)}?:"null";webView.post{if(!::webView.isInitialized||isFinishing||isDestroyed)return@post;webView.evaluateJavascript("window.__nativeFirebaseResolve && window.__nativeFirebaseResolve(${JSONObject.quote(id)}, $v, $e)",null)}}
        private fun status(message:String){webView.post{if(!::webView.isInitialized||isFinishing||isDestroyed)return@post;webView.evaluateJavascript("window.__nativeFirebaseStatus && window.__nativeFirebaseStatus(${JSONObject.quote(message)})",null)}}
        @JavascriptInterface fun connect(callbackId:String){
            val start:()->Unit={
                listener?.remove()
                // Leitura direta do documento público de configuração, além do listener da coleção.
                // O painel publica aqui somente a taxa; a mensagem privada permanece em configuracoes/entregador.
                firestore.collection("entregas").document("config_repasse_entregador").get()
                    .addOnSuccessListener { configDoc ->
                        if (configDoc.exists()) {
                            val configData = configDoc.data ?: emptyMap()
                            val cfg = JSONObject()
                                .put("tipoDocumento", "configuracao_repasse_entregador")
                                .put("firestoreId", configDoc.id)
                                .put("valorEntregaCentavos", (configData["valorEntregaCentavos"] as? Number)?.toLong() ?: 0L)
                            webView.post {
                                if (!isFinishing && !isDestroyed) {
                                    webView.evaluateJavascript(
                                        "window.__nativeFirebaseRemote && window.__nativeFirebaseRemote(${JSONObject.quote(cfg.toString())})",
                                        null
                                    )
                                }
                            }
                        } else {
                            Log.w("ModoEntregador", "Documento público da taxa de entrega ainda não existe.")
                        }
                    }
                    .addOnFailureListener { error ->
                        Log.e("ModoEntregador", "Falha ao consultar taxa de entrega", error)
                        status("Não foi possível carregar o valor por entrega: ${error.message}")
                    }
                listener=firestore.collection("entregas").addSnapshotListener{snapshot,error->
                    if(error!=null){Log.e("ModoEntregador","Listener Firestore",error);status("Falha ao receber: ${error.code.name}: ${error.message}");return@addSnapshotListener}
                    snapshot?.documentChanges?.forEach{change->
                        if(change.type==com.google.firebase.firestore.DocumentChange.Type.REMOVED)return@forEach
                        val doc=change.document;val d=doc.data
                        if(doc.id=="config_entregador_publico"||d["tipoDocumento"]=="configuracao_entregador"){
                            val cfg=JSONObject().put("tipoDocumento","configuracao_entregador").put("firestoreId",doc.id).put("valorEntregaCentavos",(d["valorEntregaCentavos"] as? Number)?.toLong()?:0)
                            webView.post{webView.evaluateJavascript("window.__nativeFirebaseRemote && window.__nativeFirebaseRemote(${JSONObject.quote(cfg.toString())})",null)};return@forEach
                        }
                        val j=JSONObject().put("firestoreId",doc.id).put("dia",d["dia"]?.toString()?:"").put("dataEntrega",d["dia"]?.toString()?:"")
                            .put("valorEntregaCentavos",d["valorEntregaCentavos"]?:JSONObject.NULL).put("predio",d["predio"]?.toString()?:"")
                            .put("bloco",d["bloco"]?.toString()?:"").put("apartamento",d["apartamento"]?.toString()?:"")
                            .put("semEndereco",d["semEndereco"] as? Boolean?:false).put("referencia",d["enderecoReferencia"]?.toString()?:"")
                            .put("valor",d["valorCompraCentavos"]?:JSONObject.NULL).put("pagamentoInicial",d["pagamentoInicial"]?.toString()?:"NAO_INFORMADO")
                            .put("resultadoPagamento",d["resultadoPagamento"]?.toString()?:"").put("formaPagamento",d["formaPagamento"]?.toString()?:"")
                            .put("caixinha",d["caixinhaCentavos"]?:0).put("observacaoEntrega",d["observacaoEntrega"]?.toString()?:"")
                            .put("observacaoFinal",d["observacao"]?.toString()?:"").put("realizada",d["realizada"] as? Boolean?:false)
                            .put("dataConclusao",d["dia"]?.toString()?:"").put("sincronizacao","SINCRONIZADA")
                            .put("localId",d["pwaLocalId"]?.toString()?.takeIf{it.isNotBlank()}?:"firestore:${doc.id}")
                        val raw=j.toString();webView.post{webView.evaluateJavascript("window.__nativeFirebaseRemote && window.__nativeFirebaseRemote(${JSONObject.quote(raw)})",null)}
                    };status("Firebase atualizado")
                };callback(callbackId,"connected");status("Conectado ao Firebase nativo")
            }
            if(auth.currentUser!=null)start() else auth.signInAnonymously().addOnSuccessListener{start()}.addOnFailureListener{e->Log.e("ModoEntregador","Autenticação Firebase",e);callback(callbackId,null,"AUTH: ${e.message}");status("Falha na autenticação: ${e.message}")}
        }
        @JavascriptInterface fun getDeliveryConfig(callbackId:String){
            firestore.collection("entregas").document("config_entregador_publico").get()
                .addOnSuccessListener { document ->
                    if (!document.exists()) {
                        callback(callbackId, null, "CONFIG_NOT_FOUND: o painel ainda não publicou o repasse em entregas/config_repasse_entregador.")
                        return@addOnSuccessListener
                    }
                    val data = document.data ?: emptyMap()
                    val config = JSONObject()
                        .put("tipoDocumento", "configuracao_entregador")
                        .put("firestoreId", document.id)
                        .put("valorRepasseEntregadorCentavos", (data["valorRepasseEntregadorCentavos"] as? Number)?.toLong() ?: 0L)
                    callback(callbackId, config.toString())
                }
                .addOnFailureListener { error ->
                    Log.e("ModoEntregador", "Falha ao buscar configuração pública da taxa", error)
                    callback(callbackId, null, "CONFIG_READ_FAILED: ${error.message}")
                }
        }
        @JavascriptInterface fun sendDelivery(json:String,callbackId:String){
            try{
                val item=JSONObject(json);val localId=item.optString("localId");if(localId.isBlank())throw IllegalArgumentException("Entrega sem identificador local.")
                val existing=item.optString("firestoreId");val id=if(existing.isNotBlank())existing else item.optString("id")
                if(id.isBlank()||id=="0")throw IllegalArgumentException("Entrega sem ID para sincronização.")
                val data=hashMapOf<String,Any?>("dia" to item.optString("dataEntrega").ifBlank{item.optString("dia")},"predio" to item.optString("predio"),"bloco" to item.optString("bloco"),"apartamento" to item.optString("apartamento"),"semEndereco" to item.optBoolean("semEndereco"),"enderecoReferencia" to item.optString("referencia"),"valorCompraCentavos" to if(item.isNull("valor"))null else item.optLong("valor"),"pagamentoInicial" to item.optString("pagamentoInicial","NAO_INFORMADO"),"resultadoPagamento" to item.optString("resultadoPagamento"),"formaPagamento" to item.optString("formaPagamento"),"caixinhaCentavos" to item.optLong("caixinha"),"observacao" to item.optString("observacaoFinal"),"observacaoEntrega" to item.optString("observacaoEntrega"),"realizada" to item.optBoolean("realizada"),"sincronizacao" to "SINCRONIZADA","pwaLocalId" to localId,"atualizadoEm" to com.google.firebase.firestore.FieldValue.serverTimestamp())
                if(item.optLong("valorEntregaCentavos")>0)data["valorEntregaCentavos"]=item.optLong("valorEntregaCentavos")
                if(existing.isBlank())data["criadoEm"]=com.google.firebase.firestore.FieldValue.serverTimestamp()
                firestore.collection("entregas").document(id).set(data,com.google.firebase.firestore.SetOptions.merge()).addOnSuccessListener{callback(callbackId,id)}.addOnFailureListener{e->Log.e("ModoEntregador","Envio Firestore",e);callback(callbackId,null,"${e.javaClass.simpleName}: ${e.message}")}
            }catch(e:Exception){callback(callbackId,null,e.message?:"Falha ao preparar entrega")}
        }
        fun close(){listener?.remove();listener=null}
    }

    // Banco local durável do APK. A gravação da lista é transacional:
    // ou todas as entregas são gravadas, ou nenhuma alteração é aplicada.
    private inner class NativeStorageBridge {
        private val executor = java.util.concurrent.Executors.newSingleThreadExecutor()
        private val helper = object : SQLiteOpenHelper(this@MainActivity, "modo_entregador.db", null, 2) {
            override fun onCreate(db: SQLiteDatabase) {
                db.execSQL("CREATE TABLE entregas (local_id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL, updated_at INTEGER NOT NULL)")
                db.execSQL("CREATE TABLE exclusoes_pendentes (local_id TEXT PRIMARY KEY NOT NULL, firestore_id TEXT, criado_em INTEGER NOT NULL)")
                db.execSQL("CREATE TABLE dias_trabalhados (dia TEXT PRIMARY KEY NOT NULL, criado_em INTEGER NOT NULL)")
            }
            override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
                if (oldVersion < 2) {
                    db.execSQL("CREATE TABLE IF NOT EXISTS dias_trabalhados (dia TEXT PRIMARY KEY NOT NULL, criado_em INTEGER NOT NULL)")
                    // Migra os dias presentes no banco anterior para que a retenção
                    // comece corretamente sem descartar o histórico local na atualização.
                    val workedDays = mutableSetOf<String>()
                    db.rawQuery("SELECT payload FROM entregas", null).use { cursor ->
                        while (cursor.moveToNext()) {
                            try {
                                val item = JSONObject(cursor.getString(0))
                                val day = item.optString("dia").ifBlank { item.optString("dataEntrega") }
                                if (day.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) workedDays.add(day)
                            } catch (error: Exception) {
                                Log.e("ModoEntregador", "Registro antigo ignorado ao migrar dias trabalhados", error)
                            }
                        }
                    }
                    workedDays.sortedDescending().take(3).forEach { day ->
                        val values = ContentValues().apply {
                            put("dia", day)
                            put("criado_em", System.currentTimeMillis())
                        }
                        db.insertWithOnConflict("dias_trabalhados", null, values, SQLiteDatabase.CONFLICT_IGNORE)
                    }
                }
            }
        }

        private fun respond(callbackId: String, value: String?, error: String? = null) {
            if (!callbackId.matches(Regex("[A-Za-z0-9_-]{1,100}"))) return
            val valueJs = value?.let { JSONObject.quote(it) } ?: "null"
            val errorJs = error?.let { JSONObject.quote(it) } ?: "null"
            webView.post {
                if (!::webView.isInitialized || isFinishing || isDestroyed) return@post
                webView.evaluateJavascript(
                    "window.__nativeStorageResolve && window.__nativeStorageResolve(${JSONObject.quote(callbackId)}, $valueJs, $errorJs)",
                    null
                )
            }
        }

        private fun applyRetention(database: SQLiteDatabase): List<String> {
            val workedDays = mutableListOf<String>()
            database.rawQuery("SELECT dia FROM dias_trabalhados ORDER BY dia DESC LIMIT 3", null).use { cursor ->
                while (cursor.moveToNext()) workedDays.add(cursor.getString(0))
            }
            if (workedDays.size < 3) return emptyList()

            val cutoff = workedDays.last()
            val retiredIds = mutableListOf<String>()
            database.rawQuery("SELECT local_id, payload FROM entregas", null).use { cursor ->
                while (cursor.moveToNext()) {
                    val localId = cursor.getString(0)
                    try {
                        val item = JSONObject(cursor.getString(1))
                        val day = item.optString("dia").ifBlank { item.optString("dataEntrega") }
                        val sync = item.optString("sync")
                        val syncStatus = item.optString("sincronizacao")
                        val pending = sync == "PENDENTE" || syncStatus == "PENDENTE"
                        val synced = (sync == "SINCRONIZADA" || syncStatus == "SINCRONIZADA") && !pending
                        if (day.isNotBlank() && day < cutoff && synced) retiredIds.add(localId)
                    } catch (error: Exception) {
                        Log.e("ModoEntregador", "Registro inválido preservado durante retenção", error)
                    }
                }
            }
            retiredIds.forEach { database.delete("entregas", "local_id=?", arrayOf(it)) }
            database.delete("dias_trabalhados", "dia < ?", arrayOf(cutoff))
            return retiredIds
        }

        @JavascriptInterface
        fun registerWorkday(day: String, callbackId: String) {
            executor.execute {
                try {
                    if (!day.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) {
                        throw IllegalArgumentException("Data de trabalho inválida.")
                    }
                    val database = helper.writableDatabase
                    database.beginTransaction()
                    var retired: List<String> = emptyList()
                    try {
                        val values = ContentValues().apply {
                            put("dia", day)
                            put("criado_em", System.currentTimeMillis())
                        }
                        database.insertWithOnConflict("dias_trabalhados", null, values, SQLiteDatabase.CONFLICT_IGNORE)
                        retired = applyRetention(database)
                        database.setTransactionSuccessful()
                    } finally {
                        database.endTransaction()
                    }
                    respond(callbackId, org.json.JSONArray(retired).toString())
                } catch (error: Exception) {
                    Log.e("ModoEntregador", "Falha ao registrar dia trabalhado", error)
                    respond(callbackId, null, error.message ?: "Falha ao registrar dia trabalhado")
                }
            }
        }

        @JavascriptInterface
        fun loadAll(callbackId: String) {
            executor.execute {
                try {
                    val result = org.json.JSONArray()
                    helper.readableDatabase.rawQuery("SELECT payload FROM entregas ORDER BY updated_at", null).use { cursor ->
                        while (cursor.moveToNext()) {
                            try { result.put(org.json.JSONObject(cursor.getString(0))) }
                            catch (error: Exception) { Log.e("ModoEntregador", "Registro SQLite inválido ignorado", error) }
                        }
                    }
                    respond(callbackId, result.toString())
                } catch (error: Exception) {
                    Log.e("ModoEntregador", "Falha ao ler SQLite", error)
                    respond(callbackId, null, error.message ?: "Falha ao ler SQLite")
                }
            }
        }

        @JavascriptInterface
        fun saveOne(json: String, callbackId: String) {
            executor.execute {
                try {
                    val item = org.json.JSONObject(json)
                    val localId = item.optString("localId").takeIf { it.isNotBlank() }
                        ?: throw IllegalArgumentException("Entrega sem identificador local.")
                    item.put("localId", localId)
                    val values = ContentValues().apply {
                        put("local_id", localId)
                        put("payload", item.toString())
                        put("updated_at", System.currentTimeMillis())
                    }
                    val database = helper.writableDatabase
                    database.beginTransaction()
                    val retired: List<String>
                    try {
                        database.insertWithOnConflict("entregas", null, values, SQLiteDatabase.CONFLICT_REPLACE)
                        retired = applyRetention(database)
                        database.setTransactionSuccessful()
                    } finally {
                        database.endTransaction()
                    }
                    respond(callbackId, org.json.JSONArray(retired).toString())
                } catch (error: Exception) {
                    Log.e("ModoEntregador", "Falha ao atualizar entrega no SQLite", error)
                    respond(callbackId, null, error.message ?: "Falha ao atualizar entrega")
                }
            }
        }

        @JavascriptInterface
        fun saveAll(json: String, callbackId: String) {
            executor.execute {
                try {
                    val records = org.json.JSONArray(json)
                    val database = helper.writableDatabase
                    database.beginTransaction()
                    var retired: List<String> = emptyList()
                    try {
                        database.delete("entregas", null, null)
                        for (i in 0 until records.length()) {
                            val item = records.getJSONObject(i)
                            val localId = item.optString("localId").takeIf { it.isNotBlank() }
                                ?: "migrado:" + item.optString("id", i.toString())
                            item.put("localId", localId)
                            val values = ContentValues().apply {
                                put("local_id", localId)
                                put("payload", item.toString())
                                put("updated_at", System.currentTimeMillis())
                            }
                            database.insertOrThrow("entregas", null, values)
                        }
                        retired = applyRetention(database)
                        database.setTransactionSuccessful()
                    } finally { database.endTransaction() }
                    respond(callbackId, org.json.JSONArray(retired).toString())
                } catch (error: Exception) {
                    Log.e("ModoEntregador", "Falha ao persistir no SQLite", error)
                    respond(callbackId, null, error.message ?: "Falha ao persistir no SQLite")
                }
            }
        }

        @JavascriptInterface
        @Synchronized
        fun enqueueDeletion(localId: String, firestoreId: String?): Boolean {
            if (localId.isBlank()) return false
            return try {
                val values = ContentValues().apply {
                    put("local_id", localId)
                    put("firestore_id", firestoreId)
                    put("criado_em", System.currentTimeMillis())
                }
                helper.writableDatabase.insertWithOnConflict("exclusoes_pendentes", null, values, SQLiteDatabase.CONFLICT_REPLACE) > 0
            } catch (error: Exception) {
                Log.e("ModoEntregador", "Falha ao registrar exclusão pendente", error)
                false
            }
        }

        @JavascriptInterface
        @Synchronized
        fun pendingDeletions(): String {
            val result = org.json.JSONArray()
            helper.readableDatabase.rawQuery("SELECT local_id, firestore_id, criado_em FROM exclusoes_pendentes ORDER BY criado_em", null).use { cursor ->
                while (cursor.moveToNext()) {
                    result.put(org.json.JSONObject().put("localId", cursor.getString(0))
                        .put("firestoreId", cursor.getString(1)).put("criadoEm", cursor.getLong(2)))
                }
            }
            return result.toString()
        }

        @JavascriptInterface
        @Synchronized
        fun completeDeletion(localId: String): Boolean =
            helper.writableDatabase.delete("exclusoes_pendentes", "local_id=?", arrayOf(localId)) > 0

        fun close() {
            executor.shutdown()
            helper.close()
        }
    }

    private inner class NativeWhatsAppBridge {
        @JavascriptInterface
        fun openWhatsApp(phone: String) {
            val digits = phone.filter { it.isDigit() }
            if (digits.length < 12 || digits.length > 13) return
            runOnUiThread {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/$digits")))
                } catch (error: Exception) {
                    Log.e("ModoEntregador", "Não foi possível abrir o WhatsApp", error)
                }
            }
        }
    }

    private inner class NativeAppCheckBridge {
        @JavascriptInterface
        fun getToken(callbackId: String) {
            if (!callbackId.matches(Regex("[A-Za-z0-9_-]{1,80}"))) return
            FirebaseAppCheck.getInstance().getAppCheckToken(false)
                .addOnSuccessListener { result ->
                    val token = JSONObject.quote(result.token)
                    val expiry = result.expireTimeMillis
                    webView.post {
                        webView.evaluateJavascript(
                            "window.__nativeAppCheckResolve && window.__nativeAppCheckResolve(${JSONObject.quote(callbackId)}, $token, $expiry, null)",
                            null
                        )
                    }
                }
                .addOnFailureListener { error ->
                    Log.e("ModoEntregador", "Falha ao obter App Check", error)
                    webView.post {
                        webView.evaluateJavascript(
                            "window.__nativeAppCheckResolve && window.__nativeAppCheckResolve(${JSONObject.quote(callbackId)}, null, 0, ${JSONObject.quote(error.message ?: "Falha no App Check")})",
                            null
                        )
                    }
                }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (!::webView.isInitialized) {
            super.onBackPressed()
            return
        }
        // O app é uma SPA: primeiro oferece o voltar à navegação interna do JavaScript.
        webView.evaluateJavascript(
            "(function(){return typeof window.handleNativeBack === 'function' ? window.handleNativeBack() : false;})()"
        ) { handled ->
            if (handled != "true") {
                // A navegação é controlada pela SPA. Não use o histórico do WebView,
                // pois ele pode conter navegações técnicas do carregamento/cache.
                super.onBackPressed()
            }
        }
    }

    override fun onDestroy() {
        if (::webView.isInitialized) webView.destroy()
        if (::nativeStorage.isInitialized) nativeStorage.close()
        if (::nativeFirebase.isInitialized) nativeFirebase.close()
        super.onDestroy()
    }
}