import {
  AmmoraV4LaunchCurveClient,
  buildCreateAmmoraV4Config,
  buildCreateAmmoraV4Launch,
  getAmmoraV4ConfigAtBlock,
  giwaSepoliaAutoRouteDeployment,
  parseAmmoraV4ConfigCreatedReceipt,
  parseAmmoraV4LaunchCreatedReceipt,
  verifyAmmoraV4CoreAtBlock,
  type AmmoraV4Config,
  type AmmoraV4Segment,
} from '@ammora-protocol/sdk';
import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  encodeAbiParameters,
  erc20Abi,
  http,
  keccak256,
  type Address,
  type Hash,
  type PublicClient,
  type WalletClient,
} from 'viem';

export const CHAIN_ID = 91342;
export const EXPECTED_WALLET: Address = '0x619dD70aF14f8047c4A53987972a5AA8e0ed085d';
export const RPC_URL = 'https://sepolia-rpc.giwa.io';

export const giwaSepolia = defineChain({
  id: CHAIN_ID,
  name: 'GIWA Sepolia',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
  testnet: true,
});

const deployment = giwaSepoliaAutoRouteDeployment;
if (deployment.chain.id !== CHAIN_ID) throw new Error('SDK deployment is not GIWA Sepolia');
export const REGISTRY = deployment.contracts.launch.configRegistry;
export const FACTORY = deployment.contracts.launch.factory;
const CORE = {
  configRegistry: REGISTRY,
  launchFactory: FACTORY,
  graduationAdapter: deployment.contracts.launch.graduationAdapter,
  feePolicy: deployment.contracts.launch.feePolicy,
};

// NOTE: giwaSepoliaAutoRouteDeployment.chain is not a full viem chain object
// (rpcUrls is a bare array) — always define our own chain above, never pass
// deployment.chain to createPublicClient/createWalletClient.

// GIWA Sepolia RPC rate-limits aggressively during verifiedBlock() checks.
// Retry read-only public-client requests with backoff on rate-limit responses.
async function fetchWithRetry(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await fetch(input, init);
      if (res.status !== 429) {
        const text = await res.clone().text().catch(() => '');
        if (!/rate limit|exceeds defined limit/i.test(text)) return res;
      }
      lastError = new Error('GIWA RPC rate limit');
    } catch (e) {
      lastError = e;
    }
    await new Promise((r) => setTimeout(r, 800 * 2 ** attempt));
  }
  throw lastError instanceof Error ? lastError : new Error('GIWA RPC request failed after retries');
}

export const publicClient: PublicClient = createPublicClient({
  chain: giwaSepolia,
  transport: http(RPC_URL, { fetchFn: fetchWithRetry, retryCount: 0 }),
});

declare global {
  interface Window {
    ethereum?: Parameters<typeof custom>[0];
  }
}

export function getWalletClient(): WalletClient {
  if (!window.ethereum) throw new Error('No injected browser wallet found. Install MetaMask.');
  return createWalletClient({ chain: giwaSepolia, transport: custom(window.ethereum) });
}

export async function connectWallet(): Promise<Address> {
  const wallet = getWalletClient();
  const [account] = await wallet.requestAddresses();
  const chainId = await wallet.getChainId();
  if (chainId !== CHAIN_ID) {
    await wallet.switchChain({ id: CHAIN_ID });
  }
  const after = await wallet.getChainId();
  if (after !== CHAIN_ID) throw new Error(`Refusing to run: chainId ${after} !== ${CHAIN_ID} (GIWA Sepolia testnet only)`);
  return account;
}

export async function assertTestnet(): Promise<void> {
  const wallet = getWalletClient();
  const chainId = await wallet.getChainId();
  if (chainId !== CHAIN_ID) throw new Error(`Refusing to send: chainId ${chainId} !== ${CHAIN_ID}. Switch to GIWA Sepolia.`);
}

async function verifiedBlock(): Promise<bigint> {
  const block = await publicClient.getBlockNumber();
  await verifyAmmoraV4CoreAtBlock(publicClient, CORE, block);
  return block;
}

export type UnsignedTx = { to: Address; data: `0x${string}`; value: bigint };

