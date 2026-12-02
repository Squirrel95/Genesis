package com.squirrelstudios.genesis.gamevault

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class VaultImportTest {
    private val payload = """window.GameVaultData={"games":[{"id":"gta5","title":"GTA V"}],"records":[{"id":"p","game":"gta5","title":"Prologue","status":"verified","guide":{"order":1,"actions":[{"do":"Follow tutorial"}]}}],"sources":{}};"""
    @Test fun preservesMissionDetails() {
        val data = Vault.parse(payload.toByteArray())
        assertEquals(1, data.entries.size)
        assertEquals("Prologue", data.entries.single().title)
        assertEquals(1, data.entries.single().order)
        assertEquals("Follow tutorial", data.entries.single().guide!!.getJSONArray("actions").getJSONObject(0).getString("do"))
    }
    @Test fun extractsDatabaseWithoutExecutingApk() {
        val bytes = ByteArrayOutputStream()
        ZipOutputStream(bytes).use {
            it.putNextEntry(ZipEntry("assets/gamevault/data.js"))
            it.write(payload.toByteArray())
            it.closeEntry()
        }
        assertArrayEquals(payload.toByteArray(), extractGameVault(ByteArrayInputStream(bytes.toByteArray())))
    }
    @Test fun rejectsDuplicateRecords() {
        val invalid = payload.replace("}],\"sources", "},{\"id\":\"p\",\"game\":\"gta5\",\"title\":\"Duplicate\"}],\"sources")
        assertThrows(IllegalArgumentException::class.java) { Vault.parse(invalid.toByteArray()) }
    }
}
