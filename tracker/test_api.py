import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from tracker import api, engine


class TrackerTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(api.app)
        self.snapshot = json.loads((engine.ROOT / "prices.json").read_bytes())

    def test_cache(self):
        with patch.object(engine, "encode", side_effect=AssertionError("unexpected inference")):
            self.assertEqual(engine.build_index(self.snapshot)["vectors"], self.snapshot["vectors"])

    def test_failed_refresh_preserves_state(self):
        with patch.object(api, "check", side_effect=subprocess.TimeoutExpired("collector", 1)), \
             patch.object(api, "last_attempt", -1000), patch.object(api, "checked", ["Noise"]), \
             self.assertLogs("uvicorn.error", level="ERROR"):
            old = api.snapshot
            response = self.client.get("/api/tracker/prices").json()
            self.assertIs(api.snapshot, old)
            self.assertEqual(response["checked"], [])
            self.assertEqual(response["feeds"], old["feeds"])

    def test_coalesces_checks_and_persists(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(api, "path", Path(folder)/"store.json"), \
             patch.object(api, "last_attempt", -1000), patch.object(api, "checked", []), \
             patch.object(api, "snapshot", self.snapshot), patch.object(api, "check", return_value=self.snapshot) as check:
            api.refresh()
            api.refresh()
            check.assert_called_once()
            self.assertEqual(json.loads(api.path.read_bytes()), self.snapshot)

    def test_history_and_input(self):
        item = engine.products(api.snapshot)[0]
        result = self.client.get("/api/tracker/history/"+item["id"])
        self.assertEqual(result.json()["observations"][-1][1], item["price"])
        self.assertEqual(self.client.get("/api/tracker/history/unknown").status_code, 404)
        for params in [{"q":" "},{"q":"buds","budget":-1},{"q":"x"*513}]:
            self.assertEqual(self.client.get("/api/tracker/search", params=params).status_code, 422)

    def test_inference(self):
        result = self.client.get("/api/tracker/search",params={"q":"wireless earphones","budget":2000})
        items = result.json()["items"]
        self.assertTrue(items)
        self.assertTrue(all(p["price"]<=2000 for p in items))
        self.assertEqual(items, sorted(items,key=lambda p:-p["score"]))
        self.assertTrue(any("earbud" in engine.description(p).lower() for p in items[:5]))
