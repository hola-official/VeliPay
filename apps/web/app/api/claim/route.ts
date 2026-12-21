// Gasless claim relayer (TESTNET ONLY). The sponsor pays fees and the new
// account's reserve. It never sees a claim key: the browser signs the claim
// digest itself and only sends the signature, which the contract verifies.
import { Horizon, Keypair, Operation, TransactionBuilder, BASE_FEE, type Transaction } from "@stellar/stellar-sdk";
import { BadRequest, client, errorResponse, network, sponsor } from "@/lib/server";

export const dynamic = "force-dynamic";
/**
 * Soroban simulation over a public RPC is slow and the link can be poor, so
 * give it room: the default platform timeout cuts a read off mid-flight and
 * the browser sees a 504 it cannot tell from a real failure.
 */
export const maxDuration = 60;


const G = /^G[A-Z2-7]{55}$/;
const HEX = (n: number) => new RegExp(`^[0-9a-f]{${n * 2}}$`);
const horizon = new Horizon.Server(network.horizonUrl);
const exists = (id: string) => horizon.loadAccount(id).then(() => true, () => false);

function needSponsor() {
  const s = sponsor();
  if (!s) throw new BadRequest("gasless claims are not configured on this server (SPONSOR_SECRET)");
  return s;
}

/** GET /api/claim?slot=N: public slot and batch status, plus whether `to` exists. */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const slotId = Number(url.searchParams.get("slot"));
    if (!Number.isInteger(slotId) || slotId < 0) throw new BadRequest("invalid slot");
    const slot = await client.getSlot(slotId);
    const batch = await client.getSealedBatch(slot.batch_id);
    const to = url.searchParams.get("to");
    return Response.json({
      contractId: network.contractId,
      explorerUrl: network.explorerUrl,
      slot: { id: slot.id, batchId: slot.batch_id, claimed: slot.claimed, claimKey: slot.claim_key, commitment: slot.commitment },
      batch: {
        id: batch.id,
        operator: batch.operator,
        remaining: batch.remaining.toString(),
        expiresAt: batch.expires_at,
        closed: batch.closed,
        slotCount: batch.slot_count,
        claimedCount: batch.claimed_count,
      },
      sponsor: Boolean(sponsor()),
      toExists: to && G.test(to) ? await exists(to) : null,
    });
  } catch (e) {
    return errorResponse(e);
  }
}

type Body =
  | { step: "account-build"; address: string; slotId: number }
  | { step: "account-submit"; xdr: string; address: string }
  | { step: "claim"; slotId: number; to: string; amount: string; blinding: string; signature: string };

/** Only this exact transaction is ever co-signed by the sponsor. */
function checkSponsoredCreate(tx: Transaction, sponsorId: string, address: string) {
  const ops = tx.operations;
  const ok =
    tx.source === sponsorId &&
    ops.length === 3 &&
    ops[0].type === "beginSponsoringFutureReserves" && ops[0].sponsoredId === address && !ops[0].source &&
    ops[1].type === "createAccount" && ops[1].destination === address && Number(ops[1].startingBalance) === 0 && !ops[1].source &&
    ops[2].type === "endSponsoringFutureReserves" && ops[2].source === address &&
    Number(tx.fee) <= Number(BASE_FEE) * 3;
  if (!ok) throw new BadRequest("not the sponsored account transaction this server built");
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Body;
    const s = needSponsor();

    if (body.step === "account-build") {
      if (!G.test(body.address)) throw new BadRequest("invalid address");
      // Only sponsor accounts for a live, unclaimed slot, to limit abuse of the faucet.
      const slot = await client.getSlot(Number(body.slotId));
      if (slot.claimed) throw new BadRequest("this payout was already claimed");
      if (await exists(body.address)) return Response.json({ exists: true });
      const tx = new TransactionBuilder(await horizon.loadAccount(s.publicKey), { fee: BASE_FEE, networkPassphrase: network.networkPassphrase })
        .addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: body.address }))
        .addOperation(Operation.createAccount({ destination: body.address, startingBalance: "0" }))
        .addOperation(Operation.endSponsoringFutureReserves({ source: body.address }))
        .setTimeout(120)
        .build();
      return Response.json({ xdr: tx.toXDR() });
    }

    if (body.step === "account-submit") {
      if (!G.test(body.address)) throw new BadRequest("invalid address");
      const tx = TransactionBuilder.fromXDR(body.xdr, network.networkPassphrase) as Transaction;
      checkSponsoredCreate(tx, s.publicKey, body.address);
      // The new account must have signed (for endSponsoring); the sponsor adds its signature last.
      const kp = Keypair.fromPublicKey(body.address);
      // DecoratedSignature exposes `signature` as a method or a property depending on the SDK build.
      const raw = (sig: unknown) => {
        const v = (sig as { signature: Buffer | (() => Buffer) }).signature;
        return typeof v === "function" ? v.call(sig) : v;
      };
      const signedByNew = tx.signatures.some((sig) => kp.verify(tx.hash(), raw(sig)));
      if (!signedByNew) throw new BadRequest("the new account has not signed");
      tx.sign(Keypair.fromSecret(process.env.SPONSOR_SECRET!));
      const res = await horizon.submitTransaction(tx);
      return Response.json({ hash: res.hash });
    }

    if (body.step === "claim") {
      if (!G.test(body.to) && !/^C[A-Z2-7]{55}$/.test(body.to)) throw new BadRequest("invalid destination");
      if (!/^\d{1,30}$/.test(body.amount) || !HEX(32).test(body.blinding) || !HEX(64).test(body.signature)) throw new BadRequest("malformed claim");
      // Simulation runs first, so a bad claim costs the sponsor nothing.
      const r = await client.submitClaim(s, {
        slotId: Number(body.slotId),
        to: body.to,
        amount: BigInt(body.amount),
        blinding: body.blinding,
        signature: body.signature,
      });
      return Response.json({ hash: r.hash });
    }
    throw new BadRequest("unknown step");
  } catch (e) {
    return errorResponse(e);
  }
}
