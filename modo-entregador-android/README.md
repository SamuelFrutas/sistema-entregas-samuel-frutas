# Modo Entregador — pacote Android isolado

Este projeto Android é separado do aplicativo nativo existente em `app/`. Ele empacota os arquivos do PWA em assets locais e os abre em um WebView com origem HTTPS local via AndroidX WebKit.

## Construção

Requer JDK 17 e Gradle 8.10.2:

```bash
gradle -p modo-entregador-android assembleDebug
```

APK de debug:
`modo-entregador-android/app/build/outputs/apk/debug/app-debug.apk`

Também existe o workflow manual **Build Modo Entregador APK** em GitHub Actions.

## Identidade e armazenamento

- applicationId: `br.com.samuelfrutas.modoentregador` (não conflita com o APK nativo).
- Dados locais: IndexedDB do PWA, dentro do armazenamento privado do aplicativo.
- Arquivos HTML/CSS/JS são empacotados localmente; a tela abre mesmo sem baixar o site.
- A sincronização Firebase continua usando o SDK Web e autenticação anônima do mesmo projeto e coleção `entregas`.

## Limitação de segurança a validar antes de produção

O APK nativo atual usa Firebase App Check com Play Integrity. Este wrapper WebView, neste estágio, **não injeta tokens do App Check nativo no SDK Firebase Web**. A autenticação anônima não equivale ao App Check. Se o Firestore/Auth estiverem com enforcement que exija App Check, a sincronização poderá ser recusada. Não alteramos provedores, enforcement, regras, nem a configuração do APK nativo.

Para concluir essa integração de segurança será necessário validar uma ponte nativa de App Check para o contexto WebView ou adotar uma estratégia Firebase suportada para o app Android separado. Não habilitar enforcement nem distribuir como produção antes dessa validação.

## Manutenção dos arquivos PWA

Os arquivos em `app/src/main/assets/www/` são uma cópia empacotada de `modo-entregador/`. Ao atualizar o PWA, sincronizar essa cópia antes de gerar novo APK.
