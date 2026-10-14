/** Parowanie urządzenia kodem jednorazowym (POST rejestracji, podpis dowodu posiadania klucza). */
import { DeviceType, type DeviceRegistered, type DeviceRegistration } from './contract.ts';
import { signedHeaders } from './signing.ts';
import { REGISTER_DEVICE_ID } from './signing.ts';
import { createDeviceKey, DEVICE_STATE_KEY, loadSigner, type DeviceRecord, type StateStore, type WrapKeyStore } from './vault.ts';
import { corePaths, type CorePaths } from './paths.ts';

const CODE_ALPHABET = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/;

export class PairingError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'PairingError';
    this.code = code;
  }
}

export function normalizePairingCode(raw: string): string {
  return raw.replace(/[\s-]/g, '').toUpperCase();
}

export function isValidPairingCode(raw: string): boolean {
  return CODE_ALPHABET.test(normalizePairingCode(raw));
}

export interface PairDeps {
  state: StateStore;
  wrapStore: WrapKeyStore;
  fetchImpl?: typeof fetch;
  paths?: CorePaths;
  now?: () => number;
}

function unwrapPayload(json: unknown): Record<string, unknown> {
  const obj = (json ?? {}) as Record<string, unknown>;
  const inner = obj['payload'];
  return inner && typeof inner === 'object' ? (inner as Record<string, unknown>) : obj;
}

export async function pairDevice(
  coreOrigin: string, rawCode: string, deviceName: string, deps: PairDeps,
): Promise<DeviceRecord> {
  if (!isValidPairingCode(rawCode)) {
    throw new PairingError('E_PAIRING_CODE_INVALID', 'Kod ma 10 znaków (litery i cyfry bez 0, 1, I, O).');
  }
  const name = deviceName.trim().slice(0, 80) || 'Przeglądarka';
  const paths = deps.paths ?? corePaths;
  const fetchImpl = deps.fetchImpl ?? fetch;

  const { publicKey, sealed } = await createDeviceKey(deps.wrapStore);
  const registration: DeviceRegistration = {
    pairingCode: normalizePairingCode(rawCode), deviceName: name, deviceType: DeviceType.BROWSER, publicKey,
  };
  const body = JSON.stringify(registration);
  const signer = await loadSigner(deps.wrapStore, sealed);
  const headers = await signedHeaders(signer, 'POST', paths.register, body, REGISTER_DEVICE_ID, deps.now);

  let response: Response;
  try {
    response = await fetchImpl(coreOrigin + paths.register, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body,
      credentials: 'omit',
    });
  } catch {
    throw new PairingError('E_UNREACHABLE', 'Nie można połączyć się z rdzeniem Danaco Too.');
  }
  const json: unknown = await response.json().catch(() => ({}));
  const payload = unwrapPayload(json);
  if (!response.ok) {
    throw new PairingError(String(payload['code'] ?? 'E_PAIRING'), String(payload['message'] ?? 'Parowanie nie powiodło się.'));
  }
  const registered = payload as unknown as DeviceRegistered;
  if (typeof registered.deviceId !== 'string') {
    throw new PairingError('E_BAD_RESPONSE', 'Rdzeń zwrócił niepoprawną odpowiedź rejestracji.');
  }
  const record: DeviceRecord = {
    deviceId: registered.deviceId, level: String(registered.level), name, coreOrigin, publicKey, sealed,
    pairedAt: new Date().toISOString(),
  };
  await deps.state.set(DEVICE_STATE_KEY, record);
  return record;
}
