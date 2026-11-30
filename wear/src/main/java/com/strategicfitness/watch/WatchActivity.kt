package com.strategicfitness.watch

import android.app.Activity
import android.app.AlertDialog
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject
import java.util.Locale
import kotlin.math.roundToInt

class WatchActivity : Activity() {
    private lateinit var store: WatchStore
    private lateinit var state: JSONObject
    private lateinit var defaults: JSONObject
    private var link: WatchLink? = null
    private lateinit var content: LinearLayout
    private lateinit var scroll: ScrollView
    private var timer: TextView? = null
    private var statusText: TextView? = null
    private val timerButtons = mutableListOf<Button>()
    private var exerciseIndex = 0
    private var setIndex = 0
    private var message = ""
    private val handler = Handler(Looper.getMainLooper())
    private val tick = object : Runnable {
        override fun run() {
            updateTimer()
            handler.postDelayed(this, 500)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = WatchStore(this)
        scroll = ScrollView(this)
        content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            val inset = (resources.displayMetrics.widthPixels * 0.14f).roundToInt()
            setPadding(inset, inset, inset, inset)
            setBackgroundColor(Color.rgb(12, 22, 32))
        }
        scroll.addView(content)
        setContentView(scroll)
        try {
            state = store.load()
            defaults = assets.open("plans.json").bufferedReader().use { JSONObject(it.readText()) }
            link = WatchLink(this, { state.getJSONObject("pending") }, ::receivePlan, ::receipt, ::showStatus)
            val active = state.optJSONObject("active")
            if (active != null) findNext(active)
            render()
        } catch (_: Exception) {
            label("Workouts unavailable", 18f)
            label("Unlock your watch and reopen Strategic Fitness. Your saved data is protected.", 14f)
        }
    }

    override fun onStart() {
        super.onStart()
        link?.start()
        tick.run()
    }

    override fun onStop() {
        handler.removeCallbacks(tick)
        link?.stop()
        super.onStop()
    }

    private fun now() = WatchTime(System.currentTimeMillis(), SystemClock.elapsedRealtime(),
        Settings.Global.getInt(contentResolver, Settings.Global.BOOT_COUNT))

    private fun dp(value: Int) = (resources.displayMetrics.density * value).roundToInt()

    private fun label(text: String, size: Float = 14f): TextView = TextView(this).apply {
        this.text = text
        textSize = size
        gravity = Gravity.CENTER
        setTextColor(Color.WHITE)
        setPadding(0, dp(3), 0, dp(3))
        content.addView(this, LinearLayout.LayoutParams(-1, -2))
    }

    private fun button(title: String, action: () -> Unit): Button = Button(this).apply {
        text = title
        isAllCaps = false
        minHeight = dp(48)
        setOnClickListener { action() }
        content.addView(this, LinearLayout.LayoutParams(-1, -2))
    }

    private fun field(title: String, value: String, decimal: Boolean): EditText {
        val caption = label(title)
        return EditText(this).apply {
            id = View.generateViewId()
            caption.labelFor = id
            tag = title
            gravity = Gravity.CENTER
            isSingleLine = true
            inputType = InputType.TYPE_CLASS_NUMBER or (if (decimal) InputType.TYPE_NUMBER_FLAG_DECIMAL else 0)
            setText(value)
            selectAll()
            setSelectAllOnFocus(true)
            content.addView(this, LinearLayout.LayoutParams(-1, -2))
        }
    }

    private fun showStatus(text: String) {
        message = text
        statusText?.text = text
    }

    private fun change(block: (JSONObject) -> Unit) {
        val next = JSONObject(state.toString())
        block(next)
        store.save(next)
        state = next
    }

    private fun tryChange(block: (JSONObject) -> Unit): Boolean = try {
        change(block)
        true
    } catch (_: Exception) {
        showStatus("Change could not be saved. Check the timer, values and available storage.")
        false
    }

