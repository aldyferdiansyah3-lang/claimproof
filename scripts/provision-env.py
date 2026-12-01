#!/usr/bin/env python3
"""Provision claimproof/.env.local with credential SURROGATES (never real keys).

The runtime swaps each hsurr: surrogate for the real credential only on
approved requests to the registered host. Values are written to the file
directly and NEVER printed.
"""
import os
import sys

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import dynamic_credential_entry

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TARGETS = [
    ("custom.nvidia", "NVIDIA_API_KEY"),
    ("custom.keenable", "KEENABLE_API_KEY"),
]

lines = ["# CLAIMPROOF local env — surrogates only; real keys live in Muse Secure Vault.",
         "# NEVER commit this file (.gitignore covers .env.local)."]
for credential, var in TARGETS:
    entry = dynamic_credential_entry(credential, "access_token")
    surrogate = str(entry["surrogate"]).strip()
    assert surrogate.startswith("hsurr:"), f"bad surrogate for {credential}"
    lines.append(f"{var}={surrogate}")
    print(f"[provision] {var} set (surrogate, {len(surrogate)} chars)")

path = os.path.join(REPO, ".env.local")
with open(path, "w", encoding="utf-8") as f:
    f.write("\n".join(lines) + "\n")
os.chmod(path, 0o600)
print(f"[provision] wrote {path} (mode 600)")
