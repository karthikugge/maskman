"""Shared inference and store checks for the MaskMan API and the scheduled job."""
import base64
import json
import os
import subprocess
from functools import lru_cache
from pathlib import Path
from urllib.request import urlopen

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parents[1]
REVISION = "751bff37182d3f1213fa05d7196b954e230abad9"
CACHE = Path.home() / ".cache" / "maskman" / REVISION


def download(name):
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / Path(name).name
    if not path.exists():
        url = f"https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/{REVISION}/{name}"
        with urlopen(url, timeout=60) as response:
            tmp = path.with_suffix(".part")
            tmp.write_bytes(response.read())
            tmp.replace(path)
    return str(path)


@lru_cache(maxsize=1)
def model():
    tok = Tokenizer.from_file(download("tokenizer.json"))
    tok.enable_truncation(max_length=128)
    tok.enable_padding()
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    net = ort.InferenceSession(download("onnx/model_quantized.onnx"), opts,
                               providers=["CPUExecutionProvider"])
    return tok, net


def encode(texts):
    tok, net = model()
    vectors = []
    for start in range(0, len(texts), 12):
        batch = tok.encode_batch(texts[start:start + 12])
        inputs = {name: np.array([getattr(item, attr) for item in batch], dtype=np.int64)
                  for name, attr in (("input_ids","ids"), ("attention_mask","attention_mask"),
                                     ("token_type_ids","type_ids"))}
        outputs = net.run(None, inputs)[0]
        mask = inputs["attention_mask"][:, :, None].astype(np.float32)
        pooled = (outputs * mask).sum(axis=1) / mask.sum(axis=1)
        vectors.extend(pooled / np.maximum(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-9))
    return vectors


def products(snapshot):
    return [p for f in snapshot["feeds"].values() for p in f["items"]]


def description(p):
    prefix = "" if p["name"].lower().startswith(p["store"].lower()) else p["store"]
    return " ".join([prefix, p["name"], p["info"]]).strip()


def build_index(snapshot):
    docs = list(dict.fromkeys(map(description, products(snapshot))))
    old = snapshot.get("vectors", {}) if snapshot.get("revision") == REVISION else {}
    vectors = {doc: old[doc] for doc in docs if doc in old}
    missing = [doc for doc in docs if doc not in vectors]
    if missing:
        for doc, vector in zip(missing, encode(missing)):
            values = np.rint(vector * 127).astype(np.int8)
            vectors[doc] = base64.b64encode(values).decode("ascii")
    return dict(snapshot, vectors=vectors, revision=REVISION)


def check(previous):
    result = subprocess.run(["node", str(ROOT / "tracker/collect.cjs")],
                            input=json.dumps(previous).encode(), stdout=subprocess.PIPE,
                            timeout=30, check=True)
    latest = json.loads(result.stdout)
    for key in ("vectors", "revision"):
        if key in previous:
            latest[key] = previous[key]
    return latest


def save(snapshot, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(f".{os.getpid()}.part")
    temp.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",",":"))+"\n",
                    encoding="utf8")
    temp.replace(path)


def search(snapshot, query, budget=None, store=None, exclude=None):
    candidates = [p for p in products(snapshot) if p["id"] != exclude
                  and (store is None or p["store"] == store)
                  and (budget is None or p["price"] <= budget)]
    if not candidates:
        return []
    query_vec = encode([query])[0]
    def score(p):
        packed = snapshot["vectors"][description(p)]
        vector = np.frombuffer(base64.b64decode(packed), dtype=np.int8).astype(np.float32)
        return float(vector @ query_vec / max(np.linalg.norm(vector), 1e-9))
    ranked = sorted([dict(p, score=round(score(p), 5)) for p in candidates],
                    key=lambda p: p["score"], reverse=True)
    cutoff = max(.18, ranked[0]["score"] - .19)
    return [p for p in ranked if p["score"] >= cutoff]


if __name__ == "__main__":
    path = ROOT / "prices.json"
    snap = check(json.loads(path.read_bytes()))
    save(snap, path)
    indexed = build_index(snap)
    save(indexed, path)
    print("Updated", snap["checked"], "items", len(products(snap)),
          "indexed descriptions", len(indexed["vectors"]))
    if len(snap["checked"]) != 3:
        raise SystemExit("Partial store outage. Kept previous observations for missing stores.")