    private fun receivePlan(plan: JSONObject) {
        val id = plan.getString("plan")
        val cached = state.optJSONObject("received")?.optJSONObject(id)
        if (cached?.toString() == plan.toString()) return
        change {
            val library = it.optJSONObject("received") ?: JSONObject()
            library.put(id, plan)
            it.put("received", library).put("selected", id)
        }
        showStatus("Received plan " + plan.getString("plan"))
        if (!state.has("active")) render()
    }

    private fun receipt(id: String) {
        if (!state.getJSONObject("pending").has(id)) return
        change { it.getJSONObject("pending").remove(id) }
        showStatus("Workout received on your phone.")
        if (!state.has("active")) render()
    }

    private fun selectedPlan(): JSONObject {
        val id = state.getString("selected")
        val received = state.optJSONObject("received")?.optJSONObject(id)
        if (received != null) return received
        return JSONObject().put("plan", id).put("exercises", defaults.getJSONArray(id))
    }

    private fun render() {
        content.removeAllViews()
        // Prevent the numeric keyboard from opening until the user chooses a field.
        content.isFocusableInTouchMode = true
        content.requestFocus()
        timer = null
        statusText = null
        timerButtons.clear()
        val active = state.optJSONObject("active")
        if (active == null) renderHome() else renderWorkout(active)
        statusText = label(message)
        scroll.post { scroll.scrollTo(0, 0) }
        updateTimer()
    }

    private fun renderHome() {
        label("Strategic Fitness", 21f)
        val id = state.getString("selected")
        val plan = selectedPlan()
        label("Plan $id · " + plan.getJSONArray("exercises").length() + " exercises")
        button("Start plan $id") {
            if (state.getJSONObject("pending").length() >= 24) {
                showStatus("Open the phone app to receive queued workouts before starting another.")
            } else if (tryChange { it.put("active", WatchWorkout.start(plan, now())) }) {
                exerciseIndex = 0
                setIndex = 0
                message = ""
                render()
            }
        }
        button("Choose plan") {
            val choices = arrayOf("A", "B", "C", "B2")
            AlertDialog.Builder(this).setTitle("Workout plan").setItems(choices) { _, index ->
                if (tryChange { it.put("selected", choices[index]) }) render()
            }.show()
        }
        val count = state.getJSONObject("pending").length()
        label(if (count == 0) "All saved workouts received" else "Waiting for phone · $count")
        button("Check phone sync") { link?.refresh() }
    }

