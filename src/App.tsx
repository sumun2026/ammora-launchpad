import { useState } from 'react';
import { encodeFunctionData, erc20Abi, formatEther, formatUnits, parseEther, parseUnits, type Address, type Hash } from 'viem';
import {
  EXPECTED_WALLET, FACTORY, REGISTRY, STATUS_LABEL,
  connectWallet, parseConfigReceipt, parseLaunchReceipt, planMigrate, planTrade,
  previewConfig, previewLaunch, publicClient, readCurve, sendTx, waitReceipt, type UnsignedTx,
} from './ammora';
import type { AmmoraV4Config, AmmoraV4Segment } from '@ammora-protocol/sdk';
import configDoc from './launch-config.json';

const WETH: Address = '0x4200000000000000000000000000000000000006';
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

// Raw integer units stay exact: JSON decimal strings -> bigint, never floats.
function revive(value: unknown): unknown {
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  if (Array.isArray(value)) return value.map(revive);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, revive(v)]));
  return value;
}

export default function App() {
  const [account, setAccount] = useState<Address | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [configPreview, setConfigPreview] = useState<{ tx: UnsignedTx; reviewHash: string } | null>(null);
  const [configId, setConfigId] = useState('');
  const [tokenName, setTokenName] = useState('MyLaunchpadTEST');
  const [symbol, setSymbol] = useState('MLP');
  const [metadataURI, setMetadataURI] = useState('https://example.com/mlp.json');
  const [launchPreview, setLaunchPreview] = useState<{ tx: UnsignedTx } | null>(null);
  const [token, setToken] = useState('');
  const [curve, setCurve] = useState('');
  const [curveInfo, setCurveInfo] = useState('');
  const [direction, setDirection] = useState<'buy' | 'sell'>('buy');
  const [amount, setAmount] = useState('0.001');
  const [tradePlan, setTradePlan] = useState<Awaited<ReturnType<typeof planTrade>> | null>(null);

  const say = (m: string) => setLog((l) => [m, ...l]);
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try { await fn(); } catch (e) { say(`❌ ${label}: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`); }
    setBusy('');
  };
  const needAccount = () => { if (!account) throw new Error('Connect wallet first'); return account; };

  return (
    <main>
      <h1>Ammora Launchpad</h1>
      <p className="sub">GIWA Sepolia testnet only (chainId 91342) · auto-route V4 · SDK 0.4.4</p>
      <p className="mono">Registry {short(REGISTRY)} · Factory {short(FACTORY)}</p>

      <section>
        <h2>1. Connect wallet</h2>
        <p>Expected wallet: <span className="mono">{EXPECTED_WALLET}</span></p>
        <button disabled={!!busy} onClick={() => run('connect', async () => {
          const a = await connectWallet();
          setAccount(a);
          const bal = await publicClient.getBalance({ address: a });
          say(`Connected ${a} · ${formatEther(bal)} test ETH`);
          if (a.toLowerCase() !== EXPECTED_WALLET.toLowerCase()) say('⚠️ Connected wallet differs from the expected mission wallet');
        })}>Connect injected wallet</button>
        {account && <p className="mono">{account}</p>}
      </section>

      <section>
        <h2>2. Register launch Config</h2>
        <p>Policy in <span className="mono">src/launch-config.json</span> (9-decimal token, WETH quote, owner/recipients = mission wallet). Preview simulates on-chain and shows the unsigned tx + REVIEW_HASH. Nothing sends until you confirm.</p>
        <button disabled={!!busy} onClick={() => run('config preview', async () => {
          const owner = needAccount();
          const doc = revive(configDoc) as { config: AmmoraV4Config; segments: AmmoraV4Segment[] };
          const p = await previewConfig(doc.config, doc.segments, owner);
          setConfigPreview(p);
          say(`Config preview OK at block ${p.block}. REVIEW_HASH ${p.reviewHash}`);
        })}>Preview Config (no send)</button>
        {configPreview && (
          <div className="preview">
            <p className="mono">to {configPreview.tx.to} · value {configPreview.tx.value.toString()} wei</p>
            <p className="mono">REVIEW_HASH {configPreview.reviewHash}</p>
            <button disabled={!!busy} onClick={() => run('config create', async () => {
              const hash: Hash = await sendTx(needAccount(), configPreview.tx);
              say(`Config tx sent: ${hash} — waiting for receipt…`);
              const receipt = await waitReceipt(hash);
              const created = parseConfigReceipt(receipt);
              setConfigId(String(created.configId));
              say(`✅ Config registered: id ${created.configId} · hash ${created.configHash} · tx ${hash}`);
            })}>Confirm &amp; send Config registration</button>
          </div>
        )}
        <label>Config ID <input value={configId} onChange={(e) => setConfigId(e.target.value)} placeholder="from receipt above" /></label>
      </section>

      <section>
        <h2>3. Launch token</h2>
        <label>Name <input value={tokenName} onChange={(e) => setTokenName(e.target.value)} /></label>
        <label>Symbol <input value={symbol} onChange={(e) => setSymbol(e.target.value)} /></label>
        <label>Metadata URI <input value={metadataURI} onChange={(e) => setMetadataURI(e.target.value)} /></label>
        <button disabled={!!busy} onClick={() => run('launch preview', async () => {
          const p = await previewLaunch(BigInt(configId), tokenName, symbol, metadataURI, needAccount());
          setLaunchPreview(p);
          say(`Launch preview OK · ${p.tokenDecimals} decimals · fee ${formatEther(p.tx.value)} ETH`);
        })}>Preview launch (no send)</button>
        {launchPreview && (
          <div className="preview">
            <p className="mono">to {launchPreview.tx.to} · value {launchPreview.tx.value.toString()} wei</p>
            <button disabled={!!busy} onClick={() => run('launch', async () => {
              const hash = await sendTx(needAccount(), launchPreview.tx);
              say(`Launch tx sent: ${hash} — waiting…`);
              const created = parseLaunchReceipt(await waitReceipt(hash));
              setToken(created.token); setCurve(created.curve);
              say(`✅ Token ${created.token} · Curve ${created.curve} · tx ${hash}`);
            })}>Confirm &amp; send launch</button>
          </div>
        )}
        {token && <p className="mono">Token {token}<br />Curve {curve}</p>}
      </section>

      <section>
        <h2>4. Curve status &amp; trade</h2>
        <label>Curve address <input value={curve} onChange={(e) => setCurve(e.target.value)} placeholder="0x…" /></label>
        <button disabled={!!busy} onClick={() => run('curve status', async () => {
          const { state, progress } = await readCurve(curve as Address);
          const info = `${STATUS_LABEL[state.status] ?? `status ${state.status}`} · quote reserve ${formatEther(state.quoteReserve)} WETH / target ${formatEther(state.migrationQuoteThreshold)} · progress ${(progress.progressBps / 100).toFixed(2)}%${state.status === 3 ? ` · pool ${state.canonicalPool}` : ''}`;
          setCurveInfo(info); say(info);
        })}>Read curve status</button>
        {curveInfo && <p>{curveInfo}</p>}

        <div className="row">
          <select value={direction} onChange={(e) => setDirection(e.target.value as 'buy' | 'sell')}>
            <option value="buy">Buy (spend WETH)</option>
            <option value="sell">Sell (spend token)</option>
          </select>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="amount" />
          <span>{direction === 'buy' ? 'WETH (18 dec)' : 'token (9 dec)'}</span>
        </div>
        <button disabled={!!busy} onClick={() => run('quote', async () => {
          const raw = direction === 'buy' ? parseEther(amount) : parseUnits(amount, 9);
          const result = await planTrade(curve as Address, direction, raw, needAccount());
          setTradePlan(result);
          const q = result.plan.quote;
          say(`Quote: in ${raw} raw → out ${q.amountOut} raw (min ${q.minimumAmountOut})${result.approvalNeeded ? ' · APPROVAL_REQUIRED' : ''}`);
        })}>Quote &amp; plan (no send)</button>

        {tradePlan && (
          <div className="preview">
            <p>Expected out: <b>{direction === 'buy' ? formatUnits(tradePlan.plan.quote.amountOut, 9) + ' token' : formatEther(tradePlan.plan.quote.amountOut) + ' WETH'}</b> · min out {tradePlan.plan.quote.minimumAmountOut.toString()} raw · 1% slippage</p>
            {tradePlan.approvalNeeded ? (
              <>
                <p>⚠️ APPROVAL_REQUIRED: approve {tradePlan.plan.approvalRequirement.amount.toString()} raw of {short(tradePlan.plan.approvalRequirement.token)} to spender {short(tradePlan.plan.approvalRequirement.spender)}. Exact amount only, never auto-approved.</p>
                <button disabled={!!busy} onClick={() => run('approve', async () => {
                  const req = tradePlan.plan.approvalRequirement;
                  const hash = await sendTx(needAccount(), {
                    to: req.token, value: 0n,
                    data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [req.spender, req.amount] }),
                  });
                  say(`Approval sent: ${hash} — waiting, then re-quote…`);
                  await waitReceipt(hash);
                  setTradePlan(null);
                  say('✅ Approval confirmed. Quote again to get a fresh plan.');
                })}>Confirm &amp; send exact approval</button>
              </>
            ) : (
              <button disabled={!!busy} onClick={() => run('trade', async () => {
                const t = tradePlan.plan.transaction;
                const hash = await sendTx(needAccount(), { to: t.to, data: t.data, value: t.value ?? 0n });
                say(`Trade sent: ${hash} — waiting…`);
                await waitReceipt(hash);
                say(`✅ Trade confirmed: ${hash}`);
                setTradePlan(null);
              })}>Confirm &amp; send {direction}</button>
            )}
          </div>
        )}

        <button disabled={!!busy} onClick={() => run('migrate preview', async () => {
          const { tx } = await planMigrate(curve as Address);
          say(`Migration preview OK: to ${tx.to}. Confirm in your wallet only if curve is Ready to migrate.`);
          if (!window.confirm('Send migration transaction now?')) { say('Migration not sent.'); return; }
          const hash = await sendTx(needAccount(), tx);
          await waitReceipt(hash);
          say(`✅ Migrated: ${hash}. Read curve status for the pool address.`);
        })}>Preview migration (asks before send)</button>
      </section>

      <section>
        <h2>Activity</h2>
        {busy && <p>Working: {busy}…</p>}
        <ul className="log">{log.map((m, i) => <li key={i} className="mono">{m}</li>)}</ul>
      </section>
      <footer>Testnet only. No private keys handled. Every send shows an unsigned preview first and signs in your browser wallet.</footer>
    </main>
  );
}
