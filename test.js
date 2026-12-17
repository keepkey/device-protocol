const fs = require('fs')
const path = require('path')

const libDir = path.join(__dirname, 'lib')
const requiredFiles = [
  'proto.json',
  'messages_pb.js',
  'messages_pb.d.ts',
  'types_pb.js',
  'types_pb.d.ts',
  'messages-ethereum_pb.js',
  'messages-cosmos_pb.js',
  'messages-binance_pb.js',
  'messages-ripple_pb.js',
  'messages-thorchain_pb.js',
  'messages-osmosis_pb.js',
  'messages-mayachain_pb.js',
  'messages-solana_pb.js',
  'messages-zcash_pb.js',
  'messages-tron_pb.js',
  'messages-ton_pb.js',
  'messages-hive_pb.js',
  'messages-near_pb.js',
]

let failed = 0
for (const file of requiredFiles) {
  const filePath = path.join(libDir, file)
  if (!fs.existsSync(filePath) || fs.statSync(filePath).size === 0) {
    console.error(`FAIL: missing or empty ${file}`)
    failed++
  }
}

const proto = JSON.parse(fs.readFileSync(path.join(libDir, 'proto.json'), 'utf8'))
const hasNested = (name, value = proto) => {
  if (!value || typeof value !== 'object') return false
  if (Object.prototype.hasOwnProperty.call(value, name)) return true
  return Object.values(value).some((child) => hasNested(name, child))
}

const requiredMessages = [
  'GetBip85Mnemonic',
  'SolanaSignTx',
  'clearsign_certificate',
  'EthereumSignTypedData',
  'ZcashSignPCZT',
  'HiveSignOperations',
  'NearSignTx',
  'TronGetAddress',
  'TonGetAddress',
]

for (const message of requiredMessages) {
  if (!hasNested(message)) {
    console.error(`FAIL: proto.json missing ${message}`)
    failed++
  }
}

try {
  const messages = require('./lib/messages_pb')
  const types = require('./lib/types_pb')
  console.log(`messages_pb exports ${Object.keys(messages).length} symbols`)
  console.log(`types_pb exports ${Object.keys(types).length} symbols`)
} catch (error) {
  console.error(`FAIL: generated modules do not load: ${error.message}`)
  failed++
}

// A uint64 chain ID must survive the generated CommonJS bindings without
// passing through JavaScript's lossy Number representation.
for (const chainId of ['1', '9007199254740991', '9007199254740993', '18446744073709551615']) {
  try {
    const assert = require('assert')
    const { EthereumClearSignDefinitionRequest } = require('./lib/messages-ethereum_pb')
    const request = new EthereumClearSignDefinitionRequest()
    request.setChainId(chainId)
    // Build field 2's wire value independently using exact integer arithmetic.
    let value = BigInt(chainId)
    const wire = [0x10]
    do {
      const byte = Number(value & 0x7fn)
      value >>= 7n
      wire.push(byte | (value ? 0x80 : 0))
    } while (value)
    assert.deepStrictEqual(Array.from(request.serializeBinary()), wire)
    const decoded = EthereumClearSignDefinitionRequest.deserializeBinary(Uint8Array.from(wire))
    assert.strictEqual(decoded.getChainId(), chainId)
    assert.strictEqual(decoded.toObject().chainId, chainId)
  } catch (error) {
    console.error(`FAIL: uint64 chain ID ${chainId}: ${error.message}`)
    failed++
  }
}

if (failed) {
  console.error(`${failed} package validation check(s) failed`)
  process.exit(1)
}


// The hand-encoded legacy client and generated messages must agree on every ID.
{
  const assert = require('node:assert/strict')
  const { MessageType, Features } = require('./lib/messages_pb')
  const { SolanaReviewStart, SolanaRefreshRequest, SolanaReviewFinish, SolanaSignTx } = require('./lib/messages-solana_pb')
  assert.equal(MessageType.MESSAGETYPE_SOLANAREVIEWSTART, 758)
  assert.equal(MessageType.MESSAGETYPE_SOLANAREFRESHREQUEST, 759)
  assert.equal(MessageType.MESSAGETYPE_SOLANAREVIEWFINISH, 760)
  const features = new Features()
  features.setCapabilitiesList([33, 34, 36])
  assert.deepEqual(Features.deserializeBinary(features.serializeBinary()).getCapabilitiesList(), [33, 34, 36])
  const tx = new SolanaSignTx()
  tx.setRawTx(Uint8Array.of(1, 2, 3))
  const challenge = new Uint8Array(32).fill(7)
  const request = new SolanaRefreshRequest()
  request.setChallenge(challenge)
  assert.deepEqual(SolanaRefreshRequest.deserializeBinary(request.serializeBinary()).getChallenge_asU8(), challenge)
  for (const Type of [SolanaReviewStart, SolanaReviewFinish]) {
    const message = new Type()
    message.setTransaction(tx)
    message.setGenesisHash(new Uint8Array(32).fill(42))
    if (Type === SolanaReviewFinish) message.setChallenge(challenge)
    const copy = Type.deserializeBinary(message.serializeBinary())
    assert.deepEqual(copy.getTransaction().serializeBinary(), tx.serializeBinary())
    assert.deepEqual(copy.getGenesisHash_asU8(), message.getGenesisHash_asU8())
    if (Type === SolanaReviewFinish) assert.deepEqual(copy.getChallenge_asU8(), challenge)
  }
}

console.log('All package validation checks passed')
