package com.strategicfitness
import android.os.Bundle
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.JavascriptInterface
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.*
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import kotlinx.coroutines.launch
import java.time.Instant
import org.json.JSONObject
class MainActivity: ComponentActivity() {
 private lateinit var web: WebView
 private val permissions=setOf(HealthPermission.getReadPermission(SleepSessionRecord::class),HealthPermission.getReadPermission(WeightRecord::class),HealthPermission.getReadPermission(RestingHeartRateRecord::class),HealthPermission.getWritePermission(ExerciseSessionRecord::class))
 private val request=registerForActivityResult(PermissionController.createRequestPermissionResultContract()){ readHealth() }
 private fun report(s:String){web.evaluateJavascript("window.healthResult("+JSONObject.quote(s)+")",null)}
 private fun readHealth(){lifecycleScope.launch{try{
 val c=HealthConnectClient.getOrCreate(this@MainActivity)
 val granted=c.permissionController.getGrantedPermissions()
 val range=TimeRangeFilter.between(Instant.now().minusSeconds(604800),Instant.now())
 val result=JSONObject()
 if(HealthPermission.getReadPermission(SleepSessionRecord::class) in granted){val rows=c.readRecords(ReadRecordsRequest(SleepSessionRecord::class,range)).records;result.put("sleepHoursLatestSession",rows.maxByOrNull{it.endTime}?.let{java.time.Duration.between(it.startTime,it.endTime).toMinutes()/60.0}?:JSONObject.NULL)}
 if(HealthPermission.getReadPermission(WeightRecord::class) in granted){result.put("weightKg",c.readRecords(ReadRecordsRequest(WeightRecord::class,range)).records.maxByOrNull{it.time}?.weight?.inKilograms?:JSONObject.NULL)}
 if(HealthPermission.getReadPermission(RestingHeartRateRecord::class) in granted){result.put("restingBpm",c.readRecords(ReadRecordsRequest(RestingHeartRateRecord::class,range)).records.maxByOrNull{it.time}?.beatsPerMinute?:JSONObject.NULL)}
 report(result.toString())
 }catch(e:Exception){report("Health Connect unavailable or permission denied")}}}
 inner class Bridge{
 @JavascriptInterface fun connect(){runOnUiThread{try{if(HealthConnectClient.getSdkStatus(this@MainActivity)==HealthConnectClient.SDK_AVAILABLE)request.launch(permissions) else report("Health Connect unavailable")}catch(e:Exception){report("Unable to request permissions")}}}
 @JavascriptInterface fun sync(){runOnUiThread{readHealth()}}
 @JavascriptInterface fun writeSession(start:Long,end:Long){runOnUiThread{lifecycleScope.launch{try{require(end>start && end-start<=86400000);val c=HealthConnectClient.getOrCreate(this@MainActivity);c.insertRecords(listOf(ExerciseSessionRecord(startTime=Instant.ofEpochMilli(start),startZoneOffset=null,endTime=Instant.ofEpochMilli(end),endZoneOffset=null,exerciseType=ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING,title="Strategic Fitness",metadata=Metadata.manualEntry(clientRecordId="sf-"+start))));report("Workout exported to Health Connect")}catch(e:Exception){report("Workout export failed; check permissions")}}}}
 }
 override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState);web=WebView(this);web.settings.javaScriptEnabled=true;web.settings.domStorageEnabled=true;web.settings.allowFileAccess=false;web.settings.allowContentAccess=false;web.webViewClient=object:WebViewClient(){override fun shouldOverrideUrlLoading(view:WebView,request:android.webkit.WebResourceRequest):Boolean=true};web.addJavascriptInterface(Bridge(),"NativeHealth");setContentView(web);web.loadUrl("file:///android_asset/index.html")}
}