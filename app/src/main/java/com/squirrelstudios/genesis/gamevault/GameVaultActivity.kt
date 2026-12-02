package com.squirrelstudios.genesis.gamevault

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.AtomicFile
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.InputStream
import java.io.ByteArrayOutputStream
import java.util.Locale
import java.util.zip.ZipInputStream

private val Green = Color(0xFF9AF078)
private val Orange = Color(0xFFFFB66A)
private val Yellow = Color(0xFFFFDE78)
private val Blue = Color(0xFF83C8FF)
private val Purple = Color(0xFFD5A2FF)
private val Red = Color(0xFFFF8088)
private val Steel = Color(0xFF191D21)
private val Muted = Color(0xFFBEC6CE)
private const val MAX_BYTES = 8 * 1024 * 1024

internal fun readBounded(input: InputStream): ByteArray {
    val out = ByteArrayOutputStream()
    val buffer = ByteArray(8192)
    while (true) {
        val n = input.read(buffer)
        if (n == -1) break
        require(out.size() + n <= MAX_BYTES) { "Database is too large." }
        out.write(buffer, 0, n)
    }
    return out.toByteArray()
}

internal fun extractGameVault(input: InputStream): ByteArray {
    val buffered = input.buffered()
    buffered.mark(4)
    val zip = buffered.read() == 80 && buffered.read() == 75
    buffered.reset()
    if (!zip) return readBounded(buffered)
    ZipInputStream(buffered).use { stream ->
        var entry = stream.nextEntry
        while (entry != null) {
            if (entry.name == "assets/gamevault/data.js" && !entry.isDirectory) {
                return readBounded(stream)
            }
            stream.closeEntry()
            entry = stream.nextEntry
        }
    }
    error("No GameVault database found in this APK.")
}

private fun JSONArray?.objects(): List<JSONObject> =
    if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
private fun JSONArray?.strings(): List<String> =
    if (this == null) emptyList() else (0 until length()).mapNotNull { optString(it).takeIf(String::isNotBlank) }
private fun JSONObject.field(key: String): String =
    if (isNull(key)) "" else optString(key, "").takeUnless { it == "null" }.orEmpty()

internal data class Entry(
    val id: String, val game: String, val title: String, val category: String,
    val status: String, val claim: String, val guide: JSONObject?, val raw: JSONObject,
    val search: String
) {
    val order: Int get() = guide?.optInt("order", Int.MAX_VALUE) ?: Int.MAX_VALUE
}
internal data class Vault(val games: Map<String,String>, val entries: List<Entry>, val sources: JSONObject) {
    companion object {
        fun parse(bytes: ByteArray): Vault {
            val text = bytes.toString(Charsets.UTF_8).trim().removePrefix("\uFEFF")
            val json = JSONObject(text.removePrefix("window.GameVaultData=").trim().removeSuffix(";"))
            val games = json.getJSONArray("games").objects().associate { it.getString("id") to it.getString("title") }
            require(games.isNotEmpty()) { "No games in database." }
            val entries = json.getJSONArray("records").objects().map { r ->
                val id = r.getString("id")
                val game = r.getString("game")
                val title = r.getString("title")
                require(id.isNotBlank() && title.isNotBlank() && game in games) { "Invalid record." }
                Entry(id, game, title, r.field("category"), r.field("status"), r.field("claim"),
                    r.optJSONObject("guide"), r, r.toString().lowercase(Locale.ROOT))
            }
            require(entries.isNotEmpty() && entries.map { it.id }.distinct().size == entries.size) { "Missing or duplicate records." }
            return Vault(games, entries, json.optJSONObject("sources") ?: JSONObject())
        }
    }
}

private class VaultStore(context: Context) {
    private val file = AtomicFile(context.filesDir.resolve("native-gamevault.json"))
    fun load(): Vault? = if (file.baseFile.exists()) file.openRead().use { Vault.parse(readBounded(it)) } else null
    fun import(context: Context, uri: Uri): Vault {
        val bytes = context.contentResolver.openInputStream(uri)?.use(::extractGameVault)
            ?: error("Could not open the selected file.")
        val vault = Vault.parse(bytes)
        val output = file.startWrite()
        try {
            output.write(bytes)
            file.finishWrite(output)
        } catch (e: Exception) {
            file.failWrite(output)
            throw e
        }
        return vault
    }
}

class GameVaultActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val store = VaultStore(this)
        setContent {
            MaterialTheme(colorScheme = darkColorScheme(primary = Green, surface = Steel, background = Color(0xFF101316))) {
                VaultScreen(this, store)
            }
        }
    }
}

@Composable
private fun VaultScreen(context: Context, store: VaultStore) {
    val scope = rememberCoroutineScope()
    var vault by remember { mutableStateOf<Vault?>(null) }
    var selected by remember { mutableStateOf<Entry?>(null) }
    var game by remember { mutableStateOf("ark") }
    var query by remember { mutableStateOf("") }
    var missionsOnly by remember { mutableStateOf(false) }
    var includeArchive by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<Entry>>(emptyList()) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch {
            busy = true
            error = ""
            try {
                val imported = withContext(Dispatchers.IO) { store.import(context, uri) }
                vault = imported
                selected = null
                if (game !in imported.games) game = imported.games.keys.first()
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { error = e.message ?: "Import failed." }
            finally { busy = false }
        }
    }
    LaunchedEffect(Unit) {
        try {
            vault = withContext(Dispatchers.IO) { store.load() }
            vault?.let { if (game !in it.games) game = it.games.keys.first() }
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { error = e.message ?: "Unable to load saved database." }
        finally { busy = false }
    }
    LaunchedEffect(vault, game, query, missionsOnly, includeArchive) {
        val current = vault
        val terms = query.trim().lowercase(Locale.ROOT).split(Regex("\\s+")).filter { it.isNotBlank() }
        results = withContext(Dispatchers.Default) {
            current?.entries.orEmpty().filter { entry ->
                entry.game == game && (includeArchive || entry.status == "verified") &&
                    (!missionsOnly || entry.guide != null) &&
                    terms.all { it in entry.search }
            }.sortedWith(compareBy<Entry> { if (missionsOnly) it.order else 0 }.thenBy { it.title.lowercase(Locale.ROOT) })
        }
    }
    BackHandler(enabled = selected != null) { selected = null }
    Surface(modifier = Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal = 16.dp)) {
            Row(Modifier.fillMaxWidth().padding(vertical = 12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("Genesis • GameVault", style = MaterialTheme.typography.titleLarge, color = Green, fontWeight = FontWeight.Bold)
                if (selected != null) TextButton(onClick = { selected = null }) { Text("Back") }
            }
            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            if (error.isNotBlank()) Text(error, color = Red, modifier = Modifier.padding(vertical = 8.dp))
            val current = vault
            val entry = selected
            if (entry != null && current != null) {
                Reader(context, entry, current.sources, Modifier.weight(1f))
            } else if (current == null) {
                Text("Import your existing GameVault 0.11 APK or database JSON. The original file is not modified.", color = Muted)
                Button(onClick = { launcher.launch(arrayOf("*/*")) }, enabled = !busy) { Text("Import GameVault") }
            } else {
                Text("${current.entries.size} records • offline library", color = Muted)
                var expanded by remember { mutableStateOf(false) }
                Box {
                    TextButton(onClick = { expanded = true }) { Text(current.games[game] ?: game) }
                    DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                        current.games.forEach { (id, title) ->
                            DropdownMenuItem(text = { Text(title) }, onClick = { game = id; expanded = false })
                        }
                    }
                }
                OutlinedTextField(value = query, onValueChange = { query = it }, modifier = Modifier.fillMaxWidth(),
                    singleLine = true, label = { Text("Search missions, items, tips") })
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = missionsOnly, onClick = { missionsOnly = !missionsOnly }, label = { Text("Mission flow") })
                    FilterChip(selected = includeArchive, onClick = { includeArchive = !includeArchive }, label = { Text("Include archive") })
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("${results.size} results", color = Muted, modifier = Modifier.padding(top = 12.dp))
                    TextButton(onClick = { launcher.launch(arrayOf("*/*")) }, enabled = !busy) { Text("Replace import") }
                }
                LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(results, key = { it.id }) { item ->
                        Card(Modifier.fillMaxWidth().clickable { selected = item }) {
                            Column(Modifier.padding(12.dp)) {
                                val prefix = if (missionsOnly && item.order != Int.MAX_VALUE) "${item.order} · " else ""
                                Text(prefix + item.title, fontWeight = FontWeight.SemiBold)
                                Text(item.guide?.field("kind")?.takeIf { it.isNotBlank() } ?: item.category,
                                    color = if (item.status == "verified") Green else Yellow)
                                Text(item.claim, maxLines = 2, color = Muted, style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }
        }
    }
}

private val important = Regex("(?i)\\b(do not|must|required|mandatory|optional|missable|secret|unlock(?:s|ed)?|reward(?:s)?|warning|fail(?:s|ure)?)\\b")
@Composable
private fun GuideText(value: String) {
    if (value.isBlank()) return
    val annotated = remember(value) {
        buildAnnotatedString {
            var end = 0
            important.findAll(value).forEach { match ->
                append(value.substring(end, match.range.first))
                val word = match.value.lowercase(Locale.ROOT)
                val color = when {
                    word == "do not" || word.startsWith("fail") || word == "warning" -> Yellow
                    word == "optional" -> Muted
                    word == "missable" || word == "secret" -> Purple
                    word.startsWith("unlock") || word.startsWith("reward") -> Green
                    else -> Orange
                }
                withStyle(SpanStyle(color = color, fontWeight = FontWeight.Bold)) { append(match.value) }
                end = match.range.last + 1
            }
            append(value.substring(end))
        }
    }
    Text(annotated, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.padding(bottom = 8.dp))
}

@Composable
private fun Reader(context: Context, entry: Entry, sources: JSONObject, modifier: Modifier) {
    val guide = entry.guide
    var references by remember(entry.id) { mutableStateOf(false) }
    var revealed by remember(entry.id) { mutableStateOf(!entry.raw.optBoolean("spoiler")) }
    val actions = remember(entry.id) { guide?.optJSONArray("actions").objects() }
    LazyColumn(modifier, contentPadding = PaddingValues(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Text(entry.title, style = MaterialTheme.typography.headlineMedium, color = Green)
            Text(if (entry.status == "verified") "Source-linked record" else "Research archive · not verified", color = if (entry.status == "verified") Muted else Yellow)
            if (!revealed) Button(onClick = { revealed = true }) { Text("Reveal walkthrough and spoilers") }
        }
        if (revealed) {
            item {
                GuideText(entry.claim)
                guide?.let {
                    Text(it.field("kind"), color = if (it.field("kind").contains("side", true)) Blue else Red)
                    if (it.field("location").isNotBlank()) GuideText("Location: " + it.field("location"))
                    if (it.field("prereq").isNotBlank()) GuideText("Required before starting: " + it.field("prereq"))
                    if (it.field("objective").isNotBlank()) GuideText(it.field("objective"))
                }
            }
            items(actions.size) { index ->
                val action = actions[index]
                Text(action.field("stage"), color = Orange, fontWeight = FontWeight.Bold)
                GuideText(action.field("do"))
                if (action.field("avoid").isNotBlank()) GuideText("Do not: " + action.field("avoid"))
                if (action.field("check").isNotBlank()) GuideText("Completion: " + action.field("check"))
            }
            if (actions.isEmpty()) {
                val steps = guide?.optJSONArray("steps").strings()
                items(steps.size) { index -> GuideText("${index + 1}. ${steps[index]}") }
                if (steps.isEmpty()) item { Text("Detailed instructions not yet available.", color = Yellow) }
            }
            item {
                guide?.let { g ->
                    listOf("avoid" to "Warning", "optional" to "Optional", "missable" to "Missable",
                        "stuck" to "If stuck", "tip" to "Tip", "reward" to "Reward",
                        "unlocks" to "Unlocks", "finish" to "Completion").forEach { (key, label) ->
                        val value = g.opt(key)
                        if (value is JSONArray) value.strings().forEach { GuideText("$label: $it") }
                        else if (g.field(key).isNotBlank()) GuideText("$label: " + g.field(key))
                    }
                }
                HorizontalDivider()
                TextButton(onClick = { references = !references }) { Text(if (references) "Hide references" else "Sources and research notes") }
                if (references) {
                    GuideText(guide?.field("evidence_scope").orEmpty())
                    entry.raw.optJSONArray("sources").strings().forEach { id ->
                        val source = sources.optJSONObject(id)
                        val url = source?.field("url").orEmpty()
                        if (url.startsWith("https://") || url.startsWith("http://")) {
                            TextButton(onClick = {
                                runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                            }) { Text(source?.field("publisher").orEmpty().ifBlank { url }) }
                        }
                    }
                }
            }
        }
    }
}
