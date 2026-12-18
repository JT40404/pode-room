// Makes a brand-new wallet for pode. Run it on your own computer:
//   npm run new-wallet
// Paste both lines into Vercel → Settings → Environment Variables.
// Never commit the secret, never paste it in chat, and keep only small
// amounts of SOL/tokens in this wallet: it is a hot wallet on a server.
import { Keypair } from '@solana/web3.js';
import bs58 from 'bs58';

const k = Keypair.generate();
console.log('\npode has a new wallet:\n');
console.log(`PODE_PUBLIC_KEY=${k.publicKey.toBase58()}`);
console.log(`PODE_SECRET_KEY=${bs58.encode(k.secretKey)}`);
console.log('\nfund it with ~0.05 SOL so pode can pay for his diary memos.\n');
