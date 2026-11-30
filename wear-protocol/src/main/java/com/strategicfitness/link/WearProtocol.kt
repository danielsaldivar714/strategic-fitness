package com.strategicfitness.link

import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.io.ByteArrayOutputStream
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

/** Versioned Data Layer paths. Session and receipt items survive intermittent connections. */
object WearProtocol {
    const val PLAN = "/strategic-fitness/v1/plan"
    const val WORKOUT = "/strategic-fitness/v1/workout/"
    const val RECEIPT = "/strategic-fitness/v1/receipt/"
    const val HOUR = 3_600_000L
    const val LIMIT = 75_000 // Stay under Wear's 100 KB per DataItem, including its metadata.

    fun id(value: String): String {
        require(value.length == 36 && UUID.fromString(value).toString() == value)
        return value
    }

    fun itemId(path: String, prefix: String): String {
        require(path.startsWith(prefix))
        return id(path.removePrefix(prefix))
    }

    fun decode(data: ByteArray?): JSONObject {
        require(data != null && data.size in 1..LIMIT)
        val decoded = ByteArrayOutputStream()
        GZIPInputStream(data.inputStream()).use { source ->
            val buffer = ByteArray(4096)
            var count = source.read(buffer)
            while (count >= 0) {
                require(decoded.size() + count <= 240_000)
                decoded.write(buffer, 0, count)
                count = source.read(buffer)
            }
        }
        return JSONObject(decoded.toString("UTF-8"))
    }

    fun encode(value: JSONObject): ByteArray {
        val raw = value.toString().toByteArray(Charsets.UTF_8)
        require(raw.size <= 240_000)
        val result = ByteArrayOutputStream()
        GZIPOutputStream(result).use { it.write(raw) }
        return result.toByteArray().also { require(it.size <= LIMIT) }
    }

    private fun string(obj: JSONObject, key: String, max: Int): String {
        val value = obj.get(key)
        require(value is String && value.isNotBlank() && value.length <= max && value.none { it.code < 32 || it.code == 127 })
        return value
    }

    private fun integer(obj: JSONObject, key: String, range: IntRange): Int {
        val value = obj.get(key)
        require(value is Number && value.toDouble() == value.toInt().toDouble() && value.toInt() in range)
        return value.toInt()
    }

    private fun timestamp(obj: JSONObject, key: String): Long {
        val value = obj.get(key)
        require(value is Number && value.toDouble() == value.toLong().toDouble() && value.toLong() in 1..253402300799999L)
        return value.toLong()
    }

    fun plan(payload: JSONObject): JSONObject {
        require(string(payload, "plan", 2) in setOf("A", "B", "C", "B2"))
        val rows = payload.getJSONArray("exercises")
        require(rows.length() in 1..20)
        val names = mutableSetOf<String>()
        var setCount = 0
        for (i in 0 until rows.length()) {
            val row = rows.getJSONObject(i)
            require(names.add(string(row, "name", 100).lowercase()))
            string(row, "group", 64)
            string(row, "instructions", 600)
            setCount += integer(row, "sets", 1..12)
            val min = integer(row, "minReps", 1..200)
            integer(row, "maxReps", min..200)
            val options = row.getJSONArray("alternatives")
            require(options.length() <= 10)
            for (n in 0 until options.length()) {
                val option = options.get(n)
                require(option is String && option.isNotBlank() && option.length <= 100 && option.none { it.code < 32 || it.code == 127 })
            }
        }
        val budget = 480 + setCount * 45 + (setCount - 1) * 90 + (rows.length() - 1) * 30
        require(budget <= 3600)
        return payload
    }

    fun workout(expectedId: String, payload: JSONObject): JSONObject {
        require(string(payload, "id", 36) == id(expectedId))
        plan(payload)
        val start = timestamp(payload, "start")
        val end = timestamp(payload, "end")
        require(end - start in 0L..HOUR)
        val exercises: JSONArray = payload.getJSONArray("exercises")
        val sets = payload.getJSONObject("sets")
        require(sets.length() in 1..256)
        for (key in sets.keys()) {
            val match = Regex("(0|[1-9][0-9]?)-(0|[1-9][0-9]?)").matchEntire(key)
            requireNotNull(match)
            val row = exercises.getJSONObject(match.groupValues[1].toInt())
            require(match.groupValues[2].toInt() < row.getInt("sets"))
            val log = sets.getJSONObject(key)
            val name = string(log, "exercise", 100)
            val options = row.getJSONArray("alternatives")
            require(name == row.getString("name") || (0 until options.length()).any { options.getString(it) == name })
            require(string(log, "group", 64) == row.getString("group"))
            integer(log, "r", 1..200)
            val weight = log.get("w")
            require(weight is Number && weight.toDouble() in 0.0..5000.0)
        }
        return payload
    }
}
