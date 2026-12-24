"""Generate reference data for the TypeScript core from Qiskit (pinned in requirements.txt).

Usage (from the repo root):
    python -m venv tools/.venv
    tools/.venv/Scripts/pip install -r tools/requirements.txt      # Windows
    tools/.venv/Scripts/python tools/gen_reference.py

Output
    tests/fixtures/qiskit_reference.json   random circuits + final amplitudes, random Hermitian spectra

tests/fixtures/independent_cases.json (inputs of the independent re-derivation, see VERIFICATION.md) is
not written here: it is frozen, because independent_results.json was computed from exactly those inputs.

Qubit ordering: the site uses Nielsen & Chuang order (qubit 0 = most significant bit).
Qiskit is little-endian, so site qubit k is mapped to Qiskit qubit n-1-k; amplitude indices then coincide.
"""
import json
import math
import random
from pathlib import Path

import numpy as np
import qiskit
from qiskit import QuantumCircuit
from qiskit.quantum_info import Statevector

SEED = 4711
ROOT = Path(__file__).resolve().parent.parent
ONE = ["x", "y", "z", "h", "s", "sdg", "t", "tdg"]
ONE_P = ["rx", "ry", "rz", "p"]
TWO = ["cx", "cz", "swap"]
TWO_P = ["cp"]


def random_circuit(rng: random.Random, n: int, depth: int):
    ops = []
    for _ in range(depth):
        pool = ONE + ONE_P + (TWO + TWO_P if n > 1 else [])
        name = rng.choice(pool)
        if name in ONE:
            ops.append({"name": name, "qubits": [rng.randrange(n)]})
        elif name in ONE_P:
            ops.append({"name": name, "qubits": [rng.randrange(n)], "params": [rng.uniform(-2 * math.pi, 2 * math.pi)]})
        else:
            a, b = rng.sample(range(n), 2)
            op = {"name": name, "qubits": [a, b]}
            if name in TWO_P:
                op["params"] = [rng.uniform(-2 * math.pi, 2 * math.pi)]
            ops.append(op)
    return ops


def run_qiskit(n: int, ops):
    qc = QuantumCircuit(n)
    for op in ops:
        qs = [n - 1 - q for q in op["qubits"]]
        getattr(qc, op["name"])(*op.get("params", []), *qs)
    return Statevector.from_instruction(qc).data


def main():
    rng = random.Random(SEED)
    circuits = []
    sizes = [1] * 6 + [2] * 8 + [3] * 8 + [4] * 6 + [5] * 5 + [6] * 4 + [10] * 2
    for i, n in enumerate(sizes):
        ops = random_circuit(rng, n, depth=8 + 6 * n)
        amp = run_qiskit(n, ops)
        circuits.append({"id": i, "n": n, "ops": ops, "re": amp.real.tolist(), "im": amp.imag.tolist()})

    nprng = np.random.default_rng(SEED)
    hermitian = []
    for dim in [2, 3, 4, 6, 10, 16]:
        a = nprng.normal(size=(dim, dim)) + 1j * nprng.normal(size=(dim, dim))
        h = (a + a.conj().T) / 2
        hermitian.append({"dim": dim, "re": h.real.tolist(), "im": h.imag.tolist(), "eigenvalues": np.linalg.eigvalsh(h).tolist()})

    out = {
        "generator": "tools/gen_reference.py",
        "qiskit": qiskit.__version__,
        "numpy": np.__version__,
        "seed": SEED,
        "ordering": "qubit 0 = most significant bit (Nielsen & Chuang)",
        "circuits": circuits,
        "hermitian": hermitian,
    }
    (ROOT / "tests/fixtures/qiskit_reference.json").write_text(json.dumps(out), encoding="utf-8")
    print("wrote qiskit_reference.json; qiskit", qiskit.__version__, "numpy", np.__version__)


if __name__ == "__main__":
    main()