    private fun renderWorkout(active: JSONObject) {
        val exercises = active.getJSONArray("exercises")
        val row = exercises.getJSONObject(exerciseIndex)
        val totalSets = row.getInt("sets")
        val set = active.getJSONObject("sets").optJSONObject("$exerciseIndex-$setIndex")
        label("Plan " + active.getString("plan"))
        timer = label("", 21f).apply { setTextColor(Color.rgb(131, 221, 241)) }
        label(row.getString("name"), 19f)
        label("Set ${setIndex + 1} of $totalSets · ${row.getInt("minReps")}–${row.getInt("maxReps")} reps")
        val choices = row.getJSONArray("alternatives")
        val options = arrayOf(row.getString("name"), *(0 until choices.length()).map { choices.getString(it) }.toTypedArray())
        val priorSet = active.getJSONObject("sets").optJSONObject("$exerciseIndex-${setIndex - 1}")
        var equipment = set?.getString("exercise") ?: priorSet?.getString("exercise") ?: options[0]
        if (options.size > 1) {
            val selector = button("Equipment · $equipment") {}
            selector.setOnClickListener {
                AlertDialog.Builder(this).setTitle("Equipment").setItems(options) { _, n ->
                    equipment = options[n]
                    selector.text = "Equipment · $equipment"
                }.show()
            }
        }
        val weight = field("Load (lb)", set?.opt("w")?.toString().orEmpty(), true)
        val reps = field("Repetitions", set?.opt("r")?.toString().orEmpty(), false)
        timerButtons += button(if (set == null) "Log set" else "Update set") {
            val load = weight.text.toString().toDoubleOrNull()
            val number = reps.text.toString().toIntOrNull()
            if (load == null || number == null || load !in 0.0..5000.0 || number !in 1..200) {
                showStatus("Enter a load from 0 to 5,000 lb and 1 to 200 reps.")
            } else if (tryChange { WatchWorkout.saveSet(it.getJSONObject("active"), exerciseIndex, setIndex, load, number, now(), equipment) }) {
                val draft = state.getJSONObject("active")
                message = if (findNext(draft)) "Set saved." else "All planned sets logged."
                render()
            }
        }
        timerButtons += button("Rest 90 seconds") {
            if (tryChange { WatchWorkout.rest(it.getJSONObject("active"), now()) }) updateTimer()
        }
        button("Select exercise or set") {
            val names = Array(exercises.length()) { exercises.getJSONObject(it).getString("name") }
            AlertDialog.Builder(this).setTitle("Exercise").setItems(names) { _, index ->
                val options = Array(exercises.getJSONObject(index).getInt("sets")) { n -> "Set ${n + 1}" }
                AlertDialog.Builder(this).setTitle(names[index]).setItems(options) { _, n ->
                    exerciseIndex = index
                    setIndex = n
                    render()
                }.show()
            }.show()
        }
        button("Exercise guide") {
            val alternatives = row.getJSONArray("alternatives")
            val options = (0 until alternatives.length()).joinToString(", ") { alternatives.getString(it) }
            val details = row.getString("instructions") + (if (options.isEmpty()) "" else "\n\nEquipment alternatives\n$options")
            AlertDialog.Builder(this).setTitle(row.getString("name")).setMessage(details).setPositiveButton("Done", null).show()
        }
        button("Finish workout") {
            val count = active.getJSONObject("sets").length()
            if (count == 0) {
                showStatus("Log a set to save this workout, or discard the draft.")
            } else {
                AlertDialog.Builder(this).setTitle("Save $count ${if (count == 1) "set" else "sets"}?")
                    .setMessage("Queue this workout for your paired phone using the Wear Data Layer.")
                    .setNegativeButton("Keep training", null).setPositiveButton("Save and sync") { _, _ ->
                        if (tryChange {
                            val result = WatchWorkout.finish(it.getJSONObject("active"), now())
                            it.getJSONObject("pending").put(result.getString("id"), result)
                            it.remove("active")
                        }) {
                            message = "Workout saved. Open Strategic Fitness on the phone to receive it."
                            render()
                            link?.sendPending()
                        }
                    }.show()
            }
        }
        button("Discard draft") {
            AlertDialog.Builder(this).setTitle("Discard this workout?")
                .setNegativeButton("Keep draft", null).setPositiveButton("Discard") { _, _ ->
                    if (tryChange { it.remove("active") }) {
                        message = "Draft discarded."
                        render()
                    }
                }.show()
        }
    }

    private fun findNext(active: JSONObject): Boolean {
        val rows = active.getJSONArray("exercises")
        val sets = active.getJSONObject("sets")
        for (i in 0 until rows.length()) for (j in 0 until rows.getJSONObject(i).getInt("sets")) {
            if (!sets.has("$i-$j")) {
                exerciseIndex = i
                setIndex = j
                return true
            }
        }
        return false
    }

    private fun updateTimer() {
        val clock = timer ?: return
        val active = state.getJSONObject("active")
        val sample = now()
        val left = WatchWorkout.remaining(active, sample)
        val seconds = (left + 999L) / 1000L
        val rest = minOf(left, (active.optLong("restUntil") - sample.elapsed).coerceAtLeast(0))
        val display = if (left == 0L) "Time limit reached" else String.format(Locale.getDefault(), "%d:%02d", seconds / 60, seconds % 60)
        clock.text = display + (if (rest == 0L) "" else "\nRest ${(rest + 999) / 1000}s")
        timerButtons.forEach { it.isEnabled = left > 0L }
    }
}
