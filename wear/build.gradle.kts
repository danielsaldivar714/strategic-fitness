plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.strategicfitness.watch"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.strategicfitness"
        minSdk = 30
        targetSdk = 35
        versionCode = 2
        versionName = "0.2"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    sourceSets.getByName("main").res.srcDir(rootProject.file("app/src/main/res"))
    sourceSets.getByName("main").java.srcDir(rootProject.file("wear-protocol/src/main/java"))
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("com.google.android.gms:play-services-wearable:19.0.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.6.1")
}

val watchAssets = layout.buildDirectory.dir("generated/workoutAssets")
val sourcePlans = rootProject.file("app/src/main/assets/training.js")
val packagedPlans = watchAssets.map { it.file("plans.json") }
val packagePlans by tasks.registering(Exec::class) {
    val script = file("tools/package-plans.cjs")
    inputs.files(sourcePlans, script)
    outputs.file(packagedPlans)
    commandLine("node", script, sourcePlans, packagedPlans.get().asFile)
}
android.sourceSets.getByName("main").assets.srcDir(watchAssets)
tasks.named("preBuild").configure { dependsOn(packagePlans) }