/** Preview only: builds the unsigned tx + REVIEW_HASH and simulates it. Never sends. */
export async function previewConfig(config: AmmoraV4Config, segments: AmmoraV4Segment[], owner: Address) {
  const block = await verifiedBlock();
  const built = buildCreateAmmoraV4Config(config, segments, owner);
  const tx: UnsignedTx = { to: REGISTRY, data: built.data, value: 0n };
  await publicClient.call({ account: owner, ...tx, blockNumber: block });
  const reviewHash = keccak256(
    encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'address' }, { type: 'uint256' }, { type: 'bytes' }],
      [BigInt(CHAIN_ID), REGISTRY, 0n, tx.data],
    ),
  );
  return { tx, reviewHash, block };
}

export async function sendTx(account: Address, tx: UnsignedTx): Promise<Hash> {
  await assertTestnet();
  const wallet = getWalletClient();
  return wallet.sendTransaction({ account, chain: giwaSepolia, to: tx.to, data: tx.data, value: tx.value });
}

export async function waitReceipt(hash: Hash) {
  return publicClient.waitForTransactionReceipt({ hash });
}

export function parseConfigReceipt(receipt: Awaited<ReturnType<typeof waitReceipt>>) {
  return parseAmmoraV4ConfigCreatedReceipt(receipt, REGISTRY);
}
export function parseLaunchReceipt(receipt: Awaited<ReturnType<typeof waitReceipt>>) {
  return parseAmmoraV4LaunchCreatedReceipt(receipt, FACTORY);
}

/** Preview only: reads the Config, builds the unsigned launch tx, simulates it. */
export async function previewLaunch(configId: bigint, name: string, symbol: string, metadataURI: string, creator: Address) {
  const block = await verifiedBlock();
  const entry = await getAmmoraV4ConfigAtBlock(publicClient, REGISTRY, configId, block);
  if (!entry.enabled) throw new Error(`Config #${configId} is disabled`);
  const built = buildCreateAmmoraV4Launch(
    { name, symbol, metadataURI, creatorMetadataURI: metadataURI, tokenDecimals: entry.config.tokenDecimals },
    configId,
    entry.config.poolCreationFee,
  );
  const tx: UnsignedTx = { to: FACTORY, data: built.data, value: built.value ?? 0n };
  await publicClient.call({ account: creator, ...tx, blockNumber: block });
  return { tx, block, tokenDecimals: entry.config.tokenDecimals, configHash: entry.configHash };
}

export function curveClient(curve: Address) {
  return new AmmoraV4LaunchCurveClient(publicClient, curve, {
    launchFactory: FACTORY,
    feePolicy: CORE.feePolicy,
  });
}

export async function readCurve(curve: Address) {
  const block = await verifiedBlock();
  const sdk = curveClient(curve);
  const state = await sdk.getStateAtBlock(block);
  const progress = await sdk.getMigrationProgressAtBlock(block);
  return { state, progress, block };
}

/** Quote + plan only. Returns approval requirement separately; never auto-approves. */
export async function planTrade(curve: Address, direction: 'buy' | 'sell', amountInRaw: bigint, account: Address) {
  await verifiedBlock();
  const sdk = curveClient(curve);
  const plan = await sdk.planSwapExactInput({
    includedAmountIn: amountInRaw,
    baseForQuote: direction === 'sell',
    allowPartialFill: true,
    slippageBps: 100,
    recipient: account,
    deadline: BigInt(Math.floor(Date.now() / 1000) + 600),
  });
  const req = plan.approvalRequirement;
  const allowance = await publicClient.readContract({
    address: req.token,
    abi: erc20Abi,
    functionName: 'allowance',
    args: [account, req.spender],
  });
  return { plan, approvalNeeded: allowance < req.amount, allowance };
}

export async function planMigrate(curve: Address) {
  const block = await verifiedBlock();
  const sdk = curveClient(curve);
  const { transaction } = await sdk.planMigrateAtBlock(block);
  return { tx: { to: transaction.to, data: transaction.data, value: transaction.value ?? 0n } as UnsignedTx, block };
}

export const STATUS_LABEL: Record<number, string> = {
  0: 'Not active yet',
  1: 'Active — bonding curve trading',
  2: 'Ready to migrate',
  3: 'Graduated — migrated to pool',
};
