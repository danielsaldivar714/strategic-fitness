package com.strategicfitness.watch

import androidx.test.core.app.ActivityScenario
import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.action.ViewActions.click
import androidx.test.espresso.action.ViewActions.closeSoftKeyboard
import androidx.test.espresso.action.ViewActions.replaceText
import androidx.test.espresso.action.ViewActions.scrollTo
import androidx.test.espresso.assertion.ViewAssertions.matches
import androidx.test.espresso.matcher.ViewMatchers.isDisplayed
import androidx.test.espresso.matcher.ViewMatchers.withTagValue
import androidx.test.espresso.matcher.ViewMatchers.withText
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.hamcrest.Matchers.equalTo
import org.hamcrest.Matchers.startsWith
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class WatchActivityTest {
    @Test fun startLogResumeAndFinishOnWatch() {
        ActivityScenario.launch(WatchActivity::class.java).use { scenario ->
            onView(withText(startsWith("Start plan "))).perform(scrollTo(), click())
            onView(withTagValue(equalTo<Any>("Load (lb)"))).perform(scrollTo(), replaceText("25"), closeSoftKeyboard())
            onView(withTagValue(equalTo<Any>("Repetitions"))).perform(scrollTo(), replaceText("8"), closeSoftKeyboard())
            onView(withText("Log set")).perform(scrollTo(), click())
            scenario.recreate()
            onView(withText(startsWith("Set 2 of "))).perform(scrollTo()).check(matches(isDisplayed()))
            onView(withText("Finish workout")).perform(scrollTo(), click())
            onView(withText("Save 1 set?")).check(matches(isDisplayed()))
            onView(withText("Save and sync")).perform(click())
            onView(withText("Check phone sync")).perform(scrollTo()).check(matches(isDisplayed()))
        }
    }
}
