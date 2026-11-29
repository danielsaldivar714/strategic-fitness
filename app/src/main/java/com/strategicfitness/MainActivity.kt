package com.strategicfitness
import android.os.Bundle
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
class MainActivity: ComponentActivity() {
 override fun onCreate(savedInstanceState: Bundle?) {
 super.onCreate(savedInstanceState)
 val web=WebView(this)
 web.settings.javaScriptEnabled=true
 web.settings.domStorageEnabled=true
 web.settings.allowFileAccess=false
 web.settings.allowContentAccess=false
 web.webViewClient=WebViewClient()
 setContentView(web)
 web.loadUrl("file:///android_asset/index.html")
 }
}