package net.boundcorp.yodel.radio.wake

import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import net.boundcorp.yodel.radio.transport.RadioProfile

/**
 * State-scoped Wake-Word Arbiter & Registry:
 * - Enforces IDLE / ACTIVE_TX / MUTED state scoping so "over"/"cancel" never misfire during idle chatter.
 * - Enforces per-rule cooldowns and wind-aware adaptive threshold tightening (+0.05 in heavy wind).
 * - Evaluates all enabled few-shot acoustic prototypes in one fast O(N) dot-product pass.
 * - Persists custom rules & trained embeddings cleanly as JSON on-device.
 */
class WakeArbiter(
  private val embedder: WakeEmbedder = LogBandWakeEmbedder(),
  private val storageFile: File? = null,
) {
  private val rules = mutableListOf<WakeRule>()
  private val lastTriggerByRuleId = HashMap<String, Long>()

  init {
    val loaded = loadFromDisk()
    if (loaded.isNotEmpty()) {
      for (r in loaded) {
        val dup = r.engine == WakeEngineType.TEXT_KWS && rules.any {
          it.engine == WakeEngineType.TEXT_KWS &&
            it.phrase.equals(r.phrase, ignoreCase = true) &&
            it.action.type == r.action.type &&
            it.action.roomId == r.action.roomId
        }
        if (!dup) rules.add(r)
      }
      if (rules.size != loaded.size) saveToDisk()
    } else {
      rules.addAll(DefaultWakeRules.alpinePack())
    }
  }

  @Synchronized
  fun getRules(): List<WakeRule> = rules.toList()

  @Synchronized
  fun upsertRule(rule: WakeRule) {
    val idx = rules.indexOfFirst {
      it.id == rule.id || (
        rule.engine == WakeEngineType.TEXT_KWS &&
          it.engine == WakeEngineType.TEXT_KWS &&
          it.phrase.equals(rule.phrase, ignoreCase = true) &&
          it.action.type == rule.action.type &&
          it.action.roomId == rule.action.roomId
        )
    }
    if (idx >= 0) rules[idx] = rule else rules.add(0, rule)
    saveToDisk()
  }

  @Synchronized
  fun removeRule(ruleId: String) {
    rules.removeAll { it.id == ruleId }
    lastTriggerByRuleId.remove(ruleId)
    saveToDisk()
  }

  @Synchronized
  fun setRuleEnabled(ruleId: String, enabled: Boolean) {
    val idx = rules.indexOfFirst { it.id == ruleId }
    if (idx >= 0) {
      rules[idx] = rules[idx].copy(enabled = enabled)
      saveToDisk()
    }
  }

  @Synchronized
  fun setRuleThreshold(ruleId: String, threshold: Float): Float? {
    val idx = rules.indexOfFirst { it.id == ruleId }
    if (idx < 0) return null
    val clamped = ((threshold.coerceIn(0.50f, 0.95f) * 100f).toInt() / 100f)
    rules[idx] = rules[idx].copy(threshold = clamped)
    saveToDisk()
    return clamped
  }

  @Synchronized
  fun trainFewShotRule(
    id: String,
    label: String,
    action: WakeAction,
    allowedStates: Set<WakeStateScope>,
    samplesPcm: List<ShortArray>,
    sampleRateHz: Int,
    threshold: Float = 0.78f,
  ): WakeRule {
    val prototypes = LogBandWakeEmbedder.buildAugmentedPrototypes(embedder, samplesPcm, sampleRateHz)
    val rule = WakeRule(
      id = id,
      label = label,
      engine = WakeEngineType.FEW_SHOT_ACOUSTIC,
      phrase = label.lowercase(),
      threshold = threshold,
      cooldownMs = 1_800L,
      allowedStates = allowedStates,
      action = action,
      enabled = true,
      sampleCount = samplesPcm.size,
      prototypes = prototypes,
    )
    upsertRule(rule)
    return rule
  }

  /**
   * Evaluates a live audio window against all enabled FEW_SHOT_ACOUSTIC rules allowed in `currentState`.
   * Applies a +0.05 adaptive threshold boost when wind attenuation exceeds 12 dB.
   */
  @Synchronized
  fun evaluateAudioWindow(
    pcmWindow: ShortArray,
    sampleRateHz: Int,
    currentState: WakeStateScope,
    windCutDb: Float = 0f,
    nowMs: Long = System.currentTimeMillis(),
  ): WakeDetection? {
    val candidates = rules.filter {
      it.enabled &&
        it.engine == WakeEngineType.FEW_SHOT_ACOUSTIC &&
        it.prototypes.isNotEmpty() &&
        currentState in it.allowedStates
    }
    if (candidates.isEmpty()) return null

    val query = embedder.embed(pcmWindow, sampleRateHz)
    val windBoost = if (windCutDb >= 12f) 0.05f else 0f

    var bestRule: WakeRule? = null
    var bestScore = -1f

    for (rule in candidates) {
      val lastMs = lastTriggerByRuleId[rule.id] ?: 0L
      if (nowMs - lastMs < rule.cooldownMs) continue

      var ruleMax = -1f
      for (proto in rule.prototypes) {
        val sim = LogBandWakeEmbedder.cosineSimilarity(query, proto)
        if (sim > ruleMax) ruleMax = sim
      }
      val effectiveThresh = (rule.threshold + windBoost).coerceAtMost(0.97f)
      if (ruleMax >= effectiveThresh && ruleMax > bestScore) {
        bestScore = ruleMax
        bestRule = rule
      }
    }

    val winner = bestRule ?: return null
    lastTriggerByRuleId[winner.id] = nowMs
    return WakeDetection(
      ruleId = winner.id,
      label = winner.label,
      confidence = bestScore,
      action = winner.action,
      timestampMs = nowMs,
    )
  }

  /**
   * Evaluates a recognized text phrase (from Tier 1 KWS / simulated voice trigger) against
   * enabled rules allowed in `currentState`.
   */
  @Synchronized
  fun evaluatePhrase(
    spokenText: String,
    confidence: Float,
    currentState: WakeStateScope,
    windCutDb: Float = 0f,
    nowMs: Long = System.currentTimeMillis(),
  ): WakeDetection? {
    val norm = spokenText.trim().lowercase()
    if (norm.isEmpty()) return null
    val windBoost = if (windCutDb >= 12f) 0.05f else 0f

    for (rule in rules) {
      if (!rule.enabled) continue
      if (currentState !in rule.allowedStates) continue
      val lastMs = lastTriggerByRuleId[rule.id] ?: 0L
      if (nowMs - lastMs < rule.cooldownMs) continue
      val effectiveThresh = (rule.threshold + windBoost).coerceAtMost(0.97f)
      if (confidence < effectiveThresh) continue

      if (norm.contains(rule.phrase.lowercase())) {
        lastTriggerByRuleId[rule.id] = nowMs
        return WakeDetection(
          ruleId = rule.id,
          label = rule.label,
          confidence = confidence,
          action = rule.action,
          timestampMs = nowMs,
        )
      }
    }
    return null
  }

  @Synchronized
  fun triggerRuleByIdForTest(
    ruleId: String,
    currentState: WakeStateScope,
    nowMs: Long = System.currentTimeMillis(),
  ): Pair<WakeDetection?, String?> {
    val rule = rules.firstOrNull { it.id == ruleId } ?: return null to "Rule not found"
    if (!rule.enabled) return null to "'${rule.label}' is disabled"
    if (currentState !in rule.allowedStates) {
      val allowed = rule.allowedStates.joinToString("/") { it.name }
      return null to "'${rule.label}' blocked in $currentState (only active in $allowed)"
    }
    lastTriggerByRuleId[rule.id] = nowMs
    return WakeDetection(
      ruleId = rule.id,
      label = rule.label,
      confidence = 0.96f,
      action = rule.action,
      timestampMs = nowMs,
    ) to null
  }

  private fun saveToDisk() {
    val file = storageFile ?: return
    runCatching {
      val arr = JSONArray()
      for (r in rules) {
        val obj = JSONObject()
          .put("id", r.id)
          .put("label", r.label)
          .put("engine", r.engine.name)
          .put("phrase", r.phrase)
          .put("threshold", r.threshold.toDouble())
          .put("cooldownMs", r.cooldownMs)
          .put("enabled", r.enabled)
          .put("sampleCount", r.sampleCount)
          .put("allowedStates", JSONArray(r.allowedStates.map { it.name }))
          .put(
            "action",
            JSONObject()
              .put("type", r.action.type.name)
              .put("roomId", r.action.roomId)
              .put("muted", r.action.muted)
              .put("profile", r.action.profile?.name),
          )
        if (r.prototypes.isNotEmpty()) {
          val protoArr = JSONArray()
          for (p in r.prototypes) {
            val vec = JSONArray()
            for (v in p) vec.put(v.toDouble())
            protoArr.put(vec)
          }
          obj.put("prototypes", protoArr)
        }
        arr.put(obj)
      }
      file.parentFile?.mkdirs()
      file.writeText(arr.toString())
    }
  }

  private fun loadFromDisk(): List<WakeRule> {
    val file = storageFile ?: return emptyList()
    if (!file.exists()) return emptyList()
    return runCatching {
      val arr = JSONArray(file.readText())
      val loaded = mutableListOf<WakeRule>()
      for (i in 0 until arr.length()) {
        val o = arr.getJSONObject(i)
        val statesArr = o.getJSONArray("allowedStates")
        val states = mutableSetOf<WakeStateScope>()
        for (s in 0 until statesArr.length()) {
          runCatching { WakeStateScope.valueOf(statesArr.getString(s)) }.getOrNull()?.let { states += it }
        }
        val actObj = o.getJSONObject("action")
        val action = WakeAction(
          type = WakeActionType.valueOf(actObj.getString("type")),
          roomId = if (actObj.isNull("roomId")) null else actObj.optInt("roomId"),
          muted = if (actObj.isNull("muted")) null else actObj.optBoolean("muted"),
          profile = if (actObj.isNull("profile")) null else runCatching {
            RadioProfile.valueOf(actObj.getString("profile"))
          }.getOrNull(),
        )
        val protos = mutableListOf<FloatArray>()
        val protoArr = o.optJSONArray("prototypes")
        if (protoArr != null) {
          for (p in 0 until protoArr.length()) {
            val vec = protoArr.getJSONArray(p)
            protos += FloatArray(vec.length()) { k -> vec.getDouble(k).toFloat() }
          }
        }
        loaded += WakeRule(
          id = o.getString("id"),
          label = o.getString("label"),
          engine = WakeEngineType.valueOf(o.getString("engine")),
          phrase = o.getString("phrase"),
          threshold = o.optDouble("threshold", 0.72).toFloat(),
          cooldownMs = o.optLong("cooldownMs", 1_500L),
          allowedStates = states,
          action = action,
          enabled = o.optBoolean("enabled", true),
          sampleCount = o.optInt("sampleCount", 0),
          prototypes = protos,
        )
      }
      loaded
    }.getOrDefault(emptyList())
  }
}
