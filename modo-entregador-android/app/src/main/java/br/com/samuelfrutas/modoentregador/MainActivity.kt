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




    // Banco local durável do APK. A gravação da lista é transacional:
    // ou todas as entregas são gravadas, ou nenhuma alteração é aplicada.
    private inner class NativeStorageBridge {
        private val executor = java.util.concurrent.Executors.newSingleThreadExecutor()
        private val helper = object : SQLiteOpenHelper(this@MainActivity, "modo_entregador.db", null, 1) {
            override fun onCreate(db: SQLiteDatabase) {
                db.execSQL("CREATE TABLE entregas (local_id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL, updated_at INTEGER NOT NULL)")
                db.execSQL("CREATE TABLE exclusoes_pendentes (local_id TEXT PRIMARY KEY NOT NULL, firestore_id TEXT, criado_em INTEGER NOT NULL)")
            }
            override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {}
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
                    helper.writableDatabase.insertWithOnConflict("entregas", null, values, SQLiteDatabase.CONFLICT_REPLACE)
                    respond(callbackId, "true")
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
                        database.setTransactionSuccessful()
                    } finally { database.endTransaction() }
                    respond(callbackId, "true")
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
        super.onDestroy()
    }
}