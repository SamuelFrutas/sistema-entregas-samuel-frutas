import java.util.Base64
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.gms.google-services")
}

android {
    namespace = "br.com.samuelfrutas.modoentregador"
    compileSdk = 35

    defaultConfig {
        applicationId = "br.com.samuelfrutas.modoentregador"
        minSdk = 23
        targetSdk = 35
        versionCode = 4
        versionName = "1.2.1"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation(platform("com.google.firebase:firebase-bom:33.16.0"))
    implementation("com.google.firebase:firebase-appcheck-playintegrity")
    implementation("com.google.firebase:firebase-auth")
    implementation("com.google.firebase:firebase-firestore")
    implementation("androidx.webkit:webkit:1.12.1")
}


// Reaproveita o ícone original do aplicativo nativo, armazenado no repositório em quatro partes.
val generateLauncherIcon by tasks.registering {
    val iconParts = (1..4).map { rootProject.projectDir.parentFile.resolve("app/icon_data_${it}.txt") }
    val outputIcon = project.layout.projectDirectory.file("src/main/res/drawable-nodpi/ic_launcher.jpg")
    inputs.files(iconParts)
    outputs.file(outputIcon)
    doLast {
        val encoded = iconParts.joinToString("") { it.readText().filterNot(Char::isWhitespace) }
        val bytes = Base64.getDecoder().decode(encoded)
        val target = outputIcon.asFile
        target.parentFile.mkdirs()
        target.writeBytes(bytes)
    }
}

tasks.named("preBuild").configure {
    dependsOn(generateLauncherIcon)
}
