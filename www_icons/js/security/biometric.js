// Fingerprint / face unlock through @aparajita/capacitor-biometric-auth (v10 API).
// Biometrics are an extra way to unlock. The PIN always remains available as the fallback.
import { BiometricAuth, AndroidBiometryStrength } from '@aparajita/capacitor-biometric-auth';

// Only strong biometrics count. Weak face unlock on some Android devices is not accepted.
export async function biometricAvailable() {
  try {
    const info = await BiometricAuth.checkBiometry();
    return { available: !!info.strongBiometryIsAvailable, reason: info.reason || '' };
  } catch (e) {
    return { available: false, reason: String((e && e.message) || e) };
  }
}

// Resolves true only when the user passes the biometric check.
// Cancelling, lockout, no enrolment, or a sensor error all resolve false, and the PIN remains available.
export async function biometricPrompt(reason) {
  try {
    await BiometricAuth.authenticate({
      reason,
      androidTitle: 'Unlock Expenses',
      cancelTitle: 'Use PIN',
      allowDeviceCredential: false,
      iosFallbackTitle: '',
      androidBiometryStrength: AndroidBiometryStrength.strong,
    });
    return true;
  } catch (e) {
    return false;
  }
}
