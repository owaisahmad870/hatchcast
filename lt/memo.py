"""SPL Memo on Solana: send a memo from the burner wallet, read one back, find one already sent.

solders signs; plain JSON-RPC does the rest (several endpoints, first that answers wins).
Usage: python -m lt.memo [--devnet] send "<text>" | read <signature> | address | balance
"""
import base64, json, os, pathlib, sys, time, urllib.request
from solders.hash import Hash
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.message import Message
from solders.pubkey import Pubkey
from solders.transaction import Transaction

MEMO_PROGRAM = Pubkey.from_string("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr")
MAINNET = ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com"]
DEVNET = ["https://api.devnet.solana.com"]
KEYFILE = pathlib.Path(__file__).resolve().parent.parent.parent / "secrets" / "memo_wallet.json"


def keypair():
    if os.environ.get("SOLANA_MEMO_KEY"):
        return Keypair.from_base58_string(os.environ["SOLANA_MEMO_KEY"])
    return Keypair.from_bytes(bytes(json.loads(KEYFILE.read_text())))


def rpc(urls, method, params):
    err = None
    for url in urls:
        try:
            req = urllib.request.Request(url, json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(),
                                         {"content-type": "application/json", "user-agent": "memo-client"})
            with urllib.request.urlopen(req, timeout=20) as r:
                d = json.loads(r.read())
            if "error" not in d:
                return d["result"]
            err = d["error"]
        except Exception as e:  # try the next endpoint
            err = e
    raise RuntimeError(f"{method} failed on all endpoints: {err}")


def find_memo(urls, text, address=None):
    """Signature of an earlier memo from our wallet with exactly this text, else None (idempotency)."""
    for s in rpc(urls, "getSignaturesForAddress", [str(address or keypair().pubkey()), {"limit": 1000}]):
        # this field is '[len] text'; the on-chain log is the source of truth, see read_memo
        if s.get("memo") and s["memo"].split("] ", 1)[-1] == text and not s.get("err"):
            return s["signature"]
    return None


def send_memo(urls, text, wait=60):
    """Send (or find) the memo; returns its signature once confirmed."""
    kp = keypair()
    old = find_memo(urls, text, kp.pubkey())
    if old:
        return old
    bh = Hash.from_string(rpc(urls, "getLatestBlockhash", [{"commitment": "finalized"}])["value"]["blockhash"])
    ix = Instruction(MEMO_PROGRAM, text.encode(), [AccountMeta(kp.pubkey(), True, True)])
    tx = Transaction([kp], Message([ix], kp.pubkey()), bh)
    sig = rpc(urls, "sendTransaction", [base64.b64encode(bytes(tx)).decode(), {"encoding": "base64"}])
    for _ in range(wait // 2):
        st = rpc(urls, "getSignatureStatuses", [[sig]])["value"][0]
        if st and st.get("err"):
            raise RuntimeError(f"memo tx failed: {st['err']}")
        if st and st.get("confirmationStatus") in ("confirmed", "finalized"):
            return sig
        time.sleep(2)
    raise RuntimeError(f"memo not confirmed in {wait}s: {sig}")


def read_memo(urls, sig):
    """(memo text, blockTime, signer) parsed from the transaction logs."""
    tx = rpc(urls, "getTransaction", [sig, {"encoding": "json", "maxSupportedTransactionVersion": 0, "commitment": "confirmed"}])
    if tx is None:
        raise RuntimeError("transaction not found (yet)")
    for line in tx["meta"]["logMessages"]:
        if line.startswith("Program log: Memo (len "):
            return json.loads(line.split("): ", 1)[1]), tx["blockTime"], tx["transaction"]["message"]["accountKeys"][0]
    raise RuntimeError("no memo in transaction logs")


if __name__ == "__main__":
    args = sys.argv[1:]
    urls = DEVNET if "--devnet" in args else MAINNET
    args = [a for a in args if a != "--devnet"]
    if args[0] == "address":
        print(keypair().pubkey())
    elif args[0] == "balance":
        print(rpc(urls, "getBalance", [str(keypair().pubkey())])["value"] / 1e9, "SOL")
    elif args[0] == "send":
        print(send_memo(urls, args[1]))
    elif args[0] == "read":
        print(*read_memo(urls, args[1]))
