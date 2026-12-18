// Checks that a wallet signed a given text.
// Accepts two shapes, because wallets differ:
//  1. raw: an ed25519 signature over the exact UTF-8 text (phantom, solflare, most wallets)
//  2. off-chain message envelope (Anza OCMS, v0 or v1): the wallet signed bytes that start with
//     "\xffsolana offchain", list the wallet as a signer, and end with the exact text.
//     Some wallets (and ledgers) sign this way. No transaction can start with those bytes.
import nacl from 'tweetnacl';
import bs58 from 'bs58';

const DOMAIN = Buffer.from('\xffsolana offchain', 'latin1');

function hasSigner(env, pk) {
  for (let i = DOMAIN.length; i + 32 <= env.length; i++) if (env.subarray(i, i + 32).equals(pk)) return true;
  return false;
}

/**
 * @param {string} text the message the server expects
 * @param {string} wallet base58 address
 * @param {string} signature base58 ed25519 signature
 * @param {string} [signedB64] base64 of the bytes the wallet actually signed, when it isn't the raw text
 */
export function verifyWalletSig(text, wallet, signature, signedB64) {
  try {
    const pk = Buffer.from(bs58.decode(String(wallet)));
    const sig = bs58.decode(String(signature || ''));
    if (pk.length !== 32 || sig.length !== 64) return false;
    const msg = Buffer.from(text, 'utf8');
    if (nacl.sign.detached.verify(msg, sig, pk)) return true;
    if (!signedB64) return false;
    const env = Buffer.from(String(signedB64), 'base64');
    if (env.length > 4096 || env.length < DOMAIN.length + msg.length + 33) return false;
    if (!env.subarray(0, DOMAIN.length).equals(DOMAIN)) return false;
    if (!env.subarray(env.length - msg.length).equals(msg)) return false;
    if (!hasSigner(env.subarray(0, env.length - msg.length), pk)) return false;
    return nacl.sign.detached.verify(env, sig, pk);
  } catch {
    return false;
  }
}
