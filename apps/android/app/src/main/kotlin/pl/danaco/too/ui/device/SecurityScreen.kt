// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.ui.device

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import java.security.SecureRandom
import kotlinx.coroutines.launch
import pl.danaco.too.AppContainer
import pl.danaco.too.R
import pl.danaco.too.audit.ActionKind
import pl.danaco.too.audit.ActionResult
import pl.danaco.too.designtokens.TooSize
import pl.danaco.too.designtokens.TooSpacing
import pl.danaco.too.device.DeviceKeyInfo
import pl.danaco.too.device.KeyAlgorithm
import pl.danaco.too.device.KeySecurityLevel
import pl.danaco.too.device.hasPermission
import pl.danaco.too.security.GuardResult

private class PermissionGroup(val id: String, val title: Int, val reason: Int, val permissions: List<String>)

private val groups = listOf(
    PermissionGroup("powiadomienia", R.string.perm_notifications, R.string.perm_notifications_why, listOf(Manifest.permission.POST_NOTIFICATIONS)),
    PermissionGroup("mikrofon", R.string.perm_microphone, R.string.perm_microphone_why, listOf(Manifest.permission.RECORD_AUDIO)),
    PermissionGroup("sms", R.string.perm_sms, R.string.perm_sms_why, listOf(Manifest.permission.RECEIVE_SMS, Manifest.permission.SEND_SMS)),
    PermissionGroup("polaczenia", R.string.perm_calls, R.string.perm_calls_why, listOf(Manifest.permission.READ_PHONE_STATE, Manifest.permission.READ_CALL_LOG)),
    // Grupa „kontakty” usunięta razem z uprawnieniem READ_CONTACTS (nazwa rozmówcy pochodzi z CallLog.CACHED_NAME).
)

