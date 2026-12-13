// القفل التلقائي + الدخول بالبصمة (WebAuthn) على نفس الجهاز
export const LOCK_MS = 15 * 60 * 1000
const LAST = 'elg_last_active'
const bioKey = uid => `elg_bio_${uid}`
const askKey = uid => `elg_bio_asked_${uid}`

export const touchActive = () => localStorage.setItem(LAST, String(Date.now()))
export const isExpired = () => {
  const t = Number(localStorage.getItem(LAST) || 0)
  return !t || Date.now() - t > LOCK_MS
}

const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0))
const rand = n => crypto.getRandomValues(new Uint8Array(n))

export async function bioSupported() {
  try {
    return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
  } catch { return false }
}
export const bioEnabled = uid => !!localStorage.getItem(bioKey(uid))
export const bioAsked = uid => !!localStorage.getItem(askKey(uid))
export const markBioAsked = uid => localStorage.setItem(askKey(uid), '1')
export const disableBio = uid => localStorage.removeItem(bioKey(uid))

export async function enableBio(user, displayName) {
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { name: 'الجاويش', id: location.hostname },
      user: { id: new TextEncoder().encode(user.id).slice(0, 64), name: user.email, displayName: displayName || user.email },
      challenge: rand(32),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60000,
    },
  })
  localStorage.setItem(bioKey(user.id), b64(cred.rawId))
  markBioAsked(user.id)
}

export async function bioUnlock(uid) {
  const id = localStorage.getItem(bioKey(uid))
  if (!id) throw new Error('no-bio')
  const res = await navigator.credentials.get({
    publicKey: {
      challenge: rand(32), rpId: location.hostname, timeout: 60000, userVerification: 'required',
      allowCredentials: [{ type: 'public-key', id: unb64(id), transports: ['internal', 'hybrid'] }],
    },
  })
  if (!res || !res.response?.authenticatorData) throw new Error('failed')
  // تأكيد إن الجهاز اتحقق من صاحبه (بصمة / وجه / رمز القفل)
  const flags = new Uint8Array(res.response.authenticatorData)[32]
  if (!(flags & 0x04)) throw new Error('not-verified')
  return true
}
