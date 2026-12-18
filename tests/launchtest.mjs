const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
const { createRequire } = await import('node:module');
const req = createRequire(root + '/package.json');
const { Keypair, PublicKey } = req('@solana/web3.js');
const sdkm = req('@pump-fun/pump-sdk');
const L = await import(root + '/api/_launch.js');
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const TOKEN_2022 = req('@solana/spl-token').TOKEN_2022_PROGRAM_ID;
const fakeSdk = {
  fetchGlobal: async () => ({}),
  resolveQuoteMint: async () => ({ mint: L.PODE_MINT, quoteTokenProgram: TOKEN_2022, decimals: 6, pumpQuote: { accounts: {}, curve: {}, depth: 1 } }),
};
const fakeConn = { getLatestBlockhash: async () => ({ blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 1 }) };
const user = Keypair.generate().publicKey, mint = Keypair.generate().publicKey;
const meta = (feeMode) => ({ name: 'Bean Boy', symbol: 'BEAN', description: '', feeMode, links: {}, buyPode: 0 });
const uri = 'https://ipfs.io/ipfs/QmXoypizjW3WknFiJnKLwHCnL72vedxjQkDDP1mXWo6uco';
const progs = (tx) => tx.message.compiledInstructions.map((ix) => tx.message.staticAccountKeys[ix.programIdIndex].toBase58());
const disc = (name, idl = sdkm.pumpIdl) => Buffer.from(idl.instructions.find((i) => i.name === name).discriminator).toString('hex');
const ixDiscs = (tx) => tx.message.compiledInstructions.map((ix) => Buffer.from(ix.data.subarray(0, 8)).toString('hex'));
const createArgsCreator = (tx) => {
  // create_v2 args: name(str) symbol(str) uri(str) creator(pubkey) ...
  const ix = tx.message.compiledInstructions.find((i) => Buffer.from(i.data.subarray(0, 8)).toString('hex') === disc('create_v2'));
  let o = 8; const d = Buffer.from(ix.data);
  for (let k = 0; k < 3; k++) o += 4 + d.readUInt32LE(o);
  return new PublicKey(d.subarray(o, o + 32)).toBase58();
};

for (const mode of ['pode', 'holders', 'split']) {
  const b0 = await L.buildLaunch({ wallet: user.toBase58(), mint: mint.toBase58(), uri, meta: meta(mode), sdk: fakeSdk, conn: fakeConn, alt: null }).catch(async (e) => { if (!(e instanceof L.NeedsSetupError)) throw e; const r = await L.buildLaunchInstructions({ wallet: user.toBase58(), mint: mint.toBase58(), uri, meta: meta(mode), sdk: fakeSdk, conn: fakeConn }); const { blockhash } = await fakeConn.getLatestBlockhash(); return { txs: [L.compileTx({ payer: user, blockhash, ixs: r.ixs, alt: null }).tx] }; });
  const b = { tx: b0.txs[0] };
  const p = progs(b.tx);
  const pumpIx = p.filter((x) => x === sdkm.PUMP_PROGRAM_ID.toBase58()).length;
  assert(b.tx.message.staticAccountKeys[0].equals(user), `${mode}: the launcher pays (fee payer)`);
  const signers = b.tx.message.staticAccountKeys.slice(0, b.tx.message.header.numRequiredSignatures).map(String);
  assert(signers.includes(mint.toBase58()) && !signers.includes(L.PODE_WALLET.toBase58()), `${mode}: only launcher + new mint sign, never pode's wallet`);
  const c = createArgsCreator(b.tx);
  if (mode === 'split') {
    assert(c === user.toBase58(), 'split: launcher is creator at creation');
    const d = ixDiscs(b.tx);
    const feeIdl = sdkm.PUMP_SDK.offlinePumpFeeProgram?.idl;
    const iCreate = d.indexOf(disc('create_v2'));
    const after = p.slice(iCreate + 1);
    const ATA = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
    const nAta = after.findIndex((x) => x !== ATA);
    const feeProg = after.slice(nAta);
    assert(nAta === 3 && feeProg.length === 2 && feeProg.every((x) => x === sdkm.PUMP_FEE_PROGRAM_ID.toBase58()), 'split: create, then 3 PODE accounts, then fee-sharing config, then the one-time share update, same tx');
    // shares: decode update_fee_shares_v2 data for 2 x (pubkey,u16)
    const upd = Buffer.from(b.tx.message.compiledInstructions.at(-1).data);
    const hex = upd.toString('hex');
    assert(hex.includes(L.PODE_WALLET.toBuffer().toString('hex') + '8813') && hex.includes(user.toBuffer().toString('hex') + '8813'), 'split: shares are exactly 50% pode / 50% launcher');
  } else {
    assert(c === L.PODE_WALLET.toBase58(), `${mode}: creator written into the coin is pode's wallet`);
    assert(pumpIx === 1, `${mode}: one pump create, no extra steps`);
  }
  if (mode === 'holders') {
    const ix = b.tx.message.compiledInstructions.find((i) => Buffer.from(i.data.subarray(0, 8)).toString('hex') === disc('create_v2'));
    assert(ix.data.at(-1) === 1, 'holders: is_holder_reward flag set');
  }
}
let threw = false;
try { await L.buildLaunch({ wallet: L.PODE_WALLET.toBase58(), mint: mint.toBase58(), uri, meta: meta('split'), sdk: fakeSdk, conn: fakeConn }); } catch { threw = true; }
assert(threw, 'pode can\'t be both halves of a split');