/** Uprawnienia z wyjaśnieniem przed prośbą oraz klucz urządzenia (Keystore/StrongBox) i próba potwierdzenia biometrią. */
@Composable
fun SecurityScreen(container: AppContainer, onBack: () -> Unit) {
    val context = LocalContext.current
    var refresh by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { refresh++ }
    val scope = rememberCoroutineScope()
    var keyInfo by remember { mutableStateOf<DeviceKeyInfo?>(null) }
    var keyMessage by remember { mutableStateOf<String?>(null) }
    var guardMessage by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(refresh) { keyInfo = container.deviceKeys.info() }

    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { refresh++ }

    SubScreenFrame(stringResource(R.string.security_title), onBack, "ekran_bezpieczenstwa") {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = TooSpacing.od4),
            verticalArrangement = Arrangement.spacedBy(TooSpacing.od3),
        ) {
            Text(stringResource(R.string.perm_title), style = MaterialTheme.typography.titleLarge)
            groups.forEach { group ->
                val granted = refresh >= 0 && group.permissions.all { hasPermission(context, it) }
                SectionCard(Modifier.testTag("uprawnienie_${group.id}")) {
                    Text(stringResource(group.title), style = MaterialTheme.typography.titleMedium)
                    Text(stringResource(group.reason), style = MaterialTheme.typography.bodyMedium)
                    if (granted) {
                        Text(stringResource(R.string.perm_granted), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleSmall)
                    } else {
                        Button(
                            onClick = { launcher.launch(group.permissions.toTypedArray()) },
                            modifier = Modifier.defaultMinSize(minHeight = TooSize.minTouch).testTag("zezwol_${group.id}"),
                        ) { Text(stringResource(R.string.perm_allow)) }
                    }
                }
            }
            Text(stringResource(R.string.perm_restricted), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            OutlinedButton(
                onClick = {
                    context.startActivity(
                        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                    )
                },
                modifier = Modifier.defaultMinSize(minHeight = TooSize.minTouch),
            ) { Text(stringResource(R.string.perm_open_app_settings)) }

            Text(stringResource(R.string.key_title), style = MaterialTheme.typography.titleLarge)
            SectionCard(Modifier.testTag("karta_klucza")) {
                val info = keyInfo
                if (info == null) {
                    Text(stringResource(R.string.key_none), style = MaterialTheme.typography.bodyLarge, modifier = Modifier.testTag("klucz_brak"))
                } else {
                    Text(
                        stringResource(
                            R.string.key_algorithm,
                            when (info.algorithm) {
                                KeyAlgorithm.ED25519 -> "Ed25519"
                                KeyAlgorithm.ES256 -> "ECDSA P-256 (ES256)"
                            },
                        ),
                        style = MaterialTheme.typography.bodyLarge,
                        modifier = Modifier.testTag("klucz_algorytm"),
                    )
                    Text(
                        stringResource(
                            R.string.key_level,
                            stringResource(
                                when (info.securityLevel) {
                                    KeySecurityLevel.STRONGBOX -> R.string.key_level_strongbox
                                    KeySecurityLevel.TEE -> R.string.key_level_tee
                                    KeySecurityLevel.SOFTWARE -> R.string.key_level_software
                                    KeySecurityLevel.UNKNOWN -> R.string.key_level_unknown
                                },
                            ),
                        ),
                        style = MaterialTheme.typography.bodyLarge,
                        modifier = Modifier.testTag("klucz_poziom"),
                    )
                    Text(stringResource(R.string.key_attestation, info.attestation.size), style = MaterialTheme.typography.bodyMedium)
                }
                keyMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.testTag("klucz_komunikat")) }
                Row(horizontalArrangement = Arrangement.spacedBy(TooSpacing.od2)) {
                    Button(
                        onClick = {
                            scope.launch {
                                keyMessage = runCatching {
                                    val created = container.deviceKeys.createKey(SecureRandom().generateSeed(16))
                                    keyInfo = created
                                    container.actionLog.record(ActionKind.SECURITY, "Utworzono klucz urządzenia", created.algorithm.wire + " · " + created.securityLevel.name)
                                    null
                                }.getOrElse {
                                    container.actionLog.record(ActionKind.SECURITY, "Nie udało się utworzyć klucza urządzenia", it.message, ActionResult.FAILED)
                                    it.message
                                }
                            }
                        },
                        modifier = Modifier.defaultMinSize(minHeight = TooSize.minTouch).testTag("klucz_utworz"),
                    ) { Text(stringResource(R.string.key_create)) }
                    if (info(keyInfo)) {
                        OutlinedButton(
                            onClick = {
                                scope.launch {
                                    container.deviceKeys.deleteKey()
                                    keyInfo = null
                                    container.actionLog.record(ActionKind.SECURITY, "Usunięto klucz urządzenia")
                                }
                            },
                            modifier = Modifier.defaultMinSize(minHeight = TooSize.minTouch).testTag("klucz_usun"),
                        ) { Text(stringResource(R.string.key_delete)) }
                    }
                }
            }

            Text(stringResource(R.string.guard_title), style = MaterialTheme.typography.titleLarge)
            SectionCard {
                Text(stringResource(R.string.guard_desc), style = MaterialTheme.typography.bodyMedium)
                guardMessage?.let { Text(it, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.testTag("biometria_wynik")) }
                val confirmTitle = stringResource(R.string.guard_test_title)
                val okText = stringResource(R.string.guard_ok)
                val cancelledText = stringResource(R.string.guard_cancelled)
                Button(
                    onClick = {
                        scope.launch {
                            guardMessage = when (val r = container.guard.confirm(confirmTitle, "Danaco Too", SecureRandom().generateSeed(16))) {
                                is GuardResult.Confirmed -> okText
                                GuardResult.Cancelled -> cancelledText
                                is GuardResult.Unavailable -> r.reason
                                is GuardResult.Failed -> r.reason
                            }
                        }
                    },
                    modifier = Modifier.defaultMinSize(minHeight = TooSize.minTouch).testTag("biometria_proba"),
                ) { Text(stringResource(R.string.guard_test)) }
            }
        }
    }
}

private fun info(value: DeviceKeyInfo?): Boolean = value != null
