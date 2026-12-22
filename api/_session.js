// Wallet sign-in (prove you own a wallet, no transaction) and pode's signed replies.
import crypto from 'node:crypto';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { podeKeypair } from './_solana.js';
import { verifyWalletSig } from './_sigcheck.js';

const SECRET = process.env.SESSION_SECRET || '';
export const authEnabled = () => SECRET.length >= 16;
const hmac = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
const NONCE_TTL = 5 * 60 * 1000;
const SESSION_TTL = 12 * 60 * 60 * 1000;

export function makeNonce() {
  const n = `${Date.now()}.${crypto.randomBytes(9).toString('base64url')}`;
  return `${n}.${hmac('nonce:' + n)}`;
}

export const SITE = 'www.podechan.org';
export function signInMessage(wallet, nonce) {
  return `pode's room wants to know it's you.\n\nsite: ${SITE}\nwallet: ${wallet}\nnonce: ${nonce}\n\nthis only proves you own this wallet. it costs nothing and moves nothing. only sign this on ${SITE}.`;
}
// the text before the site line was added; still accepted for a while so open tabs keep working
const oldSignInMessage = (wallet, nonce) => `pode's room wants to know it's you.\n\nwallet: ${wallet}\nnonce: ${nonce}\n\nthis only proves you own this wallet. it costs nothing and moves nothing.`;
const OLD_TEXT_UNTIL = Date.parse('2027-01-08T00:00:00Z');

function verifyNonce(nonce) {
  const parts = String(nonce).split('.');
  if (parts.length !== 3) return false;
  const [ts, rnd, mac] = parts;
  const expect = hmac(`nonce:${ts}.${rnd}`);
  if (mac.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expect))) return false;
  return Date.now() - Number(ts) < NONCE_TTL;
}

export function verifySignIn({ wallet, nonce, signature, signed }) {
  if (!verifyNonce(nonce)) return false;
  if (verifyWalletSig(signInMessage(wallet, nonce), wallet, signature, signed)) return true;
  return Date.now() < OLD_TEXT_UNTIL && verifyWalletSig(oldSignInMessage(wallet, nonce), wallet, signature, signed);
}

export function makeSession(payload, ttl = SESSION_TTL) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + Math.min(ttl, SESSION_TTL) })).toString('base64url');
  return `${body}.${hmac('s:' + body)}`;
}

export function readSession(token) {
  if (!authEnabled() || !token) return null;
  const [body, mac] = String(token).split('.');
  if (!body || !mac) return null;
  const expect = hmac('s:' + body);
  if (mac.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expect))) return null;
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString());
    return s.exp > Date.now() ? s : null;
  } catch {
    return null;
  }
}

/**
 * pode signs what he said with his wallet key.
 * The signed bytes start with 0xff, which can never be a valid Solana
 * transaction message, so a signed reply can't be replayed as a transaction.
 */
export const REPLY_PREFIX = 'pode-signed-reply-v1\n';
export function signReply(fields) {
  const kp = podeKeypair();
  if (!kp) return null;
  const payload = JSON.stringify(fields);
  const bytes = Buffer.concat([Buffer.from([0xff]), Buffer.from(REPLY_PREFIX + payload, 'utf8')]);
  return { payload, sig: bs58.encode(nacl.sign.detached(bytes, kp.secretKey)), signer: kp.publicKey.toBase58() };
}

export const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
