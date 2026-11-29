package com.strategicfitness

import android.app.Activity
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/** Launched by the Health Connect permission controller on Android 9–14+. */
class HealthPrivacyActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        title = "Health data and privacy"
        val page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val space = (24 * resources.displayMetrics.density).toInt()
            setPadding(space, space, space, space)
        }
        fun paragraph(text: String, heading: Boolean = false) {
            page.addView(TextView(this).apply {
                this.text = text
                textSize = if (heading) 22f else 18f
                isAccessibilityHeading = heading
                setPadding(0, (12 * resources.displayMetrics.density).toInt(), 0, 0)
            })
        }
        paragraph("Health data and privacy", true)
        paragraph("Strategic Fitness reads the latest shared sleep session, weight, resting heart rate and body fat percentage from the past seven days when you connect or refresh. Use any of these optional measurements to fill a local wellness entry.")
        paragraph("Sharing workouts", true)
        paragraph("When you choose to share a completed workout, we send its start, end, strength-training type and title to Health Connect. Health Connect controls which other apps, including Samsung Health, may read it.")
        paragraph("Your choices", true)
        paragraph("You can log workouts and wellness offline. Choose individual permissions in Health Connect settings and revoke them at any time. To remove a shared workout, use Health Connect’s data management settings. A backup or history export you choose to create is under your control.")
        page.addView(Button(this).apply { text = "Done"; setOnClickListener { finish() } })
        setContentView(ScrollView(this).apply { fitsSystemWindows = true; addView(page) })
    }

}
