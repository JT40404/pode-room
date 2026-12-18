// The pump.fun SDK's ESM build trips over a CommonJS dependency in node, so it is
// loaded through its CommonJS build here. A plain require() also lets Vercel's
// bundler see the dependency and ship it with the function.
module.exports = require('@pump-fun/pump-sdk');
